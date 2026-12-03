import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IncidentStream, SILENCE_TIMEOUT_MS } from '../src/stream.js';
import { INCIDENT, createFakeWebSocket, flush } from './helpers.js';

function createStream(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const WebSocket = createFakeWebSocket();
  const incidents = [];
  const statuses = [];
  let renewals = 0;
  const stream = new IncidentStream({
    url: () => `wss://www.example.test/cable?access_token=token-${renewals}`,
    onIncident: (incident, trigger) => incidents.push({ id: incident.id, trigger }),
    onConnectFailed: async () => {
      renewals += 1;
    },
    onStatus: (connected) => statuses.push(connected),
    WebSocket,
    ...overrides,
  });
  t.after(() => stream.stop());
  return { stream, WebSocket, incidents, statuses, renewals: () => renewals };
}

test('subscribes to the incident channel once welcomed', (t) => {
  const { stream, WebSocket, statuses } = createStream(t);
  stream.start();
  const socket = WebSocket.last;
  socket.handshake();
  assert.deepEqual(socket.sent, [
    {
      command: 'subscribe',
      identifier: JSON.stringify({ channel: 'IncidentNotificationsChannel' }),
    },
  ]);
  assert.deepEqual(statuses, [true]);
});

test('tells a new incident from an update', (t) => {
  const { stream, WebSocket, incidents } = createStream(t);
  stream.start();
  const socket = WebSocket.last;
  socket.handshake();
  socket.pushIncident(INCIDENT);
  socket.pushIncident({ ...INCIDENT, body: 'updated' });
  socket.pushIncident({ ...INCIDENT, id: 1002 });
  assert.deepEqual(incidents, [
    { id: 1001, trigger: 'new' },
    { id: 1001, trigger: 'update' },
    { id: 1002, trigger: 'new' },
  ]);
});

test('ignores pings, other channels and malformed frames', (t) => {
  const { stream, WebSocket, incidents } = createStream(t);
  stream.start();
  const socket = WebSocket.last;
  socket.handshake();
  socket.receive({ type: 'ping', message: 1 });
  socket.receive({ identifier: JSON.stringify({ channel: 'OtherChannel' }), message: { id: 1 } });
  socket.listeners.message[0]({ data: 'not json' });
  assert.deepEqual(incidents, []);
});

test('reconnects at once after a stable connection, renewing the token when not welcomed', async (t) => {
  const { stream, WebSocket, statuses, renewals } = createStream(t);
  stream.start();
  WebSocket.last.handshake();
  t.mock.timers.tick(10_000);
  WebSocket.last.receive({ type: 'ping' });
  t.mock.timers.tick(1_000);
  WebSocket.last.serverClose();
  assert.deepEqual(statuses, [true, false]);
  t.mock.timers.tick(0);
  await flush();
  assert.equal(WebSocket.instances.length, 2, 'immediate reconnection');
  assert.equal(renewals(), 0, 'welcomed: the token was fine');

  // Refused without a welcome (expired token): renew it before retrying.
  WebSocket.last.serverClose();
  t.mock.timers.tick(1_000);
  await flush();
  assert.equal(renewals(), 1);
  assert.equal(WebSocket.instances.length, 3);
  assert.match(WebSocket.last.url, /access_token=token-1$/);
});

test('a silent socket is closed and replaced', async (t) => {
  const { stream, WebSocket } = createStream(t);
  stream.start();
  WebSocket.last.handshake();
  t.mock.timers.tick(SILENCE_TIMEOUT_MS);
  assert.equal(WebSocket.instances[0].closed, true);
  t.mock.timers.tick(1_000);
  await flush();
  assert.equal(WebSocket.instances.length, 2);
});

test('stop closes the socket and never reconnects', async (t) => {
  const { stream, WebSocket } = createStream(t);
  stream.start();
  WebSocket.last.handshake();
  stream.stop();
  assert.equal(WebSocket.last.closed, true);
  t.mock.timers.tick(10_000);
  await flush();
  assert.equal(WebSocket.instances.length, 1);
});
