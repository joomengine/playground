import { t } from '../i18n.mjs';
import { DEFAULT_CAMERA_LAYOUT } from './camera-layout.mjs';

// Keep the local video outside the shared page. The session owns its track.
// Detaching a preview must never disable the camera sent to the audience.
export function createCameraPreview(attachPreview) {
  let current;

  function close() {
    const preview = current;
    current = null;
    preview?.detach?.();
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
    const { shape, size, opacity } = current.layout;
    const control = video.parentElement;
    control.setAttribute('aria-label', t('live.cameraAction'));
    control.disabled = !current.stream;
    control.style.width = { small: '70vmin', medium: '88vmin', large: '98vmin' }[size];
    control.style.borderRadius = shape === 'square' ? '14%' : '50%';
    video.dataset.shape = shape;
    video.dataset.size = size;
    video.style.opacity = opacity / 100;
    if (video.srcObject !== current.stream) video.srcObject = current.stream;
  }

  // Both window APIs require a user gesture. Request the window during the
  // camera click, before awaiting either permission or the first frame.
  async function open() {
    if (current) return;
    const preview = current = { stream: null, layout: DEFAULT_CAMERA_LAYOUT };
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
      const control = doc.createElement('button');
      control.type = 'button';
      control.style.cssText = 'padding:0;border:0;background:transparent;aspect-ratio:1;cursor:pointer;touch-action:none;user-select:none';
      const video = preview.video = doc.createElement('video');
      video.id = 'live-camera-preview';
      video.autoplay = video.muted = video.playsInline = true;
      video.disablePictureInPicture = true;
      doc.body.style.cssText = 'margin:0;background:#070a1b;display:grid;place-items:center;height:100vh';
      video.style.cssText = 'display:block;width:100%;height:100%;object-fit:cover;border-radius:inherit;outline:1px solid #ffffff80';
      control.append(video);
      doc.body.append(control);
      preview.detach = attachPreview(control);
      panel.addEventListener('pagehide', () => {
        if (preview !== current) return;
        current = null;
        video.srcObject = null;
        preview.detach();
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
    update(stream, layout) {
      if (!current) return;
      current.stream = stream;
      current.layout = layout;
      render();
    },
  };
}
