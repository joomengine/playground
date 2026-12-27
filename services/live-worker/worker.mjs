export { LiveRoom } from './room.mjs';
export { TurnBudget } from './ice.mjs';

const loopback = url => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

/** Public forks share the default service. Private deployments can restrict it to exact origins. */
function allowedOrigin(origin, allowlist = '*') {
  if (!origin || origin === 'null') return false;
  let url;
  try { url = new URL(origin); } catch { return false; }
  if (url.origin !== origin || (url.protocol !== 'https:' && !(loopback(url) && url.protocol === 'http:'))) return false;
  return allowlist === '*' || allowlist.split(',').some(entry => entry.trim() === origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    if (url.pathname === '/health') return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    const room = /^\/v1\/rooms\/([a-f0-9]{32})$/.exec(url.pathname);
    if (!room || url.search) return new Response(null, { status: 404 });
    if (!['https:', 'wss:'].includes(url.protocol) && !loopback(url)) return new Response(null, { status: 403 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, { status: 426 });
    if (!allowedOrigin(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) return new Response(null, { status: 403 });
    // Cloudflare sets the connecting IP. Never use a caller-supplied forwarding chain.
    const key = request.headers.get('CF-Connecting-IP') || 'local';
    if (!(await env.UPGRADES.limit({ key })).success) return new Response(null, { status: 429 });
    return env.ROOMS.getByName(room[1]).fetch(request);
  },
};
