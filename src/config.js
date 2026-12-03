// -----------------------------------------------------------------------------
// Integration configuration.
//
// The configuration is filled in by the user in Gladys, from the `config_schema`
// declared in `gladys-assistant-integration.json`. The SDK fetches it for you
// (`gladys.getConfig()`) and notifies you of every change through
// `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined`.
// -----------------------------------------------------------------------------

// The two platforms of the service, as in the Home Assistant integration:
// BrandweerRooster is the Dutch original, FireServiceRota its international
// brand. The value is the API host.
export const PLATFORMS = {
  BRANDWEERROOSTER: 'www.brandweerrooster.nl',
  FIRESERVICEROTA: 'www.fireservicerota.co.uk',
};

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest.
export const DEFAULT_CONFIG = {
  platform: PLATFORMS.BRANDWEERROOSTER,
  username: '',
  password: '',
  // Seconds between two reads of the availability (duty) and of the response
  // to the current incident. Gladys polls at most once a minute: slower
  // intervals are applied by skipping polls (see createPoller in
  // src/devices/index.js). The incidents themselves are pushed in real time.
  poll_frequency: 60,
};

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const platform = Object.values(PLATFORMS).includes(raw.platform)
    ? raw.platform
    : DEFAULT_CONFIG.platform;
  const pollFrequency = Number(raw.poll_frequency ?? DEFAULT_CONFIG.poll_frequency);
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    platform,
    username: String(raw.username ?? '').trim(),
    password: String(raw.password ?? ''),
    // Force the type: config may arrive as strings from a form.
    poll_frequency: Number.isFinite(pollFrequency)
      ? Math.min(Math.max(pollFrequency, 60), 3600)
      : DEFAULT_CONFIG.poll_frequency,
  };
}

/** Both credentials are filled in. */
export function isConfigured(config) {
  return config.username.length > 0 && config.password.length > 0;
}
