import { createPeer } from './peer.mjs';
import { DEFAULT_CAMERA_LAYOUT, readCameraLayout, sameCameraLayout } from './camera-layout.mjs';

const randomHex = bytes => Array.from(crypto.getRandomValues(new Uint8Array(bytes)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const failure = code => Object.assign(new Error(`Live presentation: ${code}`), { code });
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

function signalingURL(endpoint, room) {
  const url = new URL(`/v1/rooms/${room}`, endpoint);
  if (url.protocol === 'https:') url.protocol = 'wss:';
  else if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) url.protocol = 'ws:';
  else throw failure('invalid');
  if (url.username || url.password) throw failure('invalid');
  return url.href;
}

/** Call directly from the share button. Display capture requires transient user activation. */
export async function startPresentation(options) {
  return openSession(true, { ...options, room: randomHex(16) });
}

/** A viewer only receives media. No access to browser capture or the local Joomla runtime is needed. */
export async function watchPresentation(options) {
  return openSession(false, options);
}

function openSession(presenting, { config, room, token, onState = () => {}, signal }) {
  if (!/^[a-f0-9]{32}$/.test(room) || (!presenting && !/^[a-f0-9]{64}$/.test(token))) throw failure('invalid');
  if (!globalThis.RTCPeerConnection || !globalThis.WebSocket || !globalThis.MediaStream
      || (presenting && !globalThis.navigator?.mediaDevices?.getDisplayMedia)) throw failure('unsupported');
  const url = signalingURL(config.endpoint, room);
  const peers = new Map();
  let stream, screen, cameraStream = null, cameraVisible = false;
  let cameraLayout = DEFAULT_CAMERA_LAYOUT;
  const microphone = optionalDevice('microphone', { audio: true, video: false }, (peer, track) => peer.setMicrophone(track));
  const camera = optionalDevice('camera', {
    audio: false,
    video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 } },
  }, (peer, track) => peer.setCamera(track));
  let socket, timeout, heartbeat, iceServers, ready = false, closed = false;
  let resolve, reject;
  const started = new Promise((accept, decline) => { resolve = accept; reject = decline; });
  const stop = () => finish('ended');

  function publish(error = null) {
    const viewers = [...peers.values()].filter(peer => peer.connected).length;
    let phase = 'starting';
    if (socket) phase = 'connecting';
    if (ready && presenting) phase = viewers ? 'live' : 'waiting';
    if (ready && !presenting && viewers && stream?.getVideoTracks().length) phase = 'live';
    if (closed) phase = error ? 'error' : 'ended';
    // Hide any on-screen invitation before the first offer, including during ICE setup.
    onState({ phase, viewers: presenting ? viewers : 0, participants: presenting ? peers.size : 0,
      stream: stream ?? null, microphone: Boolean(microphone.track), camera: Boolean(camera.track),
      cameraStream: presenting ? camera.stream : (cameraVisible ? cameraStream : null), cameraLayout, error });
  }

  function finish(code) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    clearInterval(heartbeat);
    signal?.removeEventListener('abort', stop);
    globalThis.removeEventListener?.('pagehide', stop);
    if (screen) screen.onended = null;
    microphone.release();
    camera.release();
    if (cameraStream) {
      cameraStream.getVideoTracks()[0].onended = null;
      stopTracks(cameraStream);
      cameraStream = null;
    }
    stopTracks(stream);
    stream = null;
    for (const peer of peers.values()) peer.close();
    peers.clear();
    if (socket) {
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      if (presenting && ready && socket.readyState === WebSocket.OPEN) socket.send('{"type":"end"}');
      socket.close();
    }
    if (!ready) reject(failure(code));
    publish(code === 'ended' ? null : code);
  }

  function send(message) {
    if (closed) return;
    if (socket.readyState !== WebSocket.OPEN) return finish('connection');
    socket.send(JSON.stringify(message));
  }

  function removePeer(id, failed = false) {
    if (closed) return;
    if (!presenting) return finish('media');
    peers.get(id)?.close();
    peers.delete(id);
    if (failed) send({ type: 'remove', id });
    publish();
  }

  function setCameraLayout(value) {
    if (closed) return;
    const layout = readCameraLayout(value, cameraLayout);
    if (!layout || sameCameraLayout(layout, cameraLayout)) return;
    cameraLayout = layout;
    if (presenting) for (const peer of peers.values()) peer.setCameraLayout(layout);
    publish();
  }

  function attach(id) {
    if (peers.has(id)) return;
    try {
      peers.set(id, createPeer({
        iceServers, screen, microphone: microphone.track, camera: camera.track, cameraLayout,
        send: message => send(presenting ? { ...message, id } : message),
        onState: () => publish(),
        onFailure: () => removePeer(id, true),
        onCameraLayout: setCameraLayout,
        onCameraState(visible) {
          cameraVisible = visible;
          publish();
        },
        onTrack(track, isCamera) {
          if (isCamera) {
            cameraStream = new MediaStream();
            cameraStream.addTrack(track);
            track.onended = () => { cameraStream = null; publish(); };
          } else {
            if (track.kind === 'video') track.onended = stop;
            stream.addTrack(track);
          }
          publish();
        },
      }));
      if (presenting) publish();
    } catch { removePeer(id, true); }
  }

  function receive({ data }) {
    if (closed || data === 'pong') return;
    let message;
    try { message = JSON.parse(data); } catch { return finish('invalid'); }
    if (message?.type === 'error') return finish(message.code || 'connection');
    if (!ready) {
      if (message?.type !== 'ready' || (message.id === 'host') !== presenting) return finish('invalid');
      if (presenting) {
        if (!/^[a-f0-9]{64}$/.test(message.token)) return finish('invalid');
        token = message.token;
      }
      iceServers = config.iceServers ?? message.iceServers;
      if (!Array.isArray(iceServers)) return finish('invalid');
      clearTimeout(timeout);
      if (!presenting) {
        stream = new MediaStream();
        attach('host');
        if (closed) return;
      }
      ready = true;
      // Keep the signaling path open between joins. The Worker answers without waking the room.
      heartbeat = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping');
      }, 30_000);
      resolve({ room, token, stop, ...(presenting ? { setMicrophone: microphone.set, setCamera: camera.set, setCameraLayout } : {}) });
      publish();
      return;
    }
    if (presenting && message?.type === 'joined') return attach(message.id);
    if (presenting && message?.type === 'left') return removePeer(message.id);
    if (message?.type === 'ice' || message?.type === (presenting ? 'answer' : 'offer')) {
      peers.get(presenting ? message.id : 'host')?.receive(message);
    }
  }

  function connect() {
    if (closed) return;
    try {
      socket = new WebSocket(url);
      timeout = setTimeout(() => finish('timeout'), 20_000);
      socket.onopen = () => send(presenting
        ? { type: 'create', relay: config.iceServers == null } : { type: 'join', token });
      socket.onmessage = receive;
      socket.onerror = socket.onclose = () => finish('connection');
      publish();
    } catch { finish('connection'); }
  }

  async function capture() {
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'browser', frameRate: { ideal: 24, max: 30 } },
        audio: false, preferCurrentTab: true, selfBrowserSurface: 'include',
        monitorTypeSurfaces: 'exclude', systemAudio: 'exclude', surfaceSwitching: 'exclude',
      });
      // An outstanding browser picker cannot be dismissed programmatically.
      if (closed) return stopTracks(display);
      stream = display;
      for (const track of stream.getAudioTracks()) track.stop();
      [screen] = stream.getVideoTracks();
      if (!screen || screen.readyState === 'ended' || screen.getSettings?.().displaySurface === 'monitor') return finish('capture');
      if ('contentHint' in screen) screen.contentHint = 'detail';
      screen.onended = stop;
      connect();
    } catch { finish('capture'); }
  }

  // Keep device requests independent. A cancelled picker can resolve after a
  // room ends or a newer request succeeds. Never attach that stale stream.
  function optionalDevice(name, constraints, replace) {
    let track = null, deviceStream = null, request = 0;

    function release() {
      if (!track) return;
      track.onended = null;
      track.stop();
      track = null;
      deviceStream = null;
    }

    async function set(enabled) {
      if (closed) throw failure('ended');
      const current = ++request;
      if (!enabled) {
        if (!track) return;
        release();
        publish();
        await Promise.allSettled([...peers.values()].map(peer => replace(peer, null)));
        return;
      }
      if (track) return;
      try {
        const source = await navigator.mediaDevices.getUserMedia(constraints);
        if (closed || current !== request) return stopTracks(source);
        const [selected] = constraints.audio ? source.getAudioTracks() : source.getVideoTracks();
        if (!selected || selected.readyState === 'ended') {
          stopTracks(source);
          throw failure(name);
        }
        // Reuse the original capture for self-view. Only the selected track
        // belongs in the preview, even if a device returns extra tracks.
        for (const other of source.getTracks()) {
          if (other === selected) continue;
          other.stop();
          source.removeTrack(other);
        }
        deviceStream = source;
        track = selected;
        track.onended = () => { void set(false); };
        await Promise.all([...peers.values()].map(peer => replace(peer, selected)));
        if (!closed && current === request) publish();
      } catch {
        if (closed || current !== request) return;
        if (track) await set(false);
        throw failure(name);
      }
    }

    return { get track() { return track; }, get stream() { return deviceStream; }, set, release };
  }

  if (signal?.aborted) throw failure('ended');
  signal?.addEventListener('abort', stop, { once: true });
  globalThis.addEventListener?.('pagehide', stop, { once: true });
  publish();
  if (!closed) {
    if (presenting) void capture();
    else connect();
  }
  return started;
}
