// Test doubles of the FireServiceRota cloud: a `fetch` serving the REST API
// and a `WebSocket` playing the incident stream. No network in the tests.

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { FireServiceRotaService } from '../src/service.js';

export const NOW = Date.parse('2026-12-03T12:00:00Z');
export const USER = { id: 42, name: 'Jan Jansen', memberships: [{ id: 7 }] };

export const DUTY_INTERVAL = {
  start_time: '2026-12-03T08:00:00.000+01:00',
  end_time: '2026-12-03T20:00:00.000+01:00',
  available: true,
  active: true,
  detailed_availability: ['standby_duty'],
  assigned_function_ids: [5],
  skill_ids: [1],
};

export const INCIDENT = {
  id: 1001,
  body: 'P1 BR Woning Dorpsstraat 1 Amsterdam',
  prio: 'a1',
  type: 'incident_alert',
  created_at: '2026-12-03T12:58:00.000+01:00',
  can_respond_until: '2026-12-03T13:28:00.000+01:00',
  message_to_speech_url: 'https://www.example.test/speech/1001.mp3',
  responder_mode: 'available_with_skills',
  address: {
    formatted_address: 'Dorpsstraat 1, 1000 AA Amsterdam',
    latitude: 52.37,
    longitude: 4.89,
    address_type: 'address',
  },
};

function jsonResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

/**
 * A fake FireServiceRota platform. `fetch` is the function to inject; the
 * fields can be changed by the test at any time.
 */
export class FakePlatform {
  constructor({ password = 'secret' } = {}) {
    this.username = 'jan@example.test';
    this.password = password;
    this.user = structuredClone(USER);
    this.intervals = [];
    this.functions = { 5: { id: 5, name: 'Driver' } };
    this.incidents = [];
    this.responses = {};
    this.down = false;
    this.tokenCount = 0;
    this.validAccess = null;
    this.validRefresh = null;
    this.calls = [];
    this.fetch = this.fetch.bind(this);
  }

  #issueTokens() {
    this.tokenCount += 1;
    this.validAccess = `access-${this.tokenCount}`;
    this.validRefresh = `refresh-${this.tokenCount}`;
    return jsonResponse(200, {
      access_token: this.validAccess,
      refresh_token: this.validRefresh,
      token_type: 'Bearer',
      expires_in: 7200,
    });
  }

  /** Make the current access token expire, like the server after 2 hours. */
  expireAccessToken() {
    this.validAccess = null;
  }

  async fetch(input, init = {}) {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    this.calls.push({ method, path: url.pathname, query: Object.fromEntries(url.searchParams) });
    if (this.down) {
      throw new TypeError('fetch failed');
    }
    if (url.pathname === '/oauth/token') {
      const form = new URLSearchParams(init.body);
      if (
        form.get('grant_type') === 'password' &&
        form.get('username') === this.username &&
        form.get('password') === this.password
      ) {
        return this.#issueTokens();
      }
      if (
        form.get('grant_type') === 'refresh_token' &&
        form.get('refresh_token') === this.validRefresh
      ) {
        return this.#issueTokens();
      }
      return jsonResponse(401, { error: 'invalid_grant' });
    }
    if (!url.pathname.startsWith('/api/v2/')) {
      return jsonResponse(404, { error: 'not_found' });
    }
    if (!this.validAccess || init.headers?.Authorization !== `Bearer ${this.validAccess}`) {
      return jsonResponse(401, { error: 'token_expired' });
    }
    const path = url.pathname.slice('/api/v2/'.length);
    let match;
    if (method === 'GET' && path === 'users/current.json') {
      return jsonResponse(200, this.user);
    }
    if (method === 'GET' && /^memberships\/\d+\/combined_schedule$/.test(path)) {
      return jsonResponse(200, { intervals: this.intervals });
    }
    if (method === 'GET' && (match = /^standby_duty_functions\/(\d+)$/.exec(path))) {
      const standby = this.functions[match[1]];
      return standby ? jsonResponse(200, standby) : jsonResponse(404, { error: 'not_found' });
    }
    if (method === 'GET' && path === 'incidents') {
      return jsonResponse(200, this.incidents.slice(0, Number(url.searchParams.get('per_page'))));
    }
    if (method === 'GET' && (match = /^incidents\/(\d+)$/.exec(path))) {
      return jsonResponse(200, {
        id: Number(match[1]),
        incident_responses: this.responses[match[1]] ?? [],
      });
    }
    if (method === 'POST' && (match = /^incidents\/(\d+)\/incident_responses$/.exec(path))) {
      const status = url.searchParams.get('status');
      const others = (this.responses[match[1]] ?? []).filter((r) => r.user_id !== this.user.id);
      this.responses[match[1]] = [
        ...others,
        { user_id: this.user.id, status, responded_at: new Date().toISOString() },
      ];
      return jsonResponse(201, {});
    }
    return jsonResponse(404, { error: 'not_found' });
  }
}

/**
 * A fake WebSocket class (the subset the stream uses). Every instance is
 * recorded in `FakeWebSocket.instances`; the test plays the server with
 * `receive()` and `serverClose()`.
 */
export function createFakeWebSocket() {
  return class FakeWebSocket {
    static instances = [];

    constructor(url) {
      this.url = url;
      this.sent = [];
      this.listeners = {};
      this.closed = false;
      FakeWebSocket.instances.push(this);
    }

    static get last() {
      return FakeWebSocket.instances.at(-1);
    }

    addEventListener(type, listener) {
      (this.listeners[type] ??= []).push(listener);
    }

    #emit(type, event = {}) {
      for (const listener of this.listeners[type] ?? []) {
        listener(event);
      }
    }

    send(data) {
      this.sent.push(JSON.parse(data));
    }

    receive(message) {
      this.#emit('message', { data: JSON.stringify(message) });
    }

    /** The server welcomes us and confirms the subscription. */
    handshake() {
      this.receive({ type: 'welcome' });
      this.receive({
        type: 'confirm_subscription',
        identifier: JSON.stringify({ channel: 'IncidentNotificationsChannel' }),
      });
    }

    pushIncident(incident) {
      this.receive({
        identifier: JSON.stringify({ channel: 'IncidentNotificationsChannel' }),
        message: incident,
      });
    }

    close() {
      this.serverClose();
    }

    serverClose() {
      if (this.closed) {
        return;
      }
      this.closed = true;
      this.#emit('close', { code: 1006 });
    }
  };
}

/** Let the pending promise callbacks run. */
export const flush = async () => {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

export const CONFIG = normalizeConfig({ username: 'jan@example.test', password: 'secret' });

/** A started service against the fake platform and the fake Gladys. */
export async function startService(t, { platform = new FakePlatform(), config = CONFIG } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  const gladys = createFakeGladys();
  const WebSocket = createFakeWebSocket();
  let changes = 0;
  const service = new FireServiceRotaService(gladys, {
    fetch: platform.fetch,
    WebSocket,
    onChange: () => {
      changes += 1;
    },
  });
  t.after(() => service.stop());
  const started = await service.start(config);
  return { gladys, platform, service, WebSocket, started, changes: () => changes };
}
