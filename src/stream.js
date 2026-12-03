// -----------------------------------------------------------------------------
// Real-time incident notifications.
//
// FireServiceRota pushes the callouts over an ActionCable WebSocket
// (`wss://<host>/cable?access_token=...`), like the Home Assistant
// integration: the server says `welcome`, we subscribe to the
// `IncidentNotificationsChannel`, then every incident (new or updated) arrives
// as `{ identifier, message: { id, body, prio, address... } }`. The server
// pings every 3 seconds: a silent socket is a dead one.
//
// Incidents are not replayed by the server, so every second offline counts:
// the first reconnection is immediate and the delay never exceeds 5 seconds.
// Uses the WebSocket global of Node 22 (no extra dependency).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'incident-stream' });

export const INCIDENT_CHANNEL = 'IncidentNotificationsChannel';
const CHANNEL_IDENTIFIER = JSON.stringify({ channel: INCIDENT_CHANNEL });

export const RECONNECT_DELAY_MAX_MS = 5_000;
// No frame for this long (the server pings every 3 s): reconnect.
export const SILENCE_TIMEOUT_MS = 15_000;
// A connection that lived shorter than this does not reset the retry delay.
const STABLE_CONNECTION_MS = 10_000;
// How many incident ids are remembered to tell a new incident from an update.
const RECENT_INCIDENTS = 30;

export class IncidentStream {
  /**
   * @param {object} options
   * @param {() => string} options.url builds the URL with the CURRENT token
   * @param {(incident: object, trigger: 'new' | 'update') => void} options.onIncident
   * @param {() => Promise<void>} [options.onConnectFailed] a connection ended
   *   without the server welcoming us: an expired token is the usual cause,
   *   renew it before the next attempt
   * @param {(connected: boolean) => void} [options.onStatus]
   * @param {typeof WebSocket} [options.WebSocket] injected by the tests
   */
  constructor({ url, onIncident, onConnectFailed, onStatus, WebSocket: WebSocketImpl }) {
    this.url = url;
    this.onIncident = onIncident;
    this.onConnectFailed = onConnectFailed;
    this.onStatus = onStatus;
    this.WebSocket = WebSocketImpl ?? globalThis.WebSocket;
    this.socket = null;
    this.running = false;
    this.connected = false;
    this.delay = 0;
    this.recentIds = [];
    this.reconnectTimer = null;
    this.silenceTimer = null;
  }

  start() {
    if (this.running) {
      return;
    }
    this.running = true;
    this.delay = 0;
    this.#connect();
  }

  stop() {
    this.running = false;
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.silenceTimer);
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
    this.#setConnected(false);
  }

  #setConnected(connected) {
    if (this.connected !== connected) {
      this.connected = connected;
      this.onStatus?.(connected);
    }
  }

  #armSilenceTimer(socket) {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => {
      logger.warn('No frame from the incident stream, reconnecting');
      try {
        socket.close();
      } catch {
        // The close handler reconnects anyway.
      }
      this.#onClose(socket);
    }, SILENCE_TIMEOUT_MS);
  }

  #connect() {
    if (!this.running) {
      return;
    }
    let socket;
    try {
      socket = new this.WebSocket(this.url());
    } catch (err) {
      logger.warn(`Incident stream connection failed: ${err.name}`);
      this.#scheduleReconnect(false, 0);
      return;
    }
    this.socket = socket;
    socket.welcomed = false;
    socket.openedAt = Date.now();
    this.#armSilenceTimer(socket);
    socket.addEventListener('message', (event) => this.#onMessage(socket, event.data));
    socket.addEventListener('close', () => this.#onClose(socket));
    // An error is always followed by a close event: nothing to do here but
    // not crash on an unhandled error event. Never log the event: the URL in
    // it carries the token.
    socket.addEventListener('error', () => {});
  }

  #onMessage(socket, raw) {
    if (socket !== this.socket) {
      return;
    }
    this.#armSilenceTimer(socket);
    let message;
    try {
      message = JSON.parse(typeof raw === 'string' ? raw : raw.toString());
    } catch {
      logger.debug('Ignoring a malformed frame');
      return;
    }
    switch (message.type) {
      case 'welcome':
        socket.welcomed = true;
        socket.send(JSON.stringify({ command: 'subscribe', identifier: CHANNEL_IDENTIFIER }));
        return;
      case 'confirm_subscription':
        logger.info('Subscribed to the incident notifications');
        this.#setConnected(true);
        return;
      case 'reject_subscription':
        logger.warn('The incident subscription was refused');
        return;
      case 'disconnect':
        // e.g. `{ reason: 'unauthorized' }`: the close follows, and the token
        // is renewed before the next attempt.
        socket.welcomed = false;
        return;
      case 'ping':
        return;
      default:
        break;
    }
    if (message.type !== undefined || !message.message) {
      return;
    }
    let channel;
    try {
      channel = JSON.parse(message.identifier).channel;
    } catch {
      return;
    }
    if (channel !== INCIDENT_CHANNEL || message.message.id === undefined) {
      return;
    }
    const incident = message.message;
    const isNew = !this.recentIds.includes(incident.id);
    if (isNew) {
      this.recentIds.push(incident.id);
      if (this.recentIds.length > RECENT_INCIDENTS) {
        this.recentIds.shift();
      }
    }
    try {
      this.onIncident(incident, isNew ? 'new' : 'update');
    } catch (err) {
      logger.error('Incident handler failed', err);
    }
  }

  #onClose(socket) {
    if (socket !== this.socket) {
      return;
    }
    this.socket = null;
    clearTimeout(this.silenceTimer);
    this.#setConnected(false);
    if (!this.running) {
      return;
    }
    const lived = Date.now() - socket.openedAt;
    this.#scheduleReconnect(socket.welcomed, lived);
  }

  #scheduleReconnect(welcomed, lived) {
    if (welcomed && lived >= STABLE_CONNECTION_MS) {
      this.delay = 0;
    }
    const delay = this.delay;
    this.delay = Math.min(Math.max(this.delay * 2, 1_000), RECONNECT_DELAY_MAX_MS);
    logger.info(`Incident stream lost, reconnecting in ${delay / 1000} s`);
    this.reconnectTimer = setTimeout(async () => {
      if (!welcomed && this.onConnectFailed) {
        try {
          await this.onConnectFailed();
        } catch (err) {
          logger.warn(`Token renewal before reconnection failed: ${err.message}`);
        }
      }
      this.#connect();
    }, delay);
  }
}
