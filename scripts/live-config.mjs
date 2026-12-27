import { normalizeLiveConfiguration, normalizeLiveSettings } from '../src/live-config.mjs';

/** Shared by source builds, fork composition and the scheduled fork change check. */
export function resolveLiveConfiguration(base, profile = {}, environment = process.env) {
  // Validate the published artifact, but never copy another site's permission,
  // signaling endpoint or ICE settings into this deployment.
  normalizeLiveConfiguration(base);
  const settings = normalizeLiveSettings(profile.live ?? {});
  const overrides = {};
  const { PLAYGROUND_LIVE_ENABLED: flag, PLAYGROUND_LIVE_ENDPOINT: endpoint, PLAYGROUND_LIVE_ICE_SERVERS: ice } = environment;
  if (flag && !['true', 'false'].includes(flag)) throw new TypeError('PLAYGROUND_LIVE_ENABLED must be true or false.');
  if (endpoint) overrides.endpoint = endpoint;
  if (ice) {
    try { overrides.iceServers = JSON.parse(ice); }
    catch { throw new TypeError('PLAYGROUND_LIVE_ICE_SERVERS must be JSON.'); }
  }
  const local = normalizeLiveSettings({ ...settings, ...overrides });
  if (flag !== 'true' || profile.features?.live === false || !local.endpoint) {
    return normalizeLiveConfiguration({ enabled: false, endpoint: null, iceServers: null });
  }
  return normalizeLiveConfiguration({ enabled: true, endpoint: local.endpoint, iceServers: local.iceServers ?? null });
}
