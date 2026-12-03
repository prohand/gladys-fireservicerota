import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeConfig } from '../src/config.js';
import {
  SCENE_TRIGGERS,
  START_RETRY_MS,
  STREAM_GRACE_MS,
  incidentEventData,
} from '../src/service.js';
import { FEATURE } from '../src/devices/responder.js';
import { CONFIG, DUTY_INTERVAL, FakePlatform, INCIDENT, flush, startService } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

test('start publishes the account device and reports the connection', async (t) => {
  const { gladys, service, WebSocket, started } = await startService(t);
  assert.equal(started, true);
  const [device] = gladys.fake.discoveredDevices;
  assert.equal(device.external_id, service.ids.device);
  assert.match(device.external_id, /:responder:brandweerrooster-42$/);
  assert.equal(device.name, 'FireServiceRota Jan Jansen');
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.match(WebSocket.last.url, /^wss:\/\/www\.brandweerrooster\.nl\/cable\?access_token=/);
});

test('an unconfigured integration asks for the credentials', async (t) => {
  const { gladys, started } = await startService(t, { config: normalizeConfig() });
  assert.equal(started, false);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /username and password/);
  assert.equal(gladys.fake.discoveredDevices.length, 0);
});

test('a refused password is reported and not retried by the polls', async (t) => {
  const platform = new FakePlatform({ password: 'other' });
  const { gladys, service, started } = await startService(t, { platform });
  assert.equal(started, false);
  assert.match(gladys.fake.connectionStatus.message.en, /Login refused/);
  const logins = platform.calls.length;
  assert.equal(await service.refresh(), false);
  assert.equal(platform.calls.length, logins, 'no new login attempt');
});

test('the duty is published, and its changes fire duty_changed', async (t) => {
  const platform = new FakePlatform();
  const { gladys, service } = await startService(t, { platform });
  const dutyId = service.ids.feature(FEATURE.DUTY);
  assert.equal(gladys.fake.lastState(dutyId), 0);
  assert.equal(gladys.fake.sceneEvents.length, 0, 'the first read is not a change');

  platform.intervals = [DUTY_INTERVAL];
  await service.refresh();
  assert.equal(gladys.fake.lastState(dutyId), 1);
  assert.deepEqual(gladys.fake.sceneEvents.at(-1), {
    key: SCENE_TRIGGERS.DUTY_CHANGED,
    data: {
      device: service.ids.device,
      duty: 'on_duty',
      assigned_function: 'Driver',
      end_time: DUTY_INTERVAL.end_time,
    },
  });

  await service.refresh();
  assert.equal(gladys.fake.sceneEvents.length, 1, 'no change, no event');

  platform.intervals = [];
  await service.refresh();
  assert.equal(gladys.fake.sceneEvents.at(-1).data.duty, 'off_duty');
});

test('a pushed incident updates the texts and fires incident_received, then incident_updated', async (t) => {
  const { gladys, service, WebSocket, changes } = await startService(t);
  const before = changes();
  WebSocket.last.handshake();
  WebSocket.last.pushIncident(INCIDENT);
  await flush();
  assert.equal(gladys.fake.lastState(service.ids.feature(FEATURE.INCIDENT)), INCIDENT.body);
  assert.equal(
    gladys.fake.lastState(service.ids.feature(FEATURE.INCIDENT_ADDRESS)),
    INCIDENT.address.formatted_address,
  );
  const received = gladys.fake.sceneEvents.at(-1);
  assert.equal(received.key, SCENE_TRIGGERS.INCIDENT_RECEIVED);
  assert.equal(received.data.priority, 'a1');
  assert.equal(received.data.latitude, 52.37);
  assert.ok(changes() > before, 'the widget is nudged');

  WebSocket.last.pushIncident({ ...INCIDENT, body: 'P1 BR Woning Dorpsstraat 3 Amsterdam' });
  await flush();
  assert.equal(gladys.fake.sceneEvents.at(-1).key, SCENE_TRIGGERS.INCIDENT_UPDATED);
  assert.match(gladys.fake.lastState(service.ids.feature(FEATURE.INCIDENT)), /Dorpsstraat 3/);
});

test('the incident event data only carries keys the triggers declare', () => {
  const data = incidentEventData('ext:x:responder:brandweerrooster-42', INCIDENT);
  for (const key of [SCENE_TRIGGERS.INCIDENT_RECEIVED, SCENE_TRIGGERS.INCIDENT_UPDATED]) {
    const trigger = manifest.scene_triggers.find((entry) => entry.key === key);
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [name, value] of Object.entries(data)) {
      assert.ok(declared.includes(name), `${key}: data.${name} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `data.${name} must be a primitive`);
    }
  }
});

test('the last incident is restored on start, with its response', async (t) => {
  const platform = new FakePlatform();
  platform.incidents = [INCIDENT];
  platform.responses[INCIDENT.id] = [{ user_id: 42, status: 'acknowledged' }];
  const { gladys, service } = await startService(t, { platform });
  assert.equal(service.incident.id, INCIDENT.id);
  assert.equal(gladys.fake.lastState(service.ids.feature(FEATURE.INCIDENT_RESPONSE)), 1);
  assert.equal(gladys.fake.sceneEvents.length, 0, 'a restored incident is not a new one');
});

test('respond acknowledges the current incident when on duty', async (t) => {
  const platform = new FakePlatform();
  platform.intervals = [DUTY_INTERVAL];
  const { gladys, service, WebSocket } = await startService(t, { platform });
  WebSocket.last.handshake();
  WebSocket.last.pushIncident(INCIDENT);
  await flush();
  const result = await service.respond(true);
  assert.deepEqual(result, { sent: true, blocker: null, status: 'acknowledged' });
  assert.equal(gladys.fake.lastState(service.ids.feature(FEATURE.INCIDENT_RESPONSE)), 1);
  const reject = await service.respond(false);
  assert.equal(reject.status, 'rejected');
  assert.equal(gladys.fake.lastState(service.ids.feature(FEATURE.INCIDENT_RESPONSE)), 0);
});

test('respond explains why it cannot answer', async (t) => {
  const platform = new FakePlatform();
  const { service, WebSocket } = await startService(t, { platform });
  assert.equal((await service.respond(true)).blocker, 'noIncident');
  WebSocket.last.handshake();
  WebSocket.last.pushIncident(INCIDENT);
  await flush();
  assert.equal((await service.respond(true)).blocker, 'notOnDutyResponse');
  platform.intervals = [DUTY_INTERVAL];
  await service.refresh();
  t.mock.timers.tick(60 * 60 * 1000);
  assert.equal((await service.respond(true)).blocker, 'responseClosed');
  assert.equal(
    platform.calls.filter((c) => c.method === 'POST' && c.path.includes('incident_responses'))
      .length,
    0,
    'nothing was sent',
  );
});

test('a lost stream fires connection_lost after the grace delay, once', async (t) => {
  const { gladys, service, WebSocket } = await startService(t);
  WebSocket.last.handshake();
  await flush();
  // Stays down: every reconnection attempt is refused.
  WebSocket.last.serverClose();
  for (let elapsed = 0; elapsed <= STREAM_GRACE_MS; elapsed += 5_000) {
    t.mock.timers.tick(5_000);
    await flush();
    WebSocket.last.serverClose();
  }
  await flush();
  const lost = gladys.fake.sceneEvents.filter((e) => e.key === SCENE_TRIGGERS.CONNECTION_LOST);
  assert.deepEqual(lost, [
    { key: SCENE_TRIGGERS.CONNECTION_LOST, data: { device: service.ids.device, reason: 'stream' } },
  ]);
  assert.equal(gladys.fake.connectionStatus.connected, false);

  t.mock.timers.tick(5_000);
  await flush();
  WebSocket.last.handshake();
  await flush();
  assert.equal(gladys.fake.connectionStatus.connected, true, 'back online');
});

test('an unreachable API fires connection_lost with the api reason', async (t) => {
  const platform = new FakePlatform();
  const { gladys, service } = await startService(t, { platform });
  platform.down = true;
  assert.equal(await service.refresh(), false);
  assert.equal(gladys.fake.sceneEvents.at(-1).data.reason, 'api');
  platform.down = false;
  assert.equal(await service.refresh(), true);
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('a Gladys reconnection resyncs without restarting the stream', async (t) => {
  const { service, WebSocket } = await startService(t);
  assert.equal(service.isRunningWith(CONFIG), true);
  assert.equal(service.isRunningWith({ ...CONFIG, password: 'new' }), false);
  assert.equal(await service.resync(), true);
  assert.equal(WebSocket.instances.length, 1);
});

test('test_connection answers in four languages', async (t) => {
  const platform = new FakePlatform();
  platform.intervals = [DUTY_INTERVAL];
  const { service } = await startService(t, { platform });
  const message = await service.testConnection(CONFIG);
  assert.equal(message.en, 'Connected as Jan Jansen: on duty.');
  assert.equal(message.fr, 'Connecté en tant que Jan Jansen : de garde.');
  assert.ok(message.de && message.es);
  const refused = await service.testConnection({ ...CONFIG, password: 'wrong' });
  assert.match(refused.en, /Login refused/);
});

test('an unreachable platform at start is retried until it answers', async (t) => {
  const platform = new FakePlatform();
  platform.down = true;
  const { gladys, service, WebSocket, started } = await startService(t, { platform });
  assert.equal(started, false);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.equal(WebSocket.instances.length, 0);
  platform.down = false;
  t.mock.timers.tick(START_RETRY_MS);
  await flush();
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.ok(service.ids, 'logged in');
  assert.equal(WebSocket.instances.length, 1, 'the incident stream is open');
});
