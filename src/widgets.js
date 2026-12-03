// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`).
//
// `responder_status` shows what a volunteer looks at when the pager goes off:
// on duty or not (and until when), the last incident with its priority and
// address, the response sent, and two buttons to acknowledge or reject the
// incident while it can still be answered. The content is declarative: the
// core renders it with its own theme and picks the language from the
// multi-language objects.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { responseMessage } from './service.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const RESPONDER_STATUS_WIDGET = 'responder_status';

// Keys of the `button` actions the content declares.
export const WIDGET_ACTIONS = { ACKNOWLEDGE: 'acknowledge', REJECT: 'reject' };

const L = {
  duty: { en: 'Duty', fr: 'Garde', de: 'Dienst', es: 'Guardia' },
  onDuty: { en: 'On duty', fr: 'De garde', de: 'Im Dienst', es: 'De guardia' },
  offDuty: { en: 'Not on duty', fr: 'Pas de garde', de: 'Nicht im Dienst', es: 'Fuera de guardia' },
  until: { en: 'Until', fr: 'Jusqu’à', de: 'Bis', es: 'Hasta' },
  function: { en: 'Function', fr: 'Fonction', de: 'Funktion', es: 'Función' },
  response: { en: 'My response', fr: 'Ma réponse', de: 'Meine Antwort', es: 'Mi respuesta' },
  acknowledged: { en: 'Coming', fr: 'Je viens', de: 'Ich komme', es: 'Acudo' },
  rejected: { en: 'Not coming', fr: 'Je ne viens pas', de: 'Ich komme nicht', es: 'No acudo' },
  noResponse: { en: 'None yet', fr: 'Pas encore', de: 'Noch keine', es: 'Aún ninguna' },
  connection: { en: 'Connection', fr: 'Connexion', de: 'Verbindung', es: 'Conexión' },
  online: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  offline: { en: 'Disconnected', fr: 'Déconnecté', de: 'Getrennt', es: 'Desconectado' },
  noIncident: {
    en: 'No incident received yet.',
    fr: 'Aucune intervention reçue pour l’instant.',
    de: 'Noch kein Einsatz empfangen.',
    es: 'Aún no se ha recibido ninguna intervención.',
  },
  notConnected: {
    en: 'Not connected to FireServiceRota: check the configuration.',
    fr: 'Non connecté à FireServiceRota : vérifiez la configuration.',
    de: 'Nicht mit FireServiceRota verbunden: Konfiguration prüfen.',
    es: 'Sin conexión con FireServiceRota: compruebe la configuración.',
  },
  incident: { en: 'Incident', fr: 'Intervention', de: 'Einsatz', es: 'Intervención' },
  acknowledge: { en: 'I am coming', fr: 'Je viens', de: 'Ich komme', es: 'Acudo' },
  reject: { en: 'Not coming', fr: 'Je ne viens pas', de: 'Komme nicht', es: 'No acudo' },
};

const clip = (value, max) =>
  typeof value === 'string' && value.length > max ? `${value.slice(0, max - 1)}…` : value;

/**
 * `03/12 18:30` from an API date, in the time zone the platform wrote it in
 * (the fire station's): the container clock may run in UTC.
 */
export function formatStationTime(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? '');
  if (!match) {
    return null;
  }
  const [, , month, day, hours, minutes] = match;
  return `${day}/${month} ${hours}:${minutes}`;
}

function dutyItems(service) {
  const items = [
    {
      label: L.duty,
      icon: 'shield',
      value: service.onDuty ? L.onDuty : L.offDuty,
      color: service.onDuty ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  const until = service.onDuty ? formatStationTime(service.availability?.end_time) : null;
  if (until) {
    items.push({ label: L.until, icon: 'clock', value: until, color: WIDGET_COLORS.NEUTRAL });
  }
  if (service.onDuty && service.availability?.assigned_function) {
    items.push({
      label: L.function,
      icon: 'user',
      value: clip(service.availability.assigned_function, 40),
      color: WIDGET_COLORS.INFO,
    });
  }
  return items;
}

function responseItem(service) {
  const status = service.response?.status;
  if (status === 'acknowledged') {
    return {
      label: L.response,
      icon: 'check',
      value: L.acknowledged,
      color: WIDGET_COLORS.SUCCESS,
    };
  }
  if (status === 'rejected') {
    return { label: L.response, icon: 'x', value: L.rejected, color: WIDGET_COLORS.DANGER };
  }
  return {
    label: L.response,
    icon: 'help-circle',
    value: L.noResponse,
    color: WIDGET_COLORS.WARNING,
  };
}

function incidentCard(incident) {
  const address = incident.address?.formatted_address;
  const item = {
    title: clip(incident.body || L.incident.en, 60),
    description: clip([incident.body, address].filter(Boolean).join('\n\n') || L.incident.en, 2000),
  };
  if (address) {
    item.subtitle = clip(address, 80);
  }
  if (incident.created_at) {
    item.date = incident.created_at;
  }
  if (incident.prio) {
    item.badge = {
      text: clip(String(incident.prio).toUpperCase(), 16),
      // Priority "a…" is the most urgent one, like the Home Assistant icon.
      color: String(incident.prio).toLowerCase().startsWith('a')
        ? WIDGET_COLORS.DANGER
        : WIDGET_COLORS.WARNING,
    };
  }
  return { type: 'card-list', display: 'list', items: [item] };
}

/** The widget content for the current state of the service. */
export function buildResponderContent(service) {
  if (!service.account) {
    return {
      ttl_seconds: 60,
      components: [{ type: 'text', variant: 'body', text: L.notConnected }],
    };
  }
  const components = [];
  if (service.incident) {
    components.push(incidentCard(service.incident));
  } else {
    components.push({ type: 'text', variant: 'caption', text: L.noIncident });
  }
  const items = [...dutyItems(service)];
  if (service.incident) {
    items.push(responseItem(service));
  }
  items.push({
    label: L.connection,
    icon: 'wifi',
    value: service.online === false ? L.offline : L.online,
    color: service.online === false ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
  });
  components.push({ type: 'status', items });
  // The buttons only show while the incident can be answered.
  if (service.responseBlocker() === null) {
    components.push(
      {
        type: 'button',
        label: L.acknowledge,
        icon: 'check',
        style: 'primary',
        action: { key: WIDGET_ACTIONS.ACKNOWLEDGE, confirm: true },
      },
      {
        type: 'button',
        label: L.reject,
        icon: 'x',
        style: 'danger',
        action: { key: WIDGET_ACTIONS.REJECT, confirm: true },
      },
    );
  }
  return {
    // The service nudges the widget on every change (incident, duty,
    // response, connection): the TTL is only a safety net, short enough to
    // hide the buttons once the response window closes.
    ttl_seconds: 60,
    components,
  };
}

export const WIDGETS = {
  [RESPONDER_STATUS_WIDGET]: {
    async get(service) {
      logger.debug(`onWidgetGet <- ${RESPONDER_STATUS_WIDGET}`);
      return buildResponderContent(service);
    },

    // Resolve the toast shown to the user. A response that cannot be sent is
    // explained, not thrown: the user sees why.
    async action(service, { actionKey }) {
      logger.info(`onWidgetAction <- ${RESPONDER_STATUS_WIDGET}.${actionKey}`);
      if (actionKey !== WIDGET_ACTIONS.ACKNOWLEDGE && actionKey !== WIDGET_ACTIONS.REJECT) {
        throw new Error(`Unknown widget action: ${actionKey}`);
      }
      const acknowledge = actionKey === WIDGET_ACTIONS.ACKNOWLEDGE;
      const result = await service.respond(acknowledge);
      return responseMessage(result, acknowledge);
    },
  },
};

/**
 * Freshness nudge: ask the core to re-pull every widget now. Rate-limited
 * core-side (1 per 10 s per widget), dropped while disconnected.
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
