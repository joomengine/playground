const disabled = Object.freeze({ enabled: false, endpoint: null, iceServers: null });

function onlyKeys(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some(key => !allowed.includes(key))) {
    throw new TypeError('Unsupported or non-public Live setting.');
  }
}

function signalingOrigin(value) {
  // Reject credentials, paths, query parameters and ambiguous URL spellings before normalization.
  const valid = typeof value === 'string' && /^https?:\/\/[^\s\\/?#@%]+\/?$/i.test(value) && URL.canParse(value);
  if (valid) {
    const url = new URL(value);
    if (url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url.origin;
  }
  throw new TypeError('Live endpoint must be a public HTTPS origin or a local HTTP loopback origin.');
}

function validStunURL(value) {
  const match = typeof value === 'string' && /^stun:(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?$/i.exec(value);
  if (!match || (match[2] && Number(match[2]) === 0)) return false;
  return URL.canParse('https://' + value.slice(5));
}

function publicIceServers(input) {
  if (input === null) return null;
  if (!Array.isArray(input)) throw new TypeError('Live iceServers must be an array or null.');
  return input.map(server => {
    onlyKeys(server, ['urls']);
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    if (!urls.length || !urls.every(validStunURL)) {
      throw new TypeError('Live iceServers accepts only public stun: URLs without credentials.');
    }
    return { urls: server.urls };
  });
}

/** A fork may override individual fields. Keep missing fields distinct from explicit null or []. */
export function normalizeLiveSettings(input) {
  onlyKeys(input, ['endpoint', 'iceServers']);
  const result = {};
  if ('endpoint' in input) result.endpoint = signalingOrigin(input.endpoint);
  if ('iceServers' in input) result.iceServers = publicIceServers(input.iceServers);
  return result;
}

/** Complete public schema shared by the presenter, viewer and distribution checks. */
export function normalizeLiveConfiguration(input) {
  onlyKeys(input, ['enabled', 'endpoint', 'iceServers']);
  if (typeof input.enabled !== 'boolean') throw new TypeError('Live enabled must be a boolean.');
  const endpoint = !input.enabled && input.endpoint === null ? null : signalingOrigin(input.endpoint);
  return Object.freeze({ enabled: input.enabled, endpoint, iceServers: publicIceServers(input.iceServers) });
}

/** A missing or invalid local configuration must never send participants to a fallback service. */
export async function loadLiveConfiguration(baseURL, fetcher = globalThis.fetch) {
  try {
    const response = await fetcher(new URL('config/live.json', baseURL), {
      cache: 'no-store', credentials: 'omit', redirect: 'error',
    });
    return response.ok ? normalizeLiveConfiguration(await response.json()) : disabled;
  } catch {
    return disabled;
  }
}
