// -----------------------------------------------------------------------------
// FireServiceRota / BrandweerRooster REST client.
//
// Same endpoints as the Home Assistant integration (library
// `pyfireservicerota`): an OAuth2 "password" grant on /oauth/token, then the
// /api/v2 endpoints with the bearer token. The tokens live in memory only:
// on restart, or when the refresh token is refused, the client logs in again
// with the credentials of the configuration.
//
// Never log the password, the tokens nor a URL carrying one.
// -----------------------------------------------------------------------------

const REQUEST_TIMEOUT_MS = 10_000;

// 401 `error` codes of the API that a token refresh can fix.
const TOKEN_ERRORS = new Set(['token_expired', 'token_revoked', 'token_invalid']);

/** The credentials are refused: the user must fix the configuration. */
export class InvalidAuthError extends Error {
  constructor(message = 'Invalid credentials') {
    super(message);
    this.name = 'InvalidAuthError';
  }
}

/** Any other API failure (network, HTTP 5xx...): retried at the next poll. */
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function readJson(response) {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Format a date as the API expects it: `2026-12-03T00:00:00+0000`.
 */
export function formatApiDate(date) {
  return `${date.toISOString().slice(0, 19)}+0000`;
}

export class FireServiceRotaApi {
  /**
   * @param {object} options
   * @param {string} options.host platform host, e.g. `www.brandweerrooster.nl`
   * @param {string} options.username
   * @param {string} options.password
   * @param {typeof fetch} [options.fetch] injected by the tests
   */
  constructor({ host, username, password, fetch: fetchImpl = globalThis.fetch }) {
    this.host = host;
    this.username = username;
    this.password = password;
    this.fetch = fetchImpl;
    this.tokens = null;
    this.user = null;
  }

  get baseUrl() {
    return `https://${this.host}`;
  }

  /** Current access token (for the incident stream URL). */
  get accessToken() {
    return this.tokens?.access_token ?? null;
  }

  async #tokenRequest(form) {
    let response;
    try {
      response = await this.fetch(`${this.baseUrl}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new ApiError(`Token request failed: ${err.message}`);
    }
    const payload = await readJson(response);
    if (response.status === 400 || response.status === 401) {
      // invalid_grant: wrong credentials, or a refresh token no longer valid.
      throw new InvalidAuthError(`Authentication refused (${payload?.error ?? response.status})`);
    }
    if (!response.ok || !payload?.access_token) {
      throw new ApiError(`Token request failed with HTTP ${response.status}`, response.status);
    }
    this.tokens = payload;
    return payload;
  }

  /** Log in with the username and password (OAuth2 password grant). */
  async login() {
    if (!this.username || !this.password) {
      throw new InvalidAuthError('Username and password are required');
    }
    return this.#tokenRequest({
      grant_type: 'password',
      username: this.username,
      password: this.password,
    });
  }

  /**
   * Get fresh tokens: refresh token first, the credentials when it is refused.
   */
  async renewTokens() {
    if (this.tokens?.refresh_token) {
      try {
        return await this.#tokenRequest({
          grant_type: 'refresh_token',
          refresh_token: this.tokens.refresh_token,
        });
      } catch (err) {
        if (!(err instanceof InvalidAuthError)) {
          throw err;
        }
      }
    }
    return this.login();
  }

  /**
   * Call an /api/v2 endpoint; renews the tokens once on an expired token.
   */
  async request(method, endpoint, { query, retry = true } = {}) {
    if (!this.tokens) {
      await this.login();
    }
    const url = new URL(`${this.baseUrl}/api/v2/${endpoint}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, String(value));
    }
    let response;
    try {
      response = await this.fetch(url, {
        method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json;charset=UTF-8',
          Authorization: `Bearer ${this.tokens.access_token}`,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new ApiError(`${method} ${endpoint} failed: ${err.message}`);
    }
    const payload = await readJson(response);
    if (response.status === 401 && retry) {
      // An expired, revoked or invalid token: renew it and try once more.
      if (!payload?.error || TOKEN_ERRORS.has(payload.error)) {
        await this.renewTokens();
        return this.request(method, endpoint, { query, retry: false });
      }
    }
    if (response.status === 401) {
      throw new InvalidAuthError(`Access refused on ${endpoint}`);
    }
    if (!response.ok) {
      throw new ApiError(
        `${method} ${endpoint} failed with HTTP ${response.status}`,
        response.status,
      );
    }
    return payload;
  }

  /** The logged-in user: `{ id, name?, memberships: [{ id }] }`. */
  async getUser() {
    this.user = await this.request('GET', 'users/current.json');
    if (!this.user?.id) {
      throw new ApiError('The API returned no user');
    }
    return this.user;
  }

  /**
   * Current availability of the user, like the Home Assistant "duty" sensor:
   * the schedule interval covering now, or `{ available: false }`.
   */
  async getAvailability(now = new Date()) {
    const user = this.user ?? (await this.getUser());
    const membershipId = user.memberships?.[0]?.id;
    if (membershipId === undefined) {
      throw new ApiError('The user has no membership');
    }
    // A UTC day always contains `now`: the API returns the intervals
    // overlapping it, whatever the time zone of the fire station.
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const schedule = await this.request('GET', `memberships/${membershipId}/combined_schedule`, {
      query: { start_time: formatApiDate(start), end_time: formatApiDate(end) },
    });
    const interval = (schedule?.intervals ?? []).find(
      (item) =>
        item.available &&
        Date.parse(item.start_time) <= now.getTime() &&
        now.getTime() < Date.parse(item.end_time),
    );
    if (!interval) {
      return { available: false };
    }
    const detailed = interval.detailed_availability ?? [];
    const type = ['standby_duty', 'exception', 'recurring'].find((kind) => detailed.includes(kind));
    const result = { ...interval, available: true, type: type ?? 'unknown' };
    for (const functionId of interval.assigned_function_ids ?? []) {
      try {
        const standby = await this.request('GET', `standby_duty_functions/${functionId}`);
        if (standby?.name) {
          result.assigned_function = standby.name;
        }
      } catch {
        // The function name is a detail: the availability stands without it.
      }
    }
    return result;
  }

  /** The response of the logged-in user to an incident, or null. */
  async getIncidentResponse(incidentId) {
    const user = this.user ?? (await this.getUser());
    const incident = await this.request('GET', `incidents/${incidentId}`);
    return (incident?.incident_responses ?? []).find((r) => r.user_id === user.id) ?? null;
  }

  /** Acknowledge (`true`) or reject (`false`) an incident. */
  async setIncidentResponse(incidentId, acknowledge) {
    await this.request('POST', `incidents/${incidentId}/incident_responses`, {
      query: { status: acknowledge ? 'acknowledged' : 'rejected' },
    });
  }

  /** Most recent incidents (newest first), to restore the last one on start. */
  async getIncidents(limit = 1) {
    const payload = await this.request('GET', 'incidents', { query: { per_page: limit } });
    if (Array.isArray(payload)) {
      return payload;
    }
    return Array.isArray(payload?.incidents) ? payload.incidents : [];
  }

  /** URL of the incident notification stream (ActionCable over WebSocket). */
  streamUrl() {
    return `wss://${this.host}/cable?access_token=${encodeURIComponent(this.accessToken ?? '')}`;
  }
}
