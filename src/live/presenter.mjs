import { loadLiveConfiguration } from '../live-config.mjs';
import { t } from '../i18n.mjs';
import { startPresentation } from './session.mjs';
import { messageKey, viewerLink } from './invitation.mjs';

export async function mountPresenter({ baseURL, openDialog }) {
  const config = await loadLiveConfiguration(baseURL);
  if (!config.enabled || !config.endpoint) return;
  const el = name => document.getElementById('live-' + name);
  const dialog = el('dialog');
  const preview = el('preview');
  const open = () => openDialog('live-dialog');
  let controller, handle, state, notice, micBusy = false;

  function clearLink() {
    el('link').value = '';
    el('link').hidden = true;
  }

  function render() {
    const pending = Boolean(controller && !handle);
    const viewers = state?.viewers || 0;
    el('intro').hidden = Boolean(handle);
    el('start').hidden = Boolean(controller);
    el('room').hidden = el('copy').hidden = el('controls').hidden = !handle;
    el('stop').hidden = !controller;
    el('stop').firstElementChild.textContent = t(pending ? 'action.cancel' : 'live.stop');
    el('button').toggleAttribute('data-active', Boolean(handle));
    el('count').textContent = String(viewers);
    el('status').textContent = viewers ? t('live.audience', { count: viewers }) : t('live.waiting');
    el('microphone').checked = Boolean(state?.microphone);
    el('mute').setAttribute('aria-pressed', String(Boolean(state?.microphone)));
    el('microphone').disabled = el('mute').disabled = micBusy || !navigator.mediaDevices?.getUserMedia;
    // Only show the local preview before guests arrive. Avoid showing a recursive screen share.
    const source = handle && !state?.participants && dialog.open ? state?.stream : null;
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
    micBusy = false;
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

  async function toggleMicrophone() {
    if (!handle || micBusy) return;
    const session = handle;
    notice = null;
    micBusy = true;
    render();
    try { await session.setMicrophone(!state.microphone); }
    catch {
      if (handle === session) {
        notice = 'live.micError';
        if (!dialog.open) open();
      }
    } finally {
      if (handle === session) { micBusy = false; render(); }
    }
  }

  el('button').hidden = false;
  el('button').addEventListener('click', () => { open(); render(); });
  el('details').addEventListener('click', () => { open(); render(); });
  el('start').addEventListener('click', begin);
  el('microphone').addEventListener('change', toggleMicrophone);
  el('mute').addEventListener('click', toggleMicrophone);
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
