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
  removeTrack(track) { this.tracks = this.tracks.filter(item => item !== track); }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks.filter(track => track.kind === 'video'); }
  getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
}

// Exercise the browser boundary, including events fired between asynchronous SDP operations.
function browser(t, userAgent = '') {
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
    offeredKinds = ['video', 'audio'];
    candidates = [];
    constructor(options) { this.options = options; peers.push(this); }
    addTransceiver(source, { direction }) {
      const sender = { track: typeof source === 'string' ? null : source, async replaceTrack(track) { this.track = track; } };
      const slot = { direction, sender };
      this.slots.push(slot);
      return slot;
    }
    getTransceivers() { return this.slots; }
    async setLocalDescription() {
      this.localDescription = { type: this.remoteDescription ? 'answer' : 'offer', sdp: 'local' };
    }
    async setRemoteDescription(desc) {
      await flush();
      this.remoteDescription = desc;
      if (desc.type === 'offer') {
        for (const kind of this.offeredKinds) {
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
    navigator: { userAgent, mediaDevices: devices }, WebSocket: Socket, RTCPeerConnection: Peer, MediaStream: Stream,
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
    assert.deepEqual(peer.slots.map(slot => slot.direction), ['sendonly', 'sendonly']);
    assert.equal(peer.slots[0].sender.track, screen);
    assert.equal(peer.slots[1].sender.track, null);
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
  assert.equal(view.setCameraLayout, undefined);
  assert.deepEqual(ws.sent, [{ type: 'join', token: invite.token }]);
  assert.equal(state().phase, 'connecting');
  ws.message({ type: 'ice', candidate });
  ws.message({ type: 'offer', sdp: 'remote' });
  await flush(); await flush();
  const [peer] = peers;
  assert.deepEqual(peer.candidates, [candidate]);
  assert.deepEqual(ws.sent[1], { type: 'answer', sdp: 'local' });
  assert.deepEqual(peer.slots.map(slot => slot.direction), ['recvonly', 'recvonly']);
  peer.state('connected');
  const stream = state().stream;
  assert.equal(state().phase, 'live');
  assert.equal(stream.getTracks().length, 2);
  assert.deepEqual(stream.getVideoTracks(), [peer.slots[0].receiver.track]);
  assert.deepEqual(stream.getAudioTracks(), [peer.slots[1].receiver.track]);
  assert.equal(state().cameraStream, undefined);
  assert.deepEqual([...displays, ...microphones], []);
  ws.message({ type: 'error', code: 'ended' });
  assert.equal(state().phase, 'ended');
  assert.ok(stream.getTracks().every(track => track.readyState === 'ended'));
  assert.equal(peer.connectionState, 'closed');
  assert.equal(ws.sent.length, 2);
});

test('unexpected webcam tracks and remote channels never reach the viewer', async t => {
  const { options, sockets, peers, state } = browser(t);
  const opening = watchPresentation({ ...options, ...invite });
  const [ws] = sockets;
  ws.ready('viewer');
  const view = await opening;
  const [peer] = peers;
  // An older presenter may still offer a dedicated webcam before we receive the display event.
  peer.offeredKinds.push('video');
  ws.message({ type: 'offer', sdp: 'legacy' });
  await flush(); await flush();
  peer.state('connected');
  assert.deepEqual(peer.slots.map(slot => slot.direction), ['recvonly', 'recvonly', 'inactive']);
  assert.equal(peer.slots[2].receiver.track.readyState, 'ended');
  assert.deepEqual(state().stream.getVideoTracks(), [peer.slots[0].receiver.track]);
  const channel = { close() { this.closed = true; } };
  peer.ondatachannel({ channel });
  assert.equal(channel.closed, true);
  assert.equal(state().phase, 'live');
  view.stop();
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

test('Firefox accepts the selected tab without identity or surface metadata', async t => {
  for (const surface of ['browser', undefined]) await t.test(surface ?? 'unreported', async t => {
    const { options, displays, screen, sockets, peers } = browser(t, 'Mozilla/5.0 Gecko/20100101 Firefox/162.0');
    screen.getSettings = () => surface ? { displaySurface: surface } : { width: 1280, height: 720 };
    const opening = startPresentation(options);
    assert.equal(displays.length, 1, 'open the native picker during user activation');
    assert.equal(displays[0].video.displaySurface, 'browser');
    assert.equal(displays[0].audio, false);
    await flush();
    sockets[0].ready();
    const host = await opening;
    sockets[0].message({ type: 'joined', id: 'first' });
    assert.equal(peers[0].slots[0].sender.track, screen);
    host.stop();
    assert.equal(screen.readyState, 'ended');
  });
});

test('Firefox drops reported non-tab sources and multiple video tracks before connecting', async t => {
  for (const surface of ['window', 'application', 'monitor', 'screen', 'multiple']) await t.test(surface, async t => {
    const { options, screen, sockets, devices } = browser(t, 'Firefox/162.0');
    const tracks = [screen, new Track('audio')];
    if (surface === 'multiple') tracks.push(new Track('video'));
    else screen.getSettings = () => ({ displaySurface: surface });
    devices.getDisplayMedia = async () => new Stream(...tracks);
    await assert.rejects(startPresentation(options), { code: 'firefoxTab' });
    assert.ok(tracks.every(track => track.readyState === 'ended'));
    assert.deepEqual(sockets, []);
  });
});

test('Chromium retains its original request and window handling', async t => {
  const { options, screen, displays, sockets } = browser(t, 'Mozilla/5.0 Chrome/161.0.0.0 Safari/537.36');
  screen.getSettings = () => ({ displaySurface: 'window' });
  const opening = startPresentation(options);
  assert.deepEqual(displays, [{
    video: { displaySurface: 'browser', frameRate: { ideal: 24, max: 30 } },
    audio: false, preferCurrentTab: true, selfBrowserSurface: 'include',
    monitorTypeSurfaces: 'exclude', systemAudio: 'exclude', surfaceSwitching: 'exclude',
  }]);
  await flush();
  sockets[0].ready();
  (await opening).stop();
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

test('the presenter camera stays local through viewer joins and camera restarts', async t => {
  const { options, devices, sockets, peers, state, screen } = browser(t);
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  assert.equal(state().cameraStream, null);
  const captures = [];
  devices.getUserMedia = async () => {
    const video = new Track('video'), audio = new Track('audio');
    const source = new Stream(audio, video);
    captures.push({ source, video, audio });
    return source;
  };
  await host.setCamera(true);
  const { source, video, audio } = captures[0];
  assert.equal(state().cameraStream, source);
  assert.deepEqual(source.getTracks(), [video]);
  assert.equal(audio.readyState, 'ended');
  assert.deepEqual(state().stream.getTracks(), [screen]);
  assert.equal(host.setCameraLayout, undefined);
  ws.message({ type: 'joined', id: 'guest' });
  peers[0].state('connected');
  await host.setCamera(true);
  assert.equal(captures.length, 1);
  assert.equal(state().cameraStream, source);
  assert.deepEqual(peers[0].slots.map(slot => slot.sender.track), [screen, null]);
  await host.setCamera(false);
  assert.equal(state().cameraStream, null);
  assert.equal(video.readyState, 'ended');
  await host.setCamera(true);
  assert.equal(state().cameraStream, captures[1].source);
  assert.deepEqual(peers[0].slots.map(slot => slot.sender.track), [screen, null]);
  host.stop();
  assert.equal(state().cameraStream, null);
  assert.equal(captures[1].video.readyState, 'ended');
});

test('only screen and narration reach existing and late viewers when the camera is active', async t => {
  const { options, devices, sockets, peers, screen, state } = browser(t);
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  ws.message({ type: 'joined', id: 'a' });
  const [first] = peers;
  first.state('connected');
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
  assert.equal(state().cameraStream.getVideoTracks()[0], camera);
  ws.message({ type: 'joined', id: 'b' });
  for (const peer of peers) assert.deepEqual(peer.slots.map(slot => slot.sender.track), [screen, mic]);
  camera.end();
  await flush();
  assert.equal(state().camera, false);
  assert.equal(state().cameraStream, null);
  assert.equal(state().microphone, true);
  for (const peer of peers) assert.deepEqual(peer.slots.map(slot => slot.sender.track), [screen, mic]);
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
  assert.equal(state().cameraStream, null);
  const unexpected = new Track('audio');
  devices.getUserMedia = async () => new Stream(unexpected);
  await assert.rejects(host.setCamera(true), { code: 'camera' });
  assert.equal(unexpected.readyState, 'ended');
  assert.equal(state().camera, false);
  assert.equal(state().cameraStream, null);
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
    assert.equal(state().cameraStream, null);
  }
});

test('a delayed camera permission cannot replace a newer active preview', async t => {
  const { options, devices, sockets, peers, state, screen } = browser(t);
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  ws.message({ type: 'joined', id: 'a' });
  const picker = Promise.withResolvers();
  devices.getUserMedia = () => picker.promise;
  const pending = host.setCamera(true);
  await host.setCamera(false);
  const current = new Track('video'), late = new Track('video');
  devices.getUserMedia = async () => new Stream(current);
  await host.setCamera(true);
  picker.resolve(new Stream(late));
  await pending;
  assert.equal(late.readyState, 'ended');
  assert.equal(current.readyState, 'live');
  assert.equal(state().cameraStream.getVideoTracks()[0], current);
  assert.deepEqual(peers[0].slots.map(slot => slot.sender.track), [screen, null]);
  screen.end();
  assert.equal(current.readyState, 'ended');
  assert.equal(state().cameraStream, null);
});

test('presenter rejects incoming media and channels without disturbing the broadcast', async t => {
  const { options, sockets, peers, state, screen } = browser(t);
  const opening = startPresentation(options);
  await flush();
  const [ws] = sockets;
  ws.ready();
  const host = await opening;
  ws.message({ type: 'joined', id: 'a' });
  const [peer] = peers;
  peer.state('connected');
  const incoming = new Track('video');
  peer.ontrack({ track: incoming, transceiver: peer.slots[0] });
  assert.equal(incoming.readyState, 'ended');
  const channel = { close() { this.closed = true; } };
  peer.ondatachannel({ channel });
  assert.equal(channel.closed, true);
  assert.deepEqual(state().stream.getTracks(), [screen]);
  assert.equal(state().phase, 'live');
  host.stop();
});
