import test from 'node:test';
import assert from 'node:assert/strict';
import { startPresentation, watchPresentation } from '../src/live/session.mjs';

const flush = () => new Promise(resolve => setImmediate(resolve));
const config = { endpoint: 'https://signal.example', iceServers: null };
const invite = { room: 'a'.repeat(32), token: 'b'.repeat(64) };
const iceServers = [{ urls: 'stun:example.test' }];
const candidate = { candidate: 'candidate:1', sdpMid: '0' };

class Track {
  constructor(kind) { this.kind = kind; this.readyState = 'live'; }
  stop() { this.readyState = 'ended'; }
  end() { this.stop(); this.onended?.(); }
}
class Stream {
  constructor(...tracks) { this.tracks = tracks; }
  addTrack(track) { this.tracks.push(track); }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks.filter(track => track.kind === 'video'); }
  getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
}

// Exercise the browser boundary, including events fired between asynchronous SDP operations.
function browser(t) {
  const peers = [], sockets = [], states = [], displays = [], microphones = [];
  const screen = new Track('video'), page = new EventTarget();
  const devices = {
    async getDisplayMedia(options) { displays.push(options); return new Stream(screen); },
    async getUserMedia(options) { microphones.push(options); return new Stream(new Track('audio')); },
  };
  class Socket {
    static OPEN = 1;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    send(text) { this.sent.push(text === 'ping' ? text : JSON.parse(text)); }
    message(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
    open() { this.readyState = 1; this.onopen(); }
    ready(id = 'host') {
      this.open();
      this.message({ type: 'ready', id, iceServers, ...(id === 'host' ? { token: invite.token } : {}) });
    }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  class Peer {
    slots = [];
    candidates = [];
    constructor(options) { this.options = options; peers.push(this); }
    addTransceiver(source, { direction }) {
      const sender = { track: typeof source === 'string' ? null : source, async replaceTrack(track) { this.track = track; } };
      const slot = { direction, sender };
      this.slots.push(slot);
      return slot;
    }
    getTransceivers() { return this.slots; }
    createDataChannel(label, options) {
      this.indicator = { label, options, readyState: 'connecting', sent: [],
        send(data) { this.sent.push(data); },
        open() { this.readyState = 'open'; this.onopen?.(); } };
      return this.indicator;
    }
    async setLocalDescription() {
      this.localDescription = { type: this.remoteDescription ? 'answer' : 'offer', sdp: 'local' };
    }
    async setRemoteDescription(desc) {
      await flush();
      this.remoteDescription = desc;
      if (desc.type === 'offer') {
        for (const kind of ['video', 'audio', 'video']) {
          const slot = this.addTransceiver(kind, { direction: 'sendrecv' });
          slot.receiver = { track: new Track(kind) };
        }
        // Firefox and Chromium can report tracks in a different order.
        for (const transceiver of this.slots.slice().reverse()) {
          this.ontrack?.({ track: transceiver.receiver.track, transceiver, streams: [] });
        }
      }
    }
    async addIceCandidate(item) {
      assert.ok(this.remoteDescription);
      this.candidates.push(item);
    }
    state(value) { this.connectionState = value; this.onconnectionstatechange?.(); }
    close() { this.state('closed'); }
  }
  for (const [key, value] of Object.entries({
    navigator: { mediaDevices: devices }, WebSocket: Socket, RTCPeerConnection: Peer, MediaStream: Stream,
    addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; });
  }
  t.after(() => page.dispatchEvent(new Event('pagehide')));
  return {
    peers, sockets, screen, displays, microphones, devices, page, state: () => states.at(-1),
    options: { config, onState: state => states.push(state) },
  };
}

test('one send-only connection per viewer, with late microphone opt-in, device release and dynamic joins', async t => {
  const { options, sockets, peers, state, displays, microphones, screen } = browser(t);
  const opening = startPresentation(options);
  assert.equal(displays.length, 1, 'capture is invoked synchronously during user activation');
  assert.equal(displays[0].audio, false);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  assert.match(host.room, /^[a-f0-9]{32}$/);
  assert.equal(host.token, invite.token);
  assert.equal(ws.url, 'wss://signal.example/v1/rooms/' + host.room);
  assert.deepEqual(ws.sent, [{ type: 'create', relay: true }]);
  assert.equal(state().phase, 'waiting');
  ws.message({ type: 'joined', id: 'a' });
  ws.message({ type: 'joined', id: 'b' });
  assert.equal(state().participants, 2);
  assert.equal(state().viewers, 0);
  await flush();
  assert.deepEqual(ws.sent.slice(1), ['a', 'b'].map(id => ({ type: 'offer', id, sdp: 'local' })));
  for (const peer of peers) {
    assert.deepEqual(peer.options.iceServers, iceServers);
    assert.deepEqual(peer.slots.map(slot => slot.direction), ['sendonly', 'sendonly', 'sendonly']);
    assert.equal(peer.slots[0].sender.track, screen);
    assert.equal(peer.slots[1].sender.track, null);
    assert.equal(peer.slots[2].sender.track, null);
    peer.state('connected');
  }
  assert.equal(state().phase, 'live');
  assert.equal(state().viewers, 2);
  assert.deepEqual(microphones, []);
  peers[0].onicecandidate({ candidate: { ...candidate, toJSON: () => candidate } });
  assert.deepEqual(ws.sent.at(-1), { type: 'ice', id: 'a', candidate });
  ws.message({ type: 'answer', id: 'a', sdp: 'remote' });
  ws.message({ type: 'ice', id: 'a', candidate });
  await flush(); await flush();
  assert.deepEqual(peers[0].candidates, [candidate]);
  assert.deepEqual(peers[1].candidates, []);
  await host.setMicrophone(true);
  assert.deepEqual(microphones, [{ audio: true, video: false }]);
  const mic = peers[0].slots[1].sender.track;
  assert.equal(state().microphone, true);
  ws.message({ type: 'joined', id: 'c' });
  assert.ok(peers.every(peer => peer.slots[1].sender.track === mic));
  await host.setMicrophone(false);
  assert.equal(mic.readyState, 'ended');
  assert.ok(peers.every(peer => peer.slots[1].sender.track === null));
  assert.equal(ws.sent.filter(message => message.type === 'offer').length, 3);
  ws.message({ type: 'left', id: 'b' });
  assert.equal(peers[1].connectionState, 'closed');
  assert.equal(state().viewers, 1);
  await host.setMicrophone(true);
  const next = peers[0].slots[1].sender.track;
  screen.end();
  host.stop();
  assert.equal(next.readyState, 'ended');
  assert.equal(state().phase, 'ended');
  assert.equal(state().stream, null);
  assert.ok(peers.every(peer => peer.connectionState === 'closed'));
  assert.deepEqual(ws.sent.at(-1), { type: 'end' });
  assert.equal(ws.readyState, 3);
});

test('viewer answers receive-only, buffers early candidates and never requests local media', async t => {
  const { options, sockets, peers, displays, microphones, state } = browser(t);
  const opening = watchPresentation({ ...options, ...invite });
  const [ws] = sockets;
  ws.ready('a');
  const view = await opening;
  assert.equal(view.setMicrophone, undefined);
  assert.equal(view.setCamera, undefined);
  assert.deepEqual(ws.sent, [{ type: 'join', token: invite.token }]);
  assert.equal(state().phase, 'connecting');
  ws.message({ type: 'ice', candidate });
  ws.message({ type: 'offer', sdp: 'remote' });
  await flush(); await flush();
  const [peer] = peers;
  assert.deepEqual(peer.candidates, [candidate]);
  assert.deepEqual(ws.sent[1], { type: 'answer', sdp: 'local' });
  assert.deepEqual(peer.slots.map(slot => slot.direction), ['recvonly', 'recvonly', 'recvonly']);
  peer.state('connected');
  const stream = state().stream;
  assert.equal(state().phase, 'live');
  assert.equal(stream.getTracks().length, 2);
  assert.deepEqual(stream.getVideoTracks(), [peer.slots[0].receiver.track]);
  const camera = peer.slots[2].receiver.track;
  assert.equal(state().cameraStream, null);
  peer.indicator.onmessage({ data: 'on' });
  assert.deepEqual(state().cameraStream.getTracks(), [camera]);
  peer.indicator.onmessage({ data: 'off' });
  assert.equal(state().cameraStream, null);
  assert.equal(camera.readyState, 'live');
  peer.indicator.onmessage({ data: 'other' });
  assert.equal(state().cameraStream, null);
  peer.indicator.onmessage({ data: 'on' });
  camera.end();
  assert.equal(state().cameraStream, null);
  assert.equal(state().phase, 'live');
  assert.deepEqual([...displays, ...microphones], []);
  ws.message({ type: 'error', code: 'ended' });
  assert.equal(state().phase, 'ended');
  assert.ok(stream.getTracks().every(track => track.readyState === 'ended'));
  assert.equal(peer.connectionState, 'closed');
  assert.equal(ws.sent.length, 2);
});

test('rejected ICE candidates do not discard other routes before or after connection', async t => {
  const { options, sockets, peers, state } = browser(t);
  const opening = watchPresentation({ ...options, ...invite });
  const [ws] = sockets;
  ws.ready('a');
  const view = await opening;
  const [peer] = peers;
  const rejected = { ...candidate, candidate: 'unusable' };
  const backup = { ...candidate, candidate: 'candidate:2' };
  const add = peer.addIceCandidate.bind(peer);
  let rejections = 0;
  peer.addIceCandidate = async item => {
    if (item.candidate === rejected.candidate) { rejections++; throw new Error('Route unavailable'); }
    await add(item);
  };
  ws.message({ type: 'ice', candidate: rejected });
  ws.message({ type: 'ice', candidate });
  ws.message({ type: 'offer', sdp: 'remote' });
  await flush(); await flush();
  assert.deepEqual(peer.candidates, [candidate]);
  peer.state('connected');
  ws.message({ type: 'ice', candidate: rejected });
  ws.message({ type: 'ice', candidate: backup });
  await flush();
  assert.equal(rejections, 2);
  assert.deepEqual(peer.candidates, [candidate, backup]);
  assert.equal(state().phase, 'live');
  assert.equal(peer.connectionState, 'connected');
  view.stop();
});

test('a browser returning a full monitor releases the display before contacting the Worker', async t => {
  const { options, screen, sockets } = browser(t);
  screen.getSettings = () => ({ displaySurface: 'monitor' });
  await assert.rejects(startPresentation(options), { code: 'capture' });
  assert.equal(screen.readyState, 'ended');
  assert.deepEqual(sockets, []);
});

test('a presenter cannot start without a valid Worker-issued invitation', async t => {
  const { options, screen, sockets } = browser(t);
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.open();
  ws.message({ type: 'ready', id: 'host', iceServers });
  await assert.rejects(opening, { code: 'invalid' });
  assert.equal(screen.readyState, 'ended');
  assert.equal(ws.readyState, 3);
});

test('SDP rejection still closes the failed connection', async t => {
  const { options, sockets, peers, state } = browser(t);
  const opening = watchPresentation({ ...options, ...invite });
  const [ws] = sockets;
  ws.ready('a');
  await opening;
  peers[0].setRemoteDescription = async () => { throw new Error('Invalid offer'); };
  ws.message({ type: 'offer', sdp: 'invalid' });
  await flush();
  assert.equal(state().error, 'media');
  assert.equal(peers[0].connectionState, 'closed');
  assert.equal(ws.readyState, 3);
});

test('denied capture, aborted picker and invalid invite never create a socket', async t => {
  const { options, sockets, screen, devices } = browser(t);
  devices.getDisplayMedia = async () => { throw new Error('denied'); };
  await assert.rejects(startPresentation(options), { code: 'capture' });
  const picker = Promise.withResolvers(), controller = new AbortController();
  devices.getDisplayMedia = () => picker.promise;
  const opening = startPresentation({ ...options, signal: controller.signal });
  controller.abort();
  await assert.rejects(opening, { code: 'ended' });
  picker.resolve(new Stream(screen));
  await flush();
  assert.equal(screen.readyState, 'ended');
  await assert.rejects(watchPresentation({ ...options, room: invite.room, token: 'bad' }), { code: 'invalid' });
  assert.deepEqual(sockets, []);
});

test('custom ICE wins, isolated failure removes one viewer and mic denial leaves display available', async t => {
  const { options, sockets, peers, devices, state, page, screen } = browser(t);
  const opening = startPresentation({ ...options, config: { ...config, iceServers: [] } });
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  assert.equal(ws.sent[0].relay, false);
  ws.message({ type: 'joined', id: 'a' });
  ws.message({ type: 'joined', id: 'b' });
  assert.deepEqual(peers[0].options.iceServers, []);
  peers[0].state('connected');
  peers[1].state('failed');
  assert.deepEqual(ws.sent.at(-1), { type: 'remove', id: 'b' });
  devices.getUserMedia = async () => { throw new Error('permission denied'); };
  await assert.rejects(host.setMicrophone(true), { code: 'microphone' });
  assert.equal(state().microphone, false);
  assert.equal(state().phase, 'live');
  const picker = Promise.withResolvers(), mic = new Track('audio');
  devices.getUserMedia = () => picker.promise;
  const pending = host.setMicrophone(true);
  page.dispatchEvent(new Event('pagehide'));
  picker.resolve(new Stream(mic));
  await pending;
  assert.equal(mic.readyState, 'ended');
  assert.equal(screen.readyState, 'ended');
  assert.equal(peers[0].connectionState, 'closed');
});

test('signaling errors preserve Worker codes and timeouts release capture', async t => {
  const { options, sockets, screen, state } = browser(t);
  const joining = watchPresentation({ ...options, ...invite });
  sockets[0].open();
  sockets[0].message({ type: 'error', code: 'denied' });
  await assert.rejects(joining, { code: 'denied' });
  assert.equal(state().error, 'denied');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const opening = startPresentation(options);
  await flush();
  t.mock.timers.tick(20_000);
  await assert.rejects(opening, { code: 'timeout' });
  assert.equal(screen.readyState, 'ended');
  assert.equal(sockets[1].readyState, 3);
});

test('an idle room keeps its socket open with Worker pings until stopped', async t => {
  const { options, sockets, state } = browser(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  t.mock.timers.tick(30_000);
  assert.equal(ws.sent.at(-1), 'ping');
  ws.onmessage({ data: 'pong' });
  assert.equal(state().phase, 'waiting');
  host.stop();
  t.mock.timers.tick(60_000);
  assert.deepEqual(ws.sent.slice(1), ['ping', { type: 'end' }]);
});

test('camera is independent of narration, follows late joins and releases on unplug or stop', async t => {
  const { options, devices, sockets, peers, screen, state } = browser(t);
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  ws.message({ type: 'joined', id: 'a' });
  const [first] = peers;
  first.state('connected');
  first.indicator.open();
  assert.deepEqual(first.indicator.sent, ['off']);
  assert.equal(first.indicator.onmessage, undefined);
  await host.setMicrophone(true);
  const mic = first.slots[1].sender.track;
  let camera;
  devices.getUserMedia = async constraints => {
    assert.equal(constraints.audio, false);
    assert.equal(constraints.video.frameRate.max, 15);
    camera = new Track('video');
    return new Stream(camera);
  };
  await host.setCamera(true);
  assert.equal(state().camera, true);
  assert.deepEqual(first.indicator.sent, ['off', 'on']);
  ws.message({ type: 'joined', id: 'b' });
  peers[1].indicator.open();
  assert.deepEqual(peers[1].indicator.sent, ['on']);
  for (const peer of peers) assert.equal(peer.slots[2].sender.track, camera);
  camera.end();
  await flush();
  assert.equal(state().camera, false);
  assert.equal(state().microphone, true);
  for (const peer of peers) {
    assert.equal(peer.indicator.sent.at(-1), 'off');
    assert.equal(peer.slots[0].sender.track, screen);
    assert.equal(peer.slots[1].sender.track, mic);
    assert.equal(peer.slots[2].sender.track, null);
  }
  assert.equal(ws.sent.filter(message => message.type === 'offer').length, 2);
  await host.setCamera(true);
  await host.setMicrophone(false);
  assert.equal(camera.readyState, 'live');
  assert.equal(mic.readyState, 'ended');
  host.stop();
  assert.equal(camera.readyState, 'ended');
  assert.equal(screen.readyState, 'ended');
  assert.equal(state().camera, false);
});

test('camera failures and cancelled requests cannot stop the screen or leak a device', async t => {
  const { options, devices, sockets, peers, screen, state } = browser(t);
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  ws.message({ type: 'joined', id: 'a' });
  peers[0].state('connected');
  devices.getUserMedia = async () => { throw new Error('denied'); };
  await assert.rejects(host.setCamera(true), { code: 'camera' });
  const camera = new Track('video');
  devices.getUserMedia = async () => new Stream(camera);
  peers[0].slots[2].sender.replaceTrack = async () => { throw new Error('replacement failed'); };
  await assert.rejects(host.setCamera(true), { code: 'camera' });
  assert.equal(camera.readyState, 'ended');
  assert.equal(state().camera, false);
  assert.equal(state().phase, 'live');
  assert.equal(screen.readyState, 'live');
  for (const cancel of [() => host.setCamera(false), () => host.stop()]) {
    const picker = Promise.withResolvers(), late = new Track('video');
    devices.getUserMedia = () => picker.promise;
    const pending = host.setCamera(true);
    await cancel();
    picker.resolve(new Stream(late));
    await pending;
    assert.equal(late.readyState, 'ended');
    assert.equal(state().camera, false);
  }
});
