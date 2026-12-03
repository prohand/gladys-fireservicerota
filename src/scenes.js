// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`).
//
// Each handler is keyed by the action `key` and receives the RESOLVED fields;
// it resolves the declared `outputs` (scalars only). A response that cannot be
// sent (no incident, window closed, not on duty) is not a failure: the
// `sent` output says so and the scene author gates on it. Only a network or
// API error throws, which fails this action alone.
//
// Scene TRIGGERS are fired by the service (src/service.js) when something
// happens: incident received or updated, duty change, connection lost.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

// Values of the `response` field of respond_to_incident.
export const RESPONSES = { ACKNOWLEDGE: 'acknowledge', REJECT: 'reject' };

export const SCENE_ACTIONS = {
  async respond_to_incident(service, { fields }) {
    const acknowledge = fields.response !== RESPONSES.REJECT;
    logger.info(`Scene action respond_to_incident <- ${acknowledge ? 'acknowledge' : 'reject'}`);
    const result = await service.respond(acknowledge);
    return {
      sent: result.sent,
      status: result.status ?? '',
      incident_id: service.incident ? String(service.incident.id) : '',
    };
  },

  async refresh_status(service) {
    logger.info('Scene action refresh_status');
    const ok = await service.refresh();
    if (!ok) {
      throw new Error('FireServiceRota is unreachable');
    }
    return {
      on_duty: service.onDuty,
      assigned_function: service.availability?.assigned_function ?? '',
      duty_end_time: service.onDuty ? (service.availability?.end_time ?? '') : '',
      response_status: service.response?.status ?? '',
    };
  },
};
