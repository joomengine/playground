import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createLiveWorker } from './local.mjs';

const endpoint = 'https://signal.example/v1/rooms/' + 'a'.repeat(32);
const origin = 'https://playground.example';

async function connect(worker) {
  const response = await worker.dispatchFetch(endpoint, { headers: { Upgrade: 'websocket', Origin: origin } });
  assert.equal(response.status, 101);
  const ws = response.webSocket;
  ws.accept();
  return ws;
}

const send = (ws, data) => ws.send(JSON.stringify(data));
const receive = async ws => JSON.parse((await once(ws, 'message'))[0].data);

test('workerd requests Cloudflare TURN, honors operator STUN and never follows a credential redirect', { timeout: 30000 }, async t => {
  const calls = [];
  const relay = { urls: ['turns:turn.cloudflare.com:443?transport=tcp'], username: 'temporary', credential: 'short-lived' };
  const worker = createLiveWorker({
    bindings: { TURN_KEY_ID: 'key-id', TURN_KEY_API_TOKEN: 'worker-secret', STUN_URLS: 'stun:operator.example:3478' },
    async outbound(request, response) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      calls.push({ host: request.headers.host, path: request.url, method: request.method,
        authorization: request.headers.authorization, body: Buffer.concat(chunks).toString() });
      if (calls.length === 2) {
        response.writeHead(307, { Location: 'https://redirect.example/should-never-run' });
        return response.end();
      }
      response.writeHead(201, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, relay] }));
    },
  });
  t.after(() => worker.dispose());
  const host = await connect(worker);
  send(host, { type: 'create', relay: true });
  const ready = await receive(host);
  const direct = { urls: ['stun:operator.example:3478'] };
  assert.deepEqual(ready.iceServers, [direct, relay]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].host, 'rtc.live.cloudflare.com');
  assert.equal(calls[0].path, '/v1/turn/keys/key-id/credentials/generate-ice-servers');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].authorization, 'Bearer worker-secret');
  const { ttl } = JSON.parse(calls[0].body);
  assert.ok(ttl > 7200 && ttl <= 7260);
  const viewer = await connect(worker);
  send(viewer, { type: 'join', token: ready.token });
  assert.deepEqual((await receive(viewer)).iceServers, [direct]);
  assert.equal(calls.length, 2);
  host.close();
  viewer.close();
});

test('real workerd handles invites, scoped signaling, automatic ping and room teardown', { timeout: 30000 }, async t => {
  const worker = createLiveWorker({ bindings: {
    ALLOWED_ORIGINS: origin, TURN_URLS: 'turn:relay.example:3478', TURN_SHARED_SECRET: 'local-test-only', TURN_DAILY_LIMIT: '2',
  } });
  t.after(() => worker.dispose());
  assert.equal((await worker.dispatchFetch(endpoint, { headers: { Upgrade: 'websocket', Origin: 'https://other.example' } })).status, 403);
  const host = await connect(worker);
  send(host, { type: 'create', relay: true });
  const ready = await receive(host);
  const { token } = ready;
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(ready.id, 'host');
  assert.ok(ready.iceServers[0].credential);
  host.send('ping');
  assert.equal((await once(host, 'message'))[0].data, 'pong');
  const invalid = await connect(worker);
  send(invalid, { type: 'join', token: 'f'.repeat(64) });
  assert.equal((await receive(invalid)).code, 'denied');

  const first = await connect(worker);
  const joined = receive(host);
  send(first, { type: 'join', token });
  const viewer = await receive(first);
  assert.equal('token' in viewer, false);
  const { id, iceServers } = viewer;
  assert.ok(iceServers[0].credential);
  assert.notEqual(iceServers[0].credential, ready.iceServers[0].credential);
  assert.deepEqual(await joined, { type: 'joined', id });
  send(host, { type: 'offer', id, sdp: 'offer' });
  assert.deepEqual(await receive(first), { type: 'offer', sdp: 'offer' });
  send(first, { type: 'answer', id: 'fake', sdp: 'answer' });
  assert.deepEqual(await receive(host), { type: 'answer', id, sdp: 'answer' });
  const left = receive(host);
  first.close();
  assert.deepEqual(await left, { type: 'left', id });

  const second = await connect(worker);
  const joinedAgain = receive(host);
  send(second, { type: 'join', token });
  const next = await receive(second);
  assert.deepEqual(next.iceServers, [], 'the global TURN limit does not prevent direct connections');
  assert.deepEqual(await joinedAgain, { type: 'joined', id: next.id });
  host.close();
  assert.equal((await receive(second)).code, 'ended');
  const replay = await connect(worker);
  send(replay, { type: 'create', relay: false, token });
  assert.equal((await receive(replay)).code, 'unavailable');
});
