import { iceServers } from './ice.mjs';

const ROOM_MS = 2 * 60 * 60 * 1000;
const HELLO_MS = 15_000;
const VIEWERS = 6;
const MAX_JOINS = 24;
const encoder = new TextEncoder();

function send(ws, data) {
  if (ws?.readyState !== 1) return false;
  try { ws.send(JSON.stringify(data)); return true; } catch { return false; }
}

function close(ws, error) {
  ws.serializeAttachment({ phase: 'closed' });
  if (error) send(ws, { type: 'error', code: error });
  if (ws.readyState === 1) ws.close(error ? 4000 : 1000, error || 'ended');
}

function parse(raw) {
  if (typeof raw !== 'string' || raw.length > 65536 || encoder.encode(raw).length > 65536) return null;
  try {
    const data = JSON.parse(raw);
    if (data && typeof data.type === 'string') return data;
  } catch { /* invalid JSON */ }
  return null;
}

function signal(message, host) {
  const { type, sdp, candidate } = message;
  if (type === (host ? 'offer' : 'answer') && typeof sdp === 'string' && sdp.length > 0) return { type, sdp };
  if (type !== 'ice' || typeof candidate?.candidate !== 'string') return null;
  const { sdpMid, sdpMLineIndex, usernameFragment } = candidate;
  if ((sdpMid != null && typeof sdpMid !== 'string') || (usernameFragment != null && typeof usernameFragment !== 'string')
      || (sdpMLineIndex != null && (!Number.isInteger(sdpMLineIndex) || sdpMLineIndex < 0 || sdpMLineIndex > 65535))) return null;
  const clean = { candidate: candidate.candidate, sdpMid, sdpMLineIndex, usernameFragment };
  return JSON.stringify(clean).length <= 4096 ? { type, candidate: clean } : null;
}

/** Socket attachments survive hibernation. Only the room claim deadline goes into SQLite. */
export class LiveRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch() {
    if (this.ctx.getWebSockets().length >= VIEWERS + 5) return new Response(null, { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    const deadline = Date.now() + HELLO_MS;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ phase: 'new', deadline });
    const alarm = await this.ctx.storage.getAlarm();
    if (!alarm || alarm > deadline) await this.ctx.storage.setAlarm(deadline);
    return new Response(null, { status: 101, webSocket: client });
  }

  peers() {
    return this.ctx.getWebSockets().filter(ws => ws.readyState === 1 && ws.deserializeAttachment()?.phase !== 'closed');
  }

  find(id) {
    return this.peers().find(ws => {
      const peer = ws.deserializeAttachment();
      return peer.phase === 'ready' && peer.id === id;
    });
  }

  finish(code) {
    for (const ws of this.peers()) close(ws, code);
  }

  leave(ws, error) {
    const peer = ws.deserializeAttachment();
    if (!peer || peer.phase === 'closed') return;
    close(ws, error);
    if (peer.id === 'host') this.finish('ended');
    else if (peer.phase === 'ready') send(this.find('host'), { type: 'left', id: peer.id });
  }

  webSocketClose(ws) { this.leave(ws); }
  webSocketError(ws) { this.leave(ws, 'unavailable'); }

  async alarm() {
    const now = Date.now();
    const expires = this.ctx.storage.kv.get('expires');
    if (expires && expires <= now) this.finish('expired');
    let next = expires > now ? expires : null;
    for (const ws of this.peers()) {
      const peer = ws.deserializeAttachment();
      if (peer.phase === 'ready') continue;
      if (peer.deadline <= now) this.leave(ws, 'expired');
      else if (!next || peer.deadline < next) next = peer.deadline;
    }
    if (next) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAll();
  }

  async hello(ws, peer, message) {
    const host = message.type === 'create';
    if (host && typeof message.relay !== 'boolean') return this.leave(ws, 'invalid');
    if (!host && (message.type !== 'join' || typeof message.token !== 'string'
        || !/^[a-f0-9]{64}$/.test(message.token))) return this.leave(ws, 'invalid');
    peer.phase = 'checking';
    if (host) {
      // Claim before async work. Keep this lock after disconnect to prevent host replacement.
      if (this.ctx.storage.kv.get('expires')) return this.leave(ws, 'unavailable');
      peer.expires = Date.now() + ROOM_MS;
      this.ctx.storage.kv.put('expires', peer.expires);
      peer.id = 'host';
      peer.relay = message.relay;
      peer.joins = 0;
    }
    ws.serializeAttachment(peer);
    // Only the service chooses the invitation. Reclaiming an expired room ID cannot revive an old link.
    const token = host ? Array.from(crypto.getRandomValues(new Uint8Array(32)),
      byte => byte.toString(16).padStart(2, '0')).join('') : message.token;
    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(token));
    if (ws.readyState !== 1) return;
    const digest = btoa(String.fromCharCode(...new Uint8Array(hash)));
    if (host) peer.digest = digest;
    else {
      const owner = this.find('host');
      const state = owner?.deserializeAttachment();
      if (!state || state.digest !== digest) return this.leave(ws, 'denied');
      if (state.expires <= Date.now()) return this.finish('expired');
      // Reserve the slot before minting a credential. Include in-flight admissions.
      const viewers = this.peers().filter(socket => {
        const { id } = socket.deserializeAttachment();
        return id && id !== 'host';
      });
      if (viewers.length >= VIEWERS) return this.leave(ws, 'full');
      if (state.joins >= MAX_JOINS) return this.leave(ws, 'rate-limited');
      state.joins++;
      owner.serializeAttachment(state);
      peer.id = crypto.randomUUID();
      peer.relay = state.relay;
      peer.expires = state.expires;
    }
    ws.serializeAttachment(peer);
    const servers = await iceServers(this.env, peer.relay, peer.expires);
    if (ws.readyState !== 1) return;
    if (Date.now() >= peer.deadline || Date.now() >= peer.expires) return this.leave(ws, 'expired');
    if (!host && !this.find('host')) return this.leave(ws, 'ended');
    peer.phase = 'ready';
    peer.messages = 0;
    peer.bytes = 0;
    ws.serializeAttachment(peer);
    if (!send(ws, { type: 'ready', iceServers: servers, id: peer.id, ...(host ? { token } : {}) })) return this.leave(ws, 'unavailable');
    if (!host && !send(this.find('host'), { type: 'joined', id: peer.id })) this.leave(ws, 'ended');
  }

  async webSocketMessage(ws, raw) {
    const peer = ws.deserializeAttachment();
    if (!peer || peer.phase === 'closed') return;
    if (Date.now() >= (peer.phase === 'ready' ? peer.expires : peer.deadline)) return this.leave(ws, 'expired');
    const message = parse(raw);
    if (!message) return this.leave(ws, 'invalid');
    if (peer.phase === 'new') return this.hello(ws, peer, message);
    if (peer.phase !== 'ready') return this.leave(ws, 'invalid');
    const host = peer.id === 'host';
    if (host && message.type === 'end') return this.leave(ws);
    // Bound the signaling channel even when a valid invite is misused.
    const weight = host ? MAX_JOINS : 1;
    peer.messages++;
    peer.bytes += encoder.encode(raw).length;
    if (peer.messages > 256 * weight || peer.bytes > 256 * 1024 * weight) return this.leave(ws, 'rate-limited');
    ws.serializeAttachment(peer);
    if (host && (typeof message.id !== 'string' || message.id === 'host')) return this.leave(ws, 'invalid');
    const target = this.find(host ? message.id : 'host');
    if (host && message.type === 'remove') {
      if (target) this.leave(target, 'removed');
      return;
    }
    const outgoing = signal(message, host);
    if (!outgoing) return this.leave(ws, 'invalid');
    if (!host) outgoing.id = peer.id;
    // Late ICE for a departed viewer need not end the entire presentation.
    if (!send(target, outgoing) && !host) this.leave(ws, 'ended');
  }
}
