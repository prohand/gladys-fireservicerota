import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { DUTY_INTERVAL, FakePlatform, INCIDENT, flush, startService } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declarationOf = (key) => manifest.scene_actions.find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function assertDeclaredOutputs(key, outputs) {
  const declared = keysOf(declarationOf(key).outputs);
  for (const [name, value] of Object.entries(outputs)) {
    assert.ok(declared.includes(name), `output "${name}" is not declared, the core would drop it`);
    assert.ok(value === null || typeof value !== 'object', `output "${name}" must be a scalar`);
  }
}

test('respond_to_incident sends the chosen response and returns the declared outputs', async (t) => {
  const platform = new FakePlatform();
  platform.intervals = [DUTY_INTERVAL];
  const { service, WebSocket } = await startService(t, { platform });
  WebSocket.last.handshake();
  WebSocket.last.pushIncident(INCIDENT);
  await flush();

  const outputs = await SCENE_ACTIONS.respond_to_incident(service, {
    fields: { response: 'acknowledge' },
  });
  assert.deepEqual(outputs, { sent: true, status: 'acknowledged', incident_id: '1001' });
  assertDeclaredOutputs('respond_to_incident', outputs);

  const rejected = await SCENE_ACTIONS.respond_to_incident(service, {
    fields: { response: 'reject' },
  });
  assert.equal(rejected.status, 'rejected');
});

test('respond_to_incident reports a response it could not send through its output', async (t) => {
  // Not a failure: a scene action is never a condition.
  const { service } = await startService(t);
  const outputs = await SCENE_ACTIONS.respond_to_incident(service, {
    fields: { response: 'acknowledge' },
  });
  assert.deepEqual(outputs, { sent: false, status: '', incident_id: '' });
});

test('refresh_status reads the duty now', async (t) => {
  const platform = new FakePlatform();
  const { service } = await startService(t, { platform });
  platform.intervals = [DUTY_INTERVAL];
  const outputs = await SCENE_ACTIONS.refresh_status(service, { fields: {} });
  assert.deepEqual(outputs, {
    on_duty: true,
    assigned_function: 'Driver',
    duty_end_time: DUTY_INTERVAL.end_time,
    response_status: '',
  });
  assertDeclaredOutputs('refresh_status', outputs);
});

test('refresh_status fails when FireServiceRota is unreachable', async (t) => {
  const platform = new FakePlatform();
  const { service } = await startService(t, { platform });
  platform.down = true;
  await assert.rejects(SCENE_ACTIONS.refresh_status(service, { fields: {} }), /unreachable/);
});
