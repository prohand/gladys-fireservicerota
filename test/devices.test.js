import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createPoller, setDeviceValue } from '../src/devices/index.js';
import { FEATURE, buildResponderDevice, platformDeviceId } from '../src/devices/responder.js';
import { PLATFORMS, normalizeConfig } from '../src/config.js';
import { CONFIG, DUTY_INTERVAL, FakePlatform, INCIDENT, flush, startService } from './helpers.js';

const ACCOUNT = { platform: PLATFORMS.BRANDWEERROOSTER, userId: 42, name: 'Jan Jansen' };

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks the payload like the host API does: external_id
  // prefix, known category/type, poll_frequency, the feature columns...
  const gladys = createFakeGladys();
  await gladys.publishDiscoveredDevices([buildResponderDevice(gladys, ACCOUNT)]);
  assert.equal(gladys.fake.discoveredDevices.length, 1);
});

test('every feature carries the columns Gladys needs to create it', () => {
  const device = buildResponderDevice(createFakeGladys(), ACCOUNT);
  for (const feature of device.features) {
    const where = `${device.name} / ${feature.name ?? feature.external_id}`;
    assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
    assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
    assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
    assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
    assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
    assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
  }
});

test('the device is polled every minute (the config interval is applied by the poller)', () => {
  const device = buildResponderDevice(createFakeGladys(), ACCOUNT);
  assert.equal(device.should_poll, true);
  assert.equal(device.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
});

test('the external ids come from the platform and the user id, never a label', () => {
  const gladys = createFakeGladys();
  assert.equal(platformDeviceId(PLATFORMS.BRANDWEERROOSTER, 42), 'brandweerrooster-42');
  assert.equal(platformDeviceId(PLATFORMS.FIRESERVICEROTA, 42), 'fireservicerota-42');
  const renamed = buildResponderDevice(gladys, { ...ACCOUNT, name: 'Someone else' });
  assert.equal(renamed.external_id, buildResponderDevice(gladys, ACCOUNT).external_id);
  const ids = renamed.features.map((f) => f.external_id);
  assert.deepEqual(
    ids.map((id) => id.split(':').at(-1)),
    [FEATURE.DUTY, FEATURE.INCIDENT, FEATURE.INCIDENT_ADDRESS, FEATURE.INCIDENT_RESPONSE],
  );
});

test('only the incident response is controllable', () => {
  const device = buildResponderDevice(createFakeGladys(), ACCOUNT);
  const writable = device.features.filter((f) => !f.read_only).map((f) => f.external_id);
  assert.deepEqual(writable, [`${device.external_id}:${FEATURE.INCIDENT_RESPONSE}`]);
});

test('the poller reads the account at the refresh interval of the config', async (t) => {
  const { service, platform } = await startService(t);
  const pollDevice = createPoller();
  const device = { external_id: service.ids.device };
  const everyFiveMinutes = normalizeConfig({ ...CONFIG, poll_frequency: 300 });
  const reads = () => platform.calls.filter((c) => c.path.endsWith('combined_schedule')).length;
  const before = reads();

  assert.equal(await pollDevice(service, device, everyFiveMinutes), true, 'the first poll reads');
  for (let minute = 1; minute < 5; minute += 1) {
    t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
    assert.equal(
      await pollDevice(service, device, everyFiveMinutes),
      false,
      `skipped at ${minute}`,
    );
  }
  t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES - 50);
  assert.equal(await pollDevice(service, device, everyFiveMinutes), true, 'read again at 5 min');
  assert.equal(reads() - before, 2);
  assert.equal(await pollDevice(service, { external_id: 'unknown' }, everyFiveMinutes), false);
});

test('a failed poll is retried at the next one', async (t) => {
  const platform = new FakePlatform();
  const { service } = await startService(t, { platform });
  const pollDevice = createPoller();
  const device = { external_id: service.ids.device };
  platform.down = true;
  assert.equal(await pollDevice(service, device, CONFIG), false);
  platform.down = false;
  t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(await pollDevice(service, device, CONFIG), true);
});

test('setting the response switch acknowledges or rejects the incident', async (t) => {
  const platform = new FakePlatform();
  platform.intervals = [DUTY_INTERVAL];
  const { gladys, service, WebSocket } = await startService(t, { platform });
  WebSocket.last.handshake();
  WebSocket.last.pushIncident(INCIDENT);
  await flush();
  const device = { external_id: service.ids.device };
  const feature = { external_id: service.ids.feature(FEATURE.INCIDENT_RESPONSE) };
  await setDeviceValue(service, device, feature, 1);
  assert.equal(gladys.fake.lastState(feature.external_id), 1);
  await setDeviceValue(service, device, feature, 0);
  assert.equal(gladys.fake.lastState(feature.external_id), 0);
});

test('a blocked response or a read-only feature fails the command', async (t) => {
  const { service } = await startService(t);
  const device = { external_id: service.ids.device };
  await assert.rejects(
    setDeviceValue(
      service,
      device,
      { external_id: service.ids.feature(FEATURE.INCIDENT_RESPONSE) },
      1,
    ),
    /no incident/,
  );
  await assert.rejects(
    setDeviceValue(service, device, { external_id: service.ids.feature(FEATURE.DUTY) }, 1),
    /read-only/,
  );
  await assert.rejects(
    setDeviceValue(service, { external_id: 'unknown' }, { external_id: 'x' }, 1),
    /Unknown device/,
  );
});
