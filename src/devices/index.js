// -----------------------------------------------------------------------------
// Device dispatch.
//
// The integration publishes ONE device per account (see responder.js): this
// module routes the Gladys calls that target it — polls and commands — to the
// service (src/service.js), which holds the account state.
// -----------------------------------------------------------------------------

import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { SCENE_TRIGGERS, responseMessage } from '../service.js';
import { FEATURE } from './responder.js';

// Every scene trigger key the integration fires: each one must be declared in
// the manifest `scene_triggers` field, or the core answers 404 (see the tests).
export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);

// Gladys' poll ticks drift by a few milliseconds: a read due within the next
// half-minute runs now, so a 300 s interval does not slip to 360 s.
const POLL_TOLERANCE_MS = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES / 2;

/** The device belongs to the account the service is logged in. */
export function isResponderDevice(service, device) {
  return Boolean(service.ids) && device?.external_id === service.ids.device;
}

/**
 * Create the `onPoll` dispatcher: refresh the account at the interval the
 * user chose (`poll_frequency` config, in seconds).
 *
 * Gladys polls a device at a fixed pace, at most once a minute
 * (DEVICE_POLL_FREQUENCIES). The device declares that minute, and the slower
 * interval of the config is applied here by skipping the polls in between:
 * the user can change it at any time, without re-creating the device.
 *
 * Resolves `true` when the account was read, `false` when the poll was
 * skipped or the read failed (retried at the next poll).
 */
export function createPoller() {
  let lastRead;
  return async function pollDevice(service, device, config) {
    if (!isResponderDevice(service, device)) {
      return false;
    }
    const now = Date.now();
    if (
      lastRead !== undefined &&
      now - lastRead < config.poll_frequency * 1000 - POLL_TOLERANCE_MS
    ) {
      return false;
    }
    const ok = await service.refresh();
    if (ok) {
      lastRead = now;
    }
    return ok;
  };
}

/**
 * Handler of `onSetValue`: the only controllable feature is the incident
 * response (1 acknowledges, 0 rejects). Throws when the response cannot be
 * sent, so Gladys shows the failure.
 */
export async function setDeviceValue(service, device, feature, value) {
  const ids = service.ids;
  if (!isResponderDevice(service, device)) {
    throw new Error(`Unknown device ${device.external_id}`);
  }
  if (feature.external_id !== ids.feature(FEATURE.INCIDENT_RESPONSE)) {
    throw new Error(`The feature ${feature.external_id} is read-only`);
  }
  const acknowledge = Number(value) === 1;
  const result = await service.respond(acknowledge);
  if (!result.sent) {
    const message = responseMessage(result, acknowledge);
    throw new Error(message.en);
  }
}
