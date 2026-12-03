// -----------------------------------------------------------------------------
// The FireServiceRota account, as Gladys sees it.
//
// Holds the runtime state (login, availability, current incident, response)
// and turns it into Gladys calls: device states, scene events, connection
// status. index.js only wires the SDK handlers to the methods below; the
// tests drive the same methods against the SDK's fake Gladys, with a fake
// `fetch` and a fake `WebSocket`.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { ApiError, FireServiceRotaApi, InvalidAuthError } from './api.js';
import { isConfigured } from './config.js';
import { FEATURE, buildResponderDevice, responderIds } from './devices/responder.js';
import { IncidentStream } from './stream.js';
import { t } from './i18n.js';

const logger = createLogger({ name: 'fireservicerota' });

// Scene trigger keys, as declared in the manifest `scene_triggers` field.
// Keys are forever: scenes store them.
export const SCENE_TRIGGERS = {
  INCIDENT_RECEIVED: 'incident_received',
  INCIDENT_UPDATED: 'incident_updated',
  DUTY_CHANGED: 'duty_changed',
  CONNECTION_LOST: 'connection_lost',
};

// Values of the `duty` filter of the duty_changed trigger.
export const DUTY_VALUES = { ON: 'on_duty', OFF: 'off_duty' };

// Values of the `reason` filter of the connection_lost trigger.
export const LOST_REASONS = { AUTH: 'authentication', API: 'api', STREAM: 'stream' };

// Like the Home Assistant switch: an incident can be answered for 30 minutes
// when the platform does not say until when (`can_respond_until`).
export const RESPONSE_WINDOW_MS = 30 * 60 * 1000;

// A stream reconnection takes a few seconds: only a longer outage is reported.
export const STREAM_GRACE_MS = 60 * 1000;

// Delay before a new login attempt when FireServiceRota was unreachable.
export const START_RETRY_MS = 60 * 1000;

const STATE_HEARTBEAT_MS = 30 * 60 * 1000;
const MAX_TEXT = 1000;

const truncate = (value, max = MAX_TEXT) =>
  typeof value === 'string' && value.length > max ? `${value.slice(0, max - 1)}…` : value;

/** The flat scene event data of an incident (keys declared in the manifest). */
export function incidentEventData(deviceId, incident) {
  const address = incident.address ?? {};
  const toNumber = (value) =>
    Number.isFinite(Number(value)) && value !== null ? Number(value) : null;
  return {
    device: deviceId,
    priority: incident.prio ?? null,
    incident_id: String(incident.id),
    body: truncate(incident.body ?? '') ?? '',
    incident_type: incident.type ?? null,
    address: truncate(address.formatted_address ?? '') ?? '',
    latitude: toNumber(address.latitude),
    longitude: toNumber(address.longitude),
    created_at: incident.created_at ?? null,
    speech_url: truncate(incident.message_to_speech_url ?? null),
    responder_mode: incident.responder_mode ?? null,
  };
}

/** The message shown after a response attempt (`respond` result). */
export function responseMessage({ sent, blocker }, acknowledge) {
  if (!sent) {
    return t(blocker);
  }
  return t(acknowledge ? 'acknowledged' : 'rejected');
}

export class FireServiceRotaService {
  /**
   * @param {object} gladys the SDK client (or the fake one in the tests)
   * @param {object} [options]
   * @param {typeof fetch} [options.fetch]
   * @param {typeof WebSocket} [options.WebSocket]
   * @param {() => void} [options.onChange] the data shown by the widget changed
   */
  constructor(gladys, { fetch: fetchImpl, WebSocket: WebSocketImpl, onChange } = {}) {
    this.gladys = gladys;
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.WebSocket = WebSocketImpl;
    this.onChange = onChange ?? (() => {});
    this.config = null;
    this.api = null;
    this.stream = null;
    this.account = null;
    this.availability = null;
    this.incident = null;
    this.response = null;
    this.apiOk = null;
    this.streamOk = true;
    this.online = null;
    this.authFailed = false;
    this.streamGraceTimer = null;
    this.retryTimer = null;
  }

  /** External ids of the account device (null before the first login). */
  get ids() {
    return responderIds(this.gladys, this.account);
  }

  get onDuty() {
    return this.availability?.available === true;
  }

  /** The devices to publish in the Discovery tab. */
  discoveredDevices() {
    return this.account ? [buildResponderDevice(this.gladys, this.account)] : [];
  }

  /**
   * (Re)start with a configuration: log in, publish the device, read the
   * state, open the incident stream. Never throws: a failure is reported
   * through the connection status, and the next poll retries.
   */
  async start(config) {
    this.stop();
    this.config = config;
    this.online = null;
    this.apiOk = null;
    this.streamOk = true;
    this.authFailed = false;
    if (!isConfigured(config)) {
      this.account = null;
      await this.gladys.setConnectionStatus(false, t('notConfigured'));
      return false;
    }
    this.api = new FireServiceRotaApi({
      host: config.platform,
      username: config.username,
      password: config.password,
      fetch: this.fetch,
    });
    try {
      await this.#login();
    } catch (err) {
      await this.#reportFailure(err);
      // Without a login there is no device to poll: retry the start itself,
      // unless the password was refused.
      if (!this.authFailed) {
        this.retryTimer = setTimeout(() => {
          this.start(config).catch((retryErr) => logger.error('Restart failed', retryErr));
        }, START_RETRY_MS);
      }
      return false;
    }
    await this.#restoreLastIncident();
    await this.refresh();
    if (this.authFailed) {
      return false;
    }
    this.#startStream();
    return true;
  }

  /** Already started with this very configuration (a Gladys reconnection). */
  isRunningWith(config) {
    return (
      this.stream !== null &&
      this.config !== null &&
      ['platform', 'username', 'password'].every((key) => this.config[key] === config[key])
    );
  }

  /**
   * After a Gladys reconnection with an unchanged configuration: the
   * incident stream kept running, only the Gladys side is re-synchronized
   * (device, states, connection status).
   */
  async resync() {
    await this.gladys.publishDiscoveredDevices(this.discoveredDevices());
    this.online = null;
    return this.refresh();
  }

  stop() {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.stream?.stop();
    this.stream = null;
    clearTimeout(this.streamGraceTimer);
    this.streamGraceTimer = null;
  }

  async #login() {
    await this.api.login();
    const user = await this.api.getUser();
    const sameAccount =
      this.account?.userId === user.id && this.account?.platform === this.config.platform;
    this.account = {
      platform: this.config.platform,
      userId: user.id,
      name: user.name ?? [user.first_name, user.last_name].filter(Boolean).join(' '),
    };
    if (!sameAccount) {
      this.availability = null;
      this.incident = null;
      this.response = null;
    }
    await this.gladys.publishDiscoveredDevices(this.discoveredDevices());
  }

  async #restoreLastIncident() {
    if (this.incident) {
      return;
    }
    try {
      const [last] = await this.api.getIncidents(1);
      if (last?.id !== undefined) {
        this.incident = last;
        await this.#publishIncident();
      }
    } catch (err) {
      // Not essential: the next incident arrives over the stream anyway.
      logger.debug(`Last incident not restored: ${err.message}`);
    }
  }

  #startStream() {
    this.stream = new IncidentStream({
      url: () => this.api.streamUrl(),
      WebSocket: this.WebSocket,
      onIncident: (incident, trigger) => {
        this.handleIncident(incident, trigger).catch((err) =>
          logger.error('Incident publication failed', err),
        );
      },
      onConnectFailed: async () => {
        try {
          await this.api.renewTokens();
        } catch (err) {
          // A refused password stops the stream instead of retrying it.
          if (err instanceof InvalidAuthError) {
            await this.#reportFailure(err);
          }
          throw err;
        }
      },
      onStatus: (connected) => this.#onStreamStatus(connected),
    });
    this.stream.start();
    // The stream must be up within the grace delay, or it is reported.
    this.#onStreamStatus(false);
  }

  #onStreamStatus(connected) {
    clearTimeout(this.streamGraceTimer);
    this.streamGraceTimer = null;
    if (connected) {
      this.streamOk = true;
      this.#updateOnline(LOST_REASONS.STREAM).catch(() => {});
      return;
    }
    this.streamGraceTimer = setTimeout(() => {
      this.streamOk = false;
      this.#updateOnline(LOST_REASONS.STREAM).catch((err) =>
        logger.error('Connection status update failed', err),
      );
    }, STREAM_GRACE_MS);
  }

  /** Recompute the overall connection state, report the transitions. */
  async #updateOnline(reason, message) {
    const online = this.apiOk !== false && this.streamOk;
    const before = this.online;
    this.online = online;
    if (online === before) {
      return;
    }
    if (online) {
      await this.gladys.setConnectionStatus(true);
    } else {
      const statusMessage =
        message ?? (this.apiOk === false ? t('apiUnreachable') : t('streamDown'));
      await this.gladys.setConnectionStatus(false, statusMessage);
      // Only a lost connection is an event: the first failure on start is
      // already shown by the connection status.
      if (before === true && this.ids) {
        await this.gladys
          .publishSceneEvent(SCENE_TRIGGERS.CONNECTION_LOST, { device: this.ids.device, reason })
          .catch((err) => logger.error('connection_lost event refused', err));
      }
    }
    this.onChange();
  }

  async #reportFailure(err) {
    if (err instanceof InvalidAuthError) {
      logger.warn(`FireServiceRota login refused: ${err.message}`);
      this.authFailed = true;
      this.stop();
      this.apiOk = false;
      await this.#updateOnline(LOST_REASONS.AUTH, t('invalidAuth'));
      return;
    }
    logger.warn(`FireServiceRota request failed: ${err.message}`);
    this.apiOk = false;
    await this.#updateOnline(LOST_REASONS.API, t('apiUnreachable'));
  }

  /**
   * Poll: read the availability and the response to the current incident.
   * Resolves false when the API failed (reported through the status).
   */
  async refresh() {
    // A refused password is not retried until the configuration changes:
    // repeated failed logins could lock the account.
    if (!this.api || this.authFailed) {
      return false;
    }
    let availability;
    let response = this.response;
    try {
      if (!this.account) {
        await this.#login();
      }
      availability = await this.api.getAvailability(new Date());
      if (this.incident) {
        response = await this.api.getIncidentResponse(this.incident.id);
      }
    } catch (err) {
      if (!(err instanceof ApiError) && !(err instanceof InvalidAuthError)) {
        throw err;
      }
      await this.#reportFailure(err);
      return false;
    }
    this.apiOk = true;
    await this.#updateOnline(LOST_REASONS.API);
    await this.#applyAvailability(availability);
    await this.#applyResponse(response);
    return true;
  }

  async #applyAvailability(availability) {
    const before = this.availability;
    this.availability = availability;
    const ids = this.ids;
    await this.gladys.publishChangedStates(
      [{ device_feature_external_id: ids.feature(FEATURE.DUTY), state: this.onDuty ? 1 : 0 }],
      { heartbeat: STATE_HEARTBEAT_MS },
    );
    const changed =
      before?.available !== availability.available ||
      before?.assigned_function !== availability.assigned_function ||
      before?.end_time !== availability.end_time;
    if (changed) {
      this.onChange();
    }
    // The first read after a start is not a change: Gladys gets the state,
    // the scenes get no event.
    if (before && before.available !== availability.available) {
      await this.gladys.publishSceneEvent(SCENE_TRIGGERS.DUTY_CHANGED, {
        device: ids.device,
        duty: this.onDuty ? DUTY_VALUES.ON : DUTY_VALUES.OFF,
        assigned_function: availability.assigned_function ?? null,
        end_time: availability.end_time ?? null,
      });
    }
  }

  async #applyResponse(response) {
    const status = response?.status ?? null;
    const changed = status !== (this.response?.status ?? null);
    this.response = response;
    if (status === 'acknowledged' || status === 'rejected') {
      await this.gladys.publishChangedStates([
        {
          device_feature_external_id: this.ids.feature(FEATURE.INCIDENT_RESPONSE),
          state: status === 'acknowledged' ? 1 : 0,
        },
      ]);
    }
    if (changed) {
      this.onChange();
    }
  }

  async #publishIncident() {
    const ids = this.ids;
    const address = this.incident.address?.formatted_address ?? '';
    await this.gladys.publishChangedStates([
      {
        device_feature_external_id: ids.feature(FEATURE.INCIDENT),
        text: truncate(this.incident.body ?? '') || '-',
      },
      {
        device_feature_external_id: ids.feature(FEATURE.INCIDENT_ADDRESS),
        text: truncate(address) || '-',
      },
    ]);
  }

  /**
   * An incident pushed by the stream: `trigger` is `new` the first time its
   * id is seen, `update` afterwards (like the Home Assistant sensor).
   */
  async handleIncident(incident, trigger) {
    if (!this.account || !incident || incident.id === undefined) {
      return;
    }
    const isNew = trigger === 'new' && this.incident?.id !== incident.id;
    this.incident = { ...(isNew ? {} : this.incident), ...incident };
    if (isNew) {
      // A new incident has no response yet (the switch is "unknown").
      this.response = null;
    }
    logger.info(`Incident ${isNew ? 'received' : 'updated'} (id ${incident.id})`);
    await this.#publishIncident();
    await this.gladys.publishSceneEvent(
      isNew ? SCENE_TRIGGERS.INCIDENT_RECEIVED : SCENE_TRIGGERS.INCIDENT_UPDATED,
      incidentEventData(this.ids.device, this.incident),
    );
    this.onChange();
  }

  /** Until when the current incident can be answered (ms), or null. */
  responseDeadline() {
    if (!this.incident) {
      return null;
    }
    const until = Date.parse(this.incident.can_respond_until ?? '');
    if (Number.isFinite(until)) {
      return until;
    }
    const created = Date.parse(this.incident.created_at ?? '');
    return Number.isFinite(created) ? created + RESPONSE_WINDOW_MS : null;
  }

  /**
   * Why the current incident cannot be answered right now (a text key of
   * src/i18n.js), or null when it can.
   */
  responseBlocker(now = Date.now()) {
    if (!this.incident) {
      return 'noIncident';
    }
    const deadline = this.responseDeadline();
    if (deadline !== null && now > deadline) {
      return 'responseClosed';
    }
    // Like the Home Assistant switch: no response when not on duty.
    if (!this.onDuty) {
      return 'notOnDutyResponse';
    }
    return null;
  }

  /**
   * Acknowledge (`true`) or reject (`false`) the current incident.
   * Resolves `{ sent, blocker, status }`: a blocked response is not an error.
   */
  async respond(acknowledge) {
    const blocker = this.responseBlocker();
    if (blocker) {
      return { sent: false, blocker, status: this.response?.status ?? null };
    }
    await this.api.setIncidentResponse(this.incident.id, acknowledge);
    let response = { status: acknowledge ? 'acknowledged' : 'rejected' };
    try {
      response = (await this.api.getIncidentResponse(this.incident.id)) ?? response;
    } catch (err) {
      // Sent: the recorded response is read again at the next poll.
      logger.debug(`Response not read back: ${err.message}`);
    }
    await this.#applyResponse(response);
    return { sent: true, blocker: null, status: response.status };
  }

  /**
   * The `test_connection` action: log in with the saved configuration.
   */
  async testConnection(config) {
    if (!isConfigured(config)) {
      return t('notConfigured');
    }
    const api = new FireServiceRotaApi({
      host: config.platform,
      username: config.username,
      password: config.password,
      fetch: this.fetch,
    });
    try {
      await api.login();
      const user = await api.getUser();
      const availability = await api.getAvailability(new Date());
      const name =
        user.name ?? ([user.first_name, user.last_name].filter(Boolean).join(' ') || user.id);
      return t('connectedAs', {
        name,
        duty: availability.available ? t('onDuty') : t('offDuty'),
      });
    } catch (err) {
      if (err instanceof InvalidAuthError) {
        return t('invalidAuth');
      }
      return t('apiUnreachable');
    }
  }
}
