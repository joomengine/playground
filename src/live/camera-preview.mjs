import { t } from '../i18n.mjs';

// Keep the local video outside the shared page. The session owns its track.
// Detaching a preview must never disable the camera sent to the audience.
export function createCameraPreview(onDismiss) {
  let current;

  function close() {
    const preview = current;
    current = null;
    if (preview?.video) preview.video.srcObject = null;
    preview?.window?.close();
  }

  function render() {
    const video = current?.video;
    if (!video) return;
    const title = t('live.cameraPreview');
    if (video.ownerDocument.title !== title) {
      video.ownerDocument.title = title;
      video.setAttribute('aria-label', title);
    }
    if (video.dataset.shape !== current.shape) {
      video.dataset.shape = current.shape;
      video.style.borderRadius = current.shape === 'square' ? '14%' : '50%';
    }
    if (video.srcObject !== current.stream) video.srcObject = current.stream;
  }

  // Both window APIs require a user gesture. Request the window during the
  // camera/expand click, before awaiting either permission or the first frame.
  async function open() {
    if (current) return;
    const preview = current = { stream: null, shape: 'round' };
    let panel;
    try {
      if (window.documentPictureInPicture?.requestWindow) {
        try {
          panel = await window.documentPictureInPicture.requestWindow({ width: 220, height: 220 });
        } catch { /* A separate window can still be available. */ }
      }
      // Permission can be denied, or the session stopped, during requestWindow.
      if (preview !== current) {
        panel?.close();
        return;
      }
      panel ??= window.open('', '_blank', 'popup,width=220,height=220');
      if (!panel || panel.closed) throw new Error('Preview unavailable');
      preview.window = panel;
      const doc = panel.document;
      const video = preview.video = doc.createElement('video');
      video.id = 'live-camera-preview';
      video.autoplay = video.muted = video.playsInline = true;
      video.disablePictureInPicture = true;
      doc.body.style.cssText = 'margin:0;background:#070a1b;display:grid;place-items:center;height:100vh';
      video.style.cssText = 'width:96vmin;height:96vmin;object-fit:cover;outline:1px solid #ffffff80';
      doc.body.append(video);
      panel.addEventListener('pagehide', () => {
        if (preview !== current) return;
        current = null;
        video.srcObject = null;
        onDismiss();
      }, { once: true });
      render();
    } catch {
      if (preview !== current) return;
      panel?.close();
      preview.blocked = true;
    }
  }

  return {
    open, close,
    get blocked() { return Boolean(current?.blocked); },
    update(stream, shape) {
      if (!current) return;
      current.stream = stream;
      current.shape = shape;
      render();
    },
  };
}
