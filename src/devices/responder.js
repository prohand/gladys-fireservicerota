// -----------------------------------------------------------------------------
// Device type: RESPONDER
//
// One device per FireServiceRota account (the firefighter), with the three
// entities of the Home Assistant integration:
//   - `duty`              on duty right now (binary, read-only, polled);
//   - `incident`          text of the last incident (pushed in real time),
//                         plus its address in `incident-address`;
//   - `incident-response` the answer to the current incident: 1 acknowledges
//                         ("I am coming"), 0 rejects. Controllable.
//
// The platform id is the user id given by the platform, prefixed with the
// platform (both platforms number their users independently): it never
// changes, unlike the username or the name.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { PLATFORMS } from '../config.js';

export const DEVICE_TYPE = 'responder';

// Feature keys: stored by Gladys, never rename them.
export const FEATURE = {
  DUTY: 'duty',
  INCIDENT: 'incident',
  INCIDENT_ADDRESS: 'incident-address',
  INCIDENT_RESPONSE: 'incident-response',
};

const PLATFORM_KEYS = {
  [PLATFORMS.BRANDWEERROOSTER]: 'brandweerrooster',
  [PLATFORMS.FIRESERVICEROTA]: 'fireservicerota',
};

/** `brandweerrooster-42`: unique and stable id of the account. */
export function platformDeviceId(platform, userId) {
  return `${PLATFORM_KEYS[platform] ?? 'fireservicerota'}-${userId}`;
}

/** External ids of the account device, or null before the first login. */
export function responderIds(gladys, account) {
  if (!account?.userId) {
    return null;
  }
  return gladys.externalIds(DEVICE_TYPE, platformDeviceId(account.platform, account.userId));
}

/**
 * Discovery payload of the account device.
 * @param {object} account `{ platform, userId, name }`
 */
export function buildResponderDevice(gladys, account) {
  const ids = responderIds(gladys, account);
  const label = account.name ? `FireServiceRota ${account.name}` : 'FireServiceRota';
  return {
    name: label,
    external_id: ids.device,
    // Polled to refresh the duty and the response (see createPoller); the
    // incidents themselves are pushed over the stream.
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: [
      {
        name: 'On duty',
        external_id: ids.feature(FEATURE.DUTY),
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
        min: 0,
        max: 1,
        // Read from the rota: Gladys cannot change it.
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Last incident',
        external_id: ids.feature(FEATURE.INCIDENT),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Incident address',
        external_id: ids.feature(FEATURE.INCIDENT_ADDRESS),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Incident response',
        external_id: ids.feature(FEATURE.INCIDENT_RESPONSE),
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
        min: 0,
        max: 1,
        // 1 acknowledges the incident, 0 rejects it.
        read_only: false,
        // The state published is the response the platform recorded.
        has_feedback: true,
        keep_history: true,
      },
    ],
  };
}
