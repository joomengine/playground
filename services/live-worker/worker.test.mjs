import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker, { LiveRoom, TurnBudget } from './worker.mjs';
import { iceServers } from './ice.mjs';

const room = '1'.repeat(32), token = 'e'.repeat(64);
const create = { type: 'create', relay: false };
const envWithTurn = { TURN_KEY_ID: 'key-id', TURN_KEY_API_TOKEN: 'test-secret' };

test('only valid, rate-limited WebSocket requests reach a room', async () => {
  const env = {
    UPGRADES: { limit: ({ key }) => ({ success: key === '192.0.2.1' }) },
    ROOMS: { getByName: id => ({ fetch: () => new Response(id) }) },
  };
  const path = '/v1/rooms/' + room;
  const call = (origin, options = {}) => worker.fetch(new Request(
    (options.base || 'https://signal.example') + (options.path || path), { headers: {
      Origin: origin, Upgrade: options.upgrade || 'websocket', 'CF-Connecting-IP': options.ip || '192.0.2.1',
    } }), env);
  assert.deepEqual(await (await call('null', { path: '/health' })).json(), { ok: true });
  for (const invalid of ['null', 'file:///', 'http://fork.example', 'https://user@site.example', 'https://site.example/path']) {
    assert.equal((await call(invalid)).status, 403);
  }
  const valid = 'https://fork.example';
  assert.equal(await (await call(valid)).text(), room);
  assert.equal((await call(valid, { path: path + '?token=' + token })).status, 404);
  assert.equal((await call(valid, { path: path + '0' })).status, 404);
  assert.equal((await call(valid, { upgrade: 'none' })).status, 426);
  assert.equal((await call(valid, { ip: '192.0.2.2' })).status, 429);
  assert.equal((await call(valid, { base: 'http://signal.example' })).status, 403);
  assert.equal((await call('http://localhost:8080', { base: 'http://127.0.0.1' })).status, 200);
  env.ALLOWED_ORIGINS = 'https://site.example, https://fork.example';
  assert.equal((await call(valid)).status, 200);
  assert.equal((await call(valid + '.other.example')).status, 403);
});

class Socket {
  readyState = 1;
  messages = [];
  state = { phase: 'new', deadline: Date.now() + 15000 };
  send(raw) { this.messages.push(JSON.parse(raw)); }
  close() { this.readyState = 3; }
  serializeAttachment(state) { this.state = structuredClone(state); }
  deserializeAttachment() { return structuredClone(this.state); }
  get last() { return this.messages.at(-1); }
}

function fixture(t, env = {}) {
  const sockets = [];
  const kv = new Map();
  const ctx = {
    getWebSockets: () => sockets, setWebSocketAutoResponse() {},
    storage: {
      kv: { get: key => kv.get(key), put: (key, value) => kv.set(key, value) },
      setAlarm: when => { ctx.alarm = when; }, deleteAll: () => kv.clear(),
    },
  };
  globalThis.WebSocketRequestResponsePair = class {};
  t.after(() => { delete globalThis.WebSocketRequestResponsePair; });
  let instance = new LiveRoom(ctx, env);
  const send = (ws, data) => instance.webSocketMessage(ws, JSON.stringify(data));
  async function open(data) {
    const ws = new Socket();
    sockets.push(ws);
    if (data) await send(ws, data);
    return ws;
  }
  return { open, send, kv, ctx, wake: () => (instance = new LiveRoom(ctx, env)) };
}

test('first create wins, unauthorized sockets never receive credentials, and host departure locks the room', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('relay disabled'));
  const { open, send, wake, kv } = fixture(t, envWithTurn);
  const [host, other] = await Promise.all([open({ ...create, token }), open(create)]);
  const join = { type: 'join', token: host.last.token };
  assert.match(join.token, /^[a-f0-9]{64}$/);
  assert.notEqual(join.token, token);
  assert.deepEqual(host.last, { type: 'ready', id: 'host', iceServers: [], token: join.token });
  assert.equal(other.last.code, 'unavailable');
  assert.equal((await open({ ...join, token: 'c'.repeat(64) })).last.code, 'denied');
  assert.equal((await open({ ...join, token: token.toUpperCase() })).last.code, 'invalid');
  assert.equal((await open({ type: 'offer' })).last.code, 'invalid');
  assert.equal(JSON.stringify(host.state).includes(join.token), false);
  assert.deepEqual([...kv.keys()], ['expires']);
  wake();
  const viewer = await open(join);
  assert.equal('token' in viewer.last, false);
  assert.deepEqual(viewer.last.iceServers, []);
  assert.equal(fetch.mock.callCount(), 0);
  await send(host, { type: 'end' });
  assert.equal(viewer.last.code, 'ended');
  wake();
  assert.equal((await open(create)).last.code, 'unavailable');
  assert.equal((await open(join)).last.code, 'denied');
});

test('signaling is scoped to each presenter-viewer pair and strips spoofed fields', async t => {
  const { open, send } = fixture(t);
  const host = await open(create), join = { type: 'join', token: host.last.token };
  const first = await open(join), other = await open(join);
  const id = first.last.id, candidate = { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 };
  assert.notEqual(id, other.last.id);
  await send(host, { type: 'ice', id, candidate: { ...candidate, secrets: true } });
  assert.deepEqual(first.last, { type: 'ice', candidate });
  await send(first, { type: 'ice', id: other.last.id, candidate });
  assert.deepEqual(host.last, { type: 'ice', id, candidate });
  assert.equal(other.messages.length, 1);
  await send(other, { type: 'end' });
  assert.equal(other.last.code, 'invalid');
  assert.equal(host.readyState, 1);
  await send(host, { type: 'remove', id });
  assert.equal(first.last.code, 'removed');
  assert.deepEqual(host.last, { type: 'left', id });
  await send(host, { type: 'ice', id, candidate });
  assert.equal(host.readyState, 1);
});

test('concurrent joins reserve six seats, with message and cumulative admission limits', async t => {
  const { open, send, wake } = fixture(t);
  const host = await open(create), join = { type: 'join', token: host.last.token };
  const viewers = await Promise.all(Array.from({ length: 7 }, () => open(join)));
  assert.equal(viewers.filter(ws => ws.last.type === 'ready').length, 6);
  assert.equal(viewers.filter(ws => ws.last.code === 'full').length, 1);
  const [first, second, third] = viewers.filter(ws => ws.last.type === 'ready');
  await send(first, { type: 'answer', sdp: 'x'.repeat(65536) });
  assert.equal(first.last.code, 'invalid');
  await wake().webSocketMessage(second, new ArrayBuffer(1));
  assert.equal(second.last.code, 'invalid');
  for (let count = 0; count < 257; count++) await send(third, { type: 'ice', candidate: { candidate: 'candidate:1' } });
  assert.equal(third.last.code, 'rate-limited');
  for (let count = 6; count < 24; count++) {
    const viewer = await open(join);
    assert.equal(viewer.last.type, 'ready');
    wake().webSocketClose(viewer);
  }
  assert.equal((await open(join)).last.code, 'rate-limited');
});

test('alarms evict silent connections and release expired SQLite state after hibernation', async t => {
  const { open, wake, ctx, kv } = fixture(t);
  const host = await open(create), pending = await open();
  const oldToken = host.last.token;
  pending.state.deadline = Date.now() - 1;
  await wake().alarm();
  assert.equal(pending.last.code, 'expired');
  assert.equal(ctx.alarm, kv.get('expires'));
  kv.set('expires', Date.now() - 1);
  await wake().alarm();
  assert.equal(host.last.code, 'expired');
  assert.equal(kv.size, 0);
  const newHost = await open({ ...create, token: oldToken });
  assert.notEqual(newHost.last.token, oldToken);
  assert.equal((await open({ type: 'join', token: oldToken })).last.code, 'denied');
});

test('only admitted peers request short-lived TURN credentials, with daily cap and STUN fallback', async t => {
  const env = { ...envWithTurn, TURN_DAILY_LIMIT: '2' };
  const { ctx, open } = fixture(t, env);
  const counter = new TurnBudget(ctx, env);
  env.TURN_BUDGET = { getByName: () => counter };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ iceServers: [
    { urls: ['turn:turn.cloudflare.com:3478', 'turn:turn.cloudflare.com:53?transport=udp'],
      username: 'temporary', credential: 'short-lived', extra: 'discard' },
  ] }));
  const host = await open({ ...create, relay: true });
  const join = { type: 'join', token: host.last.token };
  assert.deepEqual(host.last.iceServers, [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'temporary', credential: 'short-lived' }]);
  assert.equal((await open({ ...join, token: 'f'.repeat(64) })).last.code, 'denied');
  assert.equal(fetch.mock.callCount(), 1);
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers');
  assert.equal(request.headers.Authorization, 'Bearer test-secret');
  assert.equal(request.redirect, 'manual');
  const { ttl } = JSON.parse(request.body);
  assert.ok(ttl > 7200 && ttl <= 7260);
  fetch.mock.mockImplementation(async () => { throw new Error('offline'); });
  for (const viewer of [await open(join), await open(join)]) assert.match(viewer.last.iceServers[0].urls[0], /^stun:/);
  assert.equal(fetch.mock.callCount(), 2);
});

test('coturn uses unique temporary credentials and never contacts Cloudflare TURN', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network call'));
  const env = { ...envWithTurn, TURN_SHARED_SECRET: 'test-only', TURN_URLS: 'turn:turn.example:3478, turns:turn.example:443?transport=tcp',
    TURN_BUDGET: { getByName: () => ({ fetch: () => new Response() }) } };
  const [first] = await iceServers(env, true, Date.now() + 60000);
  const [second] = await iceServers(env, true, Date.now() + 60000);
  assert.equal(first.credential, createHmac('sha1', env.TURN_SHARED_SECRET).update(first.username).digest('base64'));
  assert.notEqual(first.username, second.username);
  assert.equal(first.urls.length, 2);
  assert.equal(fetch.mock.callCount(), 0);
});

test('operator STUN works alone, alongside coturn and after exhausting relay credentials', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network call'));
  const env = { STUN_URLS: 'stun:discovery.example:3478, stun:[::1]:443' };
  const stun = { urls: ['stun:discovery.example:3478', 'stun:[::1]:443'] };
  const expires = Date.now() + 60000;
  assert.deepEqual(await iceServers(env, true, expires), [stun]);
  for (const invalid of ['stun:example.test:65536', 'turn:example.test', 'stun:user:pass@example.test', 'stun:bad/url']) {
    assert.deepEqual(await iceServers({ STUN_URLS: invalid }, true, expires), []);
  }
  let allowed = true;
  const combined = { ...env, TURN_SHARED_SECRET: 'test-only', TURN_URLS: 'turn:relay.example:3478',
    TURN_BUDGET: { getByName: () => ({ fetch: () => ({ ok: allowed }) }) } };
  assert.deepEqual(await iceServers(combined, false, expires), []);
  const [discovery, relay] = await iceServers(combined, true, expires);
  assert.deepEqual(discovery, stun);
  assert.deepEqual(relay.urls, ['turn:relay.example:3478']);
  assert.ok(relay.credential);
  allowed = false;
  assert.deepEqual(await iceServers(combined, true, expires), [stun]);
  assert.equal(fetch.mock.callCount(), 0);
});
