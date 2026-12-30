import { loadLiveConfiguration } from '../live-config.mjs';
import { t } from '../i18n.mjs';
import { mountCameraControls } from './camera-controls.mjs';
import { isFirefox, startPresentation } from './session.mjs';
import { messageKey, viewerLink } from './invitation.mjs';

export async function mountPresenter({ baseURL, openDialog }) {
  const config = await loadLiveConfiguration(baseURL);
  if (!config.enabled || !config.endpoint) return;
  const el = name => document.getElementById('live-' + name);
  if (isFirefox()) {
    const intro = el('intro');
    intro.dataset.i18n = 'live.firefoxIntro';
    intro.textContent = t(intro.dataset.i18n);
  }
  const dialog = el('dialog');
  const preview = el('preview');
  const open = () => openDialog('live-dialog');
  let controller, handle, state, notice, folded = false;
  const collapse = el('collapse');
  const cameraControls = mountCameraControls();
  const cameraVideo = el('camera-preview');
  const camera = { name: 'camera', button: 'camera-toggle', method: 'setCamera', error: 'live.cameraError' };
  const devices = [
    { name: 'microphone', button: 'mute', method: 'setMicrophone', error: 'live.micError' },
    camera,
  ];

  function clearLink() {
    el('link').value = '';
    el('link').hidden = true;
  }

  function renderControls() {
    el('dock').hidden = !handle;
    el('controls').hidden = !handle || folded;
    collapse.setAttribute('aria-expanded', String(!folded));
    const key = folded ? 'live.expandControls' : 'live.collapseControls';
    collapse.dataset.i18nTitle = collapse.dataset.i18nAriaLabel = key;
    collapse.title = t(key);
    collapse.setAttribute('aria-label', collapse.title);
    const stream = handle ? state.cameraStream : null;
    if (stream !== cameraVideo.srcObject) {
      cameraVideo.srcObject = stream;
      if (stream) {
        cameraVideo.muted = true;
        cameraVideo.play().catch(() => {
          if (cameraVideo.srcObject === stream) cameraUnavailable();
        });
      }
    }
    cameraControls.update(Boolean(stream), Boolean(handle));
    el('preview-error').hidden = dialog.open || notice !== camera.error;
  }

  function cameraUnavailable() {
    if (!handle || !state?.camera) return;
    notice = camera.error;
    void handle.setCamera(false);
  }
  cameraVideo.addEventListener('error', cameraUnavailable);

  function render() {
    const pending = Boolean(controller && !handle);
    const viewers = state?.viewers || 0;
    el('intro').hidden = Boolean(handle);
    el('start').hidden = Boolean(controller);
    el('room').hidden = el('copy').hidden = !handle;
    el('stop').hidden = !controller;
    el('stop').firstElementChild.textContent = t(pending ? 'action.cancel' : 'live.stop');
    el('button').toggleAttribute('data-active', Boolean(handle));
    el('count').textContent = String(viewers);
    el('status').textContent = viewers ? t('live.audience', { count: viewers }) : t('live.waiting');
    for (const { name, button, busy } of devices) {
      const enabled = Boolean(state?.[name]);
      el(name).checked = enabled;
      el(button).setAttribute('aria-pressed', String(enabled));
      el(name).disabled = el(button).disabled = busy || !navigator.mediaDevices?.getUserMedia;
    }
    renderControls();
    // Never reflect the inline camera back into the shared picture.
    const source = handle && !state?.participants && !state?.camera && dialog.open ? state?.stream : null;
    if (preview.srcObject !== source) preview.srcObject = source;
    preview.hidden = !source;
    if (state?.participants || !handle) clearLink();
    const text = notice || (pending ? 'live.connecting' : null);
    el('feedback').hidden = !text;
    el('feedback').textContent = text ? t(text) : '';
    el('feedback').classList.toggle('dialog-error', Boolean(notice?.startsWith('live.')));
  }

  function stop() {
    const active = controller;
    controller = handle = state = notice = null;
    folded = false;
    for (const device of devices) device.busy = false;
    active?.abort();
    render();
  }

  async function begin() {
    if (controller) return;
    const attempt = controller = new AbortController();
    notice = null;
    const onState = next => {
      if (attempt !== controller) return;
      if (next.phase === 'ended' || next.phase === 'error') {
        stop();
        notice = messageKey(next.error || 'ended');
        if (next.error && !dialog.open && !document.hidden) open();
      } else state = next;
      render();
    };
    try {
      const session = await startPresentation({ config, signal: attempt.signal, onState });
      if (attempt !== controller) return session.stop();
      handle = session;
      render();
      el('copy').focus();
    } catch (error) {
      if (attempt === controller) onState({ phase: 'error', error: error.code || 'connection' });
    }
  }

  async function toggle(device) {
    if (!handle || device.busy) return;
    const session = handle;
    notice = null;
    device.busy = true;
    const enabling = !state[device.name];
    render();
    try {
      await session[device.method](enabling);
      // Give the presenter immediate access to the camera on the page.
      if (handle === session && device === camera && enabling && state.camera && dialog.open) dialog.close();
    } catch {
      if (handle === session) {
        notice = device.error;
        if (device !== camera && !dialog.open) open();
      }
    } finally {
      if (handle === session) { device.busy = false; render(); }
    }
  }

  el('button').hidden = false;
  el('button').addEventListener('click', () => { open(); render(); });
  el('details').addEventListener('click', () => { open(); render(); });
  el('start').addEventListener('click', begin);
  collapse.addEventListener('click', () => {
    if (!handle) return;
    folded = !folded;
    renderControls();
  });
  for (const device of devices) {
    el(device.name).addEventListener('change', () => toggle(device));
    el(device.button).addEventListener('click', () => toggle(device));
  }
  el('stop').addEventListener('click', () => { stop(); dialog.close(); });
  el('end').addEventListener('click', () => { stop(); dialog.close(); });
  el('copy').addEventListener('click', async () => {
    const session = handle;
    if (!session) return;
    const link = viewerLink(baseURL, session);
    try {
      await navigator.clipboard.writeText(link);
      if (session === handle) notice = 'status.copied';
    } catch {
      if (session !== handle || !dialog.open) return;
      // A fallback URL is safe to reveal only before anyone is watching.
      if (state.participants) { notice = 'live.copyBlocked'; render(); return; }
      notice = 'help.clipboard';
      el('link').value = link;
      el('link').hidden = false;
      el('link').select();
    }
    render();
  });
  dialog.addEventListener('close', () => {
    if (!handle) stop();
    clearLink();
    notice = null;
    render();
  });
  document.addEventListener('rocket:languagechange', render);
  render();
}
