import { DEFAULT_CAMERA_LAYOUT, sameCameraGeometry, sameCameraSettings } from './camera-layout.mjs';

/**
 * Each viewer has a single connection. Only the presenter offers, once.
 * Reserve the microphone and camera slots so toggles need no second SDP.
 * Their order in the offer is stable, even when track events arrive out of order.
 */
export function createPeer({ iceServers, screen, microphone, camera, cameraLayout = DEFAULT_CAMERA_LAYOUT,
  send, onTrack, onCameraState, onCameraLayout, onState, onFailure }) {
  const pc = new RTCPeerConnection({ iceServers });
  const pendingIce = [];
  let audio, webcam, indicator, closed = false, deadline, queue = Promise.resolve();
  let announcedVisible, announcedLayout = DEFAULT_CAMERA_LAYOUT;

  function waitForConnection(ms) {
    clearTimeout(deadline);
    deadline = setTimeout(onFailure, ms);
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    pc.onicecandidate = pc.onconnectionstatechange = pc.ontrack = pc.ondatachannel = null;
    if (indicator) indicator.onopen = indicator.onmessage = indicator.onclose = null;
    pc.close();
  }

  pc.onconnectionstatechange = () => {
    if (closed) return;
    switch (pc.connectionState) {
      case 'connected': clearTimeout(deadline); break;
      case 'disconnected': waitForConnection(15_000); break;
      case 'closed':
      case 'failed': return onFailure();
    }
    onState();
  };
  pc.onicecandidate = ({ candidate }) => {
    if (!closed && candidate?.candidate) send({ type: 'ice', candidate: candidate.toJSON() });
  };
  pc.ontrack = ({ track, transceiver }) => {
    if (closed || screen) { track.stop(); return; }
    onTrack(track, track.kind === 'video' && pc.getTransceivers().indexOf(transceiver) === 2);
  };
  // Reject remotely opened channels. The sole, pre-negotiated indicator below
  // carries presenter-to-viewer camera state only. Viewers cannot issue commands.
  pc.ondatachannel = ({ channel }) => channel.close();
  waitForConnection(45_000);

  async function describe() {
    await pc.setLocalDescription();
    if (!closed) send({ type: pc.localDescription.type, sdp: pc.localDescription.sdp });
  }

  async function addCandidate(candidate) {
    if (closed) return;
    // A single unusable route can arrive even after another route is connected.
    // Connection state and the deadline determine whether the peer failed.
    try { await pc.addIceCandidate(candidate); } catch { /* Continue with the other routes. */ }
  }

  async function receive({ type, candidate, sdp }) {
    if (type === 'ice') {
      if (!candidate?.candidate) return;
      if (pc.remoteDescription) await addCandidate(candidate);
      else if (pendingIce.length < 128) pendingIce.push(candidate);
      return;
    }
    if (pc.remoteDescription || type !== (screen ? 'answer' : 'offer')) return;
    await pc.setRemoteDescription({ type, sdp });
    if (closed) return;
    if (!screen) {
      for (const transceiver of pc.getTransceivers()) transceiver.direction = 'recvonly';
      await describe();
    }
    for (const item of pendingIce.splice(0)) await addCandidate(item);
  }

  // Preserve signaling order per viewer. One slow answer cannot block other viewers.
  function enqueue(task) {
    queue = queue.then(() => { if (!closed) return task(); })
      .catch(() => { if (!closed) onFailure(); });
  }

  // Send the latest layout before 'on' on this ordered channel. A late join
  // or re-enable must never flash an old position. Separate settings keep
  // geometry compatible with older viewers and each message below 128 bytes.
  function announceCamera() {
    if (closed || indicator.readyState !== 'open') return;
    const visible = camera?.readyState === 'live' && webcam.track === camera;
    try {
      if (visible) {
        const { shape, size, x, y, opacity, allowViewerAdjustments } = cameraLayout;
        if (!sameCameraGeometry(cameraLayout, announcedLayout)) {
          indicator.send(JSON.stringify({ shape, size, x, y }));
        }
        if (!sameCameraSettings(cameraLayout, announcedLayout)) {
          indicator.send(JSON.stringify({ opacity, allowViewerAdjustments }));
        }
        announcedLayout = cameraLayout;
      }
      if (announcedVisible !== visible) {
        indicator.send(visible ? 'on' : 'off');
        announcedVisible = visible;
      }
    } catch {
      // If one peer loses the indicator, hide its inset without disrupting
      // screen sharing, audio or the other viewers.
      indicator.close();
    }
  }

  try {
    if (screen) {
      pc.addTransceiver(screen, { direction: 'sendonly' });
      audio = pc.addTransceiver(microphone || 'audio', { direction: 'sendonly' }).sender;
      webcam = pc.addTransceiver(camera || 'video', { direction: 'sendonly' }).sender;
    }
    indicator = pc.createDataChannel('camera', { negotiated: true, id: 0 });
    if (screen) {
      indicator.onopen = announceCamera;
      enqueue(describe);
    } else {
      indicator.onclose = () => onCameraState(false);
      indicator.onmessage = ({ data }) => {
        if (closed || typeof data !== 'string' || data.length > 128) return;
        if (data === 'on' || data === 'off') return onCameraState(data === 'on');
        let layout;
        try { layout = JSON.parse(data); } catch { return; }
        onCameraLayout(layout);
      };
    }
  } catch (error) { close(); throw error; }
  return {
    close,
    get connected() { return pc.connectionState === 'connected'; },
    receive: message => enqueue(() => receive(message)),
    async setMicrophone(track) {
      try { await audio.replaceTrack(track); }
      catch (error) { if (!closed) throw error; }
    },
    async setCamera(track) {
      camera = track;
      // Detaching the sender does not end the receiver track. Clear its last
      // frame immediately, even if replaceTrack stalls or a prior call resolves.
      if (!track) announceCamera();
      try {
        await webcam.replaceTrack(track);
        if (track && track === camera) announceCamera();
      } catch (error) { if (!closed) throw error; }
    },
    setCameraLayout(layout) {
      cameraLayout = layout;
      announceCamera();
    },
  };
}
