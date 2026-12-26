const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'] }];
const DAY = 86_400_000;

function stunServers(value) {
  const urls = value.split(',').map(url => url.trim());
  for (const url of urls) {
    const match = /^stun:(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?$/i.exec(url);
    if (!match || Number(match[2]) === 0 || !URL.canParse('https://' + url.slice(5))) return [];
  }
  return [{ urls }];
}

/** One private counter for this deployment. An edge rate limiter alone is per location. */
export class TurnBudget {
  constructor(ctx, env) {
    this.storage = ctx.storage.kv;
    this.limit = Number(env.TURN_DAILY_LIMIT ?? 200);
  }

  fetch() {
    const day = Math.floor(Date.now() / DAY);
    const last = this.storage.get('quota');
    const used = last?.day === day ? last.used : 0;
    if (!Number.isSafeInteger(this.limit) || used >= this.limit) return new Response(null, { status: 429 });
    this.storage.put('quota', { day, used: used + 1 });
    return new Response(null, { status: 204 });
  }
}

async function cloudflare(env, ttl) {
  const url = 'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(env.TURN_KEY_ID)
    + '/credentials/generate-ice-servers';
  const response = await fetch(url, {
    // Manual mode never forwards the bearer token and works on the pinned Workers compatibility date.
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
    headers: { Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl }),
  });
  if (!response.ok) return [];
  const data = await response.json();
  const servers = [];
  // Return only RTCIceServer fields. Avoid blocked ports in historical responses.
  for (const entry of data.iceServers) {
    const urls = entry.urls.filter(url => /^(?:stun|turn|turns):/.test(url) && !/:53(?:\?|$)/.test(url)
      && !(env.STUN_URLS && url.startsWith('stun:')));
    if (!urls.length) continue;
    if (urls.every(url => url.startsWith('stun:'))) servers.push({ urls });
    else if (entry.username && entry.credential) servers.push({ urls, username: entry.username, credential: entry.credential });
  }
  return servers;
}

/** coturn's TURN REST API requires a timestamped username and Base64 HMAC-SHA1. */
async function coturn(env, ttl) {
  const urls = env.TURN_URLS.split(',').map(url => url.trim());
  if (!urls.length || urls.some(url => !/^turns?:(?:[\w.-]+|\[[\da-f:]+\])(?::\d+)?(?:\?transport=(?:udp|tcp))?$/i.test(url))) return [];
  const username = Math.floor(Date.now() / 1000) + ttl + ':' + crypto.randomUUID();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.TURN_SHARED_SECRET),
    { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(username));
  return [{ urls, username, credential: btoa(String.fromCharCode(...new Uint8Array(signature))) }];
}

export async function iceServers(env, relay, expires) {
  if (!relay) return [];
  const custom = Boolean(env.TURN_URLS || env.TURN_SHARED_SECRET);
  const direct = env.STUN_URLS ? stunServers(env.STUN_URLS) : custom ? [] : STUN;
  if (custom && !(env.TURN_URLS && env.TURN_SHARED_SECRET)) return direct;
  if (!custom && !(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN)) return direct;
  // Keep direct connections available if the provider or the quota service fails.
  try {
    const budget = await env.TURN_BUDGET.getByName('daily').fetch('https://budget.internal/');
    if (!budget.ok) return direct;
    const ttl = Math.ceil((expires - Date.now()) / 1000) + 60;
    if (ttl <= 60) return direct;
    const servers = await (custom ? coturn(env, ttl) : cloudflare(env, ttl));
    if (!servers.length) return direct;
    return env.STUN_URLS ? [...direct, ...servers] : servers;
  } catch {
    return direct;
  }
}
