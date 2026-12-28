// Screen first, then the optional microphone. The camera appears inside the
// captured page, so sending it separately would duplicate it for every viewer.
const playbackKinds = ['video', 'audio'];

/** Each viewer has a single connection. Only the presenter offers, once. */
export function createPeer({ iceServers, screen, microphone, send, onTrack, onState, onFailure }) {
  const pc = new RTCPeerConnection({ iceServers });
  const pendingIce = [];
  let audio, closed = false, deadline, queue = Promise.resolve();

  function waitForConnection(ms) {
    clearTimeout(deadline);
    deadline = setTimeout(onFailure, ms);
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    pc.onicecandidate = pc.onconnectionstatechange = pc.ontrack = pc.ondatachannel = null;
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
    // Track events can arrive in any order, including the legacy webcam slot.
    const index = pc.getTransceivers().indexOf(transceiver);
    if (closed || screen || playbackKinds[index] !== track.kind) { track.stop(); return; }
    onTrack(track);
  };
  // No peer commands or camera settings are accepted over data channels.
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
      for (const [index, transceiver] of pc.getTransceivers().entries()) {
        transceiver.direction = playbackKinds[index] === transceiver.receiver.track.kind ? 'recvonly' : 'inactive';
      }
      await describe();
    }
    for (const item of pendingIce.splice(0)) await addCandidate(item);
  }

  // Preserve signaling order per viewer. One slow answer cannot block other viewers.
  function enqueue(task) {
    queue = queue.then(() => { if (!closed) return task(); })
      .catch(() => { if (!closed) onFailure(); });
  }

  try {
    if (screen) {
      pc.addTransceiver(screen, { direction: 'sendonly' });
      audio = pc.addTransceiver(microphone || 'audio', { direction: 'sendonly' }).sender;
      enqueue(describe);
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
  };
}
