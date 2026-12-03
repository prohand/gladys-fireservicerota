// -----------------------------------------------------------------------------
// Entry point of the FireServiceRota integration for Gladys.
//
// SDK wiring only: the handlers are registered BEFORE connect(), and every
// one of them delegates to the service (src/service.js), which holds the
// FireServiceRota account: login, availability, incidents, responses.
//
// The SDK reads GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN and
// GLADYS_INTEGRATION_SELECTOR from the container environment.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './src/config.js';
import { createPoller, setDeviceValue } from './src/devices/index.js';
import { FireServiceRotaService } from './src/service.js';
import { SCENE_ACTIONS } from './src/scenes.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';

const gladys = new GladysIntegration();

// Current configuration (hot-reloaded via onConfigUpdated).
let config = normalizeConfig();

const service = new FireServiceRotaService(gladys, {
  // The widget shows the incident, the duty and the response: re-pull it as
  // soon as one of them changes.
  onChange: () => refreshWidgets(gladys),
});

// --- Discovery: Gladys asks for the list of devices --------------------------
gladys.onScanRequest(async () => {
  await gladys.publishDiscoveredDevices(service.discoveredDevices());
});

// --- Command: acknowledge (1) or reject (0) the current incident -------------
gladys.onSetValue(async (device, feature, value) => {
  logger.info(`onSetValue <- ${feature.external_id} = ${value}`);
  await setDeviceValue(service, device, feature, value);
});

// --- Polling: duty and response, at the interval of the configuration --------
const pollDevice = createPoller();
gladys.onPoll(async (device) => {
  await pollDevice(service, device, config);
});

// --- Manifest action: test the credentials -----------------------------------
gladys.onAction('test_connection', () => service.testConnection(config));

// --- Scene actions -----------------------------------------------------------
for (const [actionKey, handler] of Object.entries(SCENE_ACTIONS)) {
  gladys.onSceneAction(actionKey, (fields) => handler(service, { fields, config }));
}

// --- Dashboard widgets -------------------------------------------------------
for (const [widgetKey, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(widgetKey, (request) => widget.get(service, request));
  gladys.onWidgetAction(widgetKey, (actionKey, params, { settings }) =>
    widget.action(service, { actionKey, params, settings }),
  );
}

// --- Configuration updated by the user ---------------------------------------
gladys.onConfigUpdated(async (newConfig) => {
  logger.info('onConfigUpdated -> restarting with the new configuration');
  config = normalizeConfig(newConfig);
  await service.start(config);
  refreshWidgets(gladys);
});

// --- Connection lifecycle ----------------------------------------------------
gladys.on('connected', async () => {
  try {
    config = normalizeConfig(await gladys.getConfig());
    if (service.isRunningWith(config)) {
      // A Gladys reconnection: the incident stream kept running, only the
      // Gladys side needs a resync.
      await service.resync();
    } else {
      await service.start(config);
    }
    // The nudges sent while the socket was down were dropped.
    refreshWidgets(gladys);
  } catch (err) {
    logger.error('Post-connection initialization failed', err);
    await gladys
      .setConnectionStatus(false, {
        en: 'Initialization failed, check the integration logs.',
        fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
        de: 'Die Initialisierung ist fehlgeschlagen, prüfen Sie die Protokolle.',
        es: 'La inicialización ha fallado, consulte los registros de la integración.',
      })
      .catch(() => {});
  }
});

// --- Graceful shutdown -------------------------------------------------------
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  service.stop();
});

// --- Startup -----------------------------------------------------------------
logger.info('Starting the FireServiceRota integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
