/**
 * Each viewer has a single connection. Only the presenter offers, once.
 * Reserve the audio slot even when muted so a later mic needs no second SDP.
 */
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
  pc.ontrack = ({ track }) => {
    if (closed || screen) { track.stop(); return; }
    onTrack(track);
  };
  // No remote commands, file transfer or data channel is part of a presentation.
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

  if (screen) {
    try {
      pc.addTransceiver(screen, { direction: 'sendonly' });
      audio = pc.addTransceiver(microphone || 'audio', { direction: 'sendonly' }).sender;
      enqueue(describe);
    } catch (error) { close(); throw error; }
  }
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
