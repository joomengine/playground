import { normalizeLiveConfiguration, normalizeLiveSettings } from '../src/live-config.mjs';

/** Shared by source builds, fork composition and the scheduled fork change check. */
export function resolveLiveConfiguration(base, profile = {}, environment = process.env) {
  const live = normalizeLiveConfiguration(base);
  const settings = normalizeLiveSettings(profile.live ?? {});
  const overrides = {};
  const { PLAYGROUND_LIVE_ENABLED: flag, PLAYGROUND_LIVE_ENDPOINT: endpoint, PLAYGROUND_LIVE_ICE_SERVERS: ice } = environment;
  if (flag && !['true', 'false'].includes(flag)) throw new TypeError('PLAYGROUND_LIVE_ENABLED must be true or false.');
  if (endpoint) overrides.endpoint = endpoint;
  if (ice) {
    try { overrides.iceServers = JSON.parse(ice); }
    catch { throw new TypeError('PLAYGROUND_LIVE_ICE_SERVERS must be JSON.'); }
  }
  // A fork can always opt out. A dedicated signaling origin opts in even on staging.
  const enabled = profile.features?.live !== false && (flag ? flag === 'true'
    : Boolean(endpoint || settings.endpoint || profile.features?.live || live.enabled));
  return normalizeLiveConfiguration({ ...live, ...settings, ...overrides, enabled });
}
