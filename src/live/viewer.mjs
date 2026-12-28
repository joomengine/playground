import { initializeLocale, t } from '../i18n.mjs';
import { loadLiveConfiguration } from '../live-config.mjs';
import { messageKey, readInvitation } from './invitation.mjs';
import { watchPresentation } from './session.mjs';

let invitation;
const el = id => document.getElementById(id);
const video = el('picture');
const camera = el('camera');
let cameraHidden = false;
let controller, config;

function soundLabel() {
  el('sound').textContent = t(video.muted ? 'live.sound' : 'live.mute');
}

function label(button, key) {
  button.title = t(key);
  button.setAttribute('aria-label', button.title);
}

function updateFullscreen() {
  label(el('fullscreen'), document.fullscreenElement ? 'live.exitFullscreen' : 'live.fullscreen');
  // The native video controls can put just the screen in the browser's top layer.
  // Keep the inset above it there too, without taking away native playback controls.
  if (document.fullscreenElement === video && !camera.hidden && camera.showPopover) {
    camera.popover = 'manual';
    if (!camera.matches(':popover-open')) camera.showPopover();
  } else if (camera.popover) camera.removeAttribute('popover');
}

function updateCamera(stream) {
  if (camera.srcObject !== stream) camera.srcObject = stream;
  camera.hidden = el('camera-move').hidden = !stream || cameraHidden;
  const toggle = el('camera-toggle');
  toggle.hidden = !stream;
  toggle.setAttribute('aria-expanded', String(!camera.hidden));
  label(toggle, camera.hidden ? 'live.showCamera' : 'live.hideCamera');
  updateFullscreen();
}

function status(key, retry = false) {
  video.hidden = el('on-air').hidden = el('sound').hidden = true;
  el('fullscreen').hidden = true;
  updateCamera(null);
  el('notice').hidden = false;
  el('status').textContent = t(key);
  el('leave').hidden = !controller;
  el('back').hidden = Boolean(controller);
  el('retry').hidden = !retry;
}

function leave(code) {
  const current = controller;
  controller = null;
  current?.abort();
  video.srcObject = null;
  video.muted = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  const key = messageKey(code);
  status(key, Boolean(invitation && config?.enabled && ['live.connection', 'live.full', 'live.limit'].includes(key)));
}

async function join() {
  if (controller || !config?.enabled || !invitation) return;
  const attempt = controller = new AbortController();
  status('live.connecting');
  try {
    await watchPresentation({ config, ...invitation, signal: attempt.signal, onState(state) {
      if (controller !== attempt) return;
      if (state.phase === 'ended' || state.error) return leave(state.error || 'ended');
      if (state.phase !== 'live') return status('live.connecting');
      el('notice').hidden = true;
      video.hidden = el('on-air').hidden = el('sound').hidden = false;
      el('fullscreen').hidden = !document.fullscreenEnabled;
      updateCamera(state.cameraStream ?? null);
      if (video.srcObject !== state.stream) {
        video.srcObject = state.stream;
        // Native controls remain usable if autoplay is blocked.
        video.play().catch(() => {});
      }
      soundLabel();
    } });
  } catch (error) {
    if (controller === attempt) leave(error.code || 'connection');
  }
}

video.addEventListener('volumechange', soundLabel);
el('sound').addEventListener('click', () => {
  video.muted = !video.muted;
  if (!video.muted) video.play().catch(() => { video.muted = true; });
  soundLabel();
});
el('retry').addEventListener('click', join);
el('leave').addEventListener('click', () => {
  leave('ended');
  location.replace(el('back').href);
});
el('camera-toggle').addEventListener('click', () => {
  cameraHidden = !cameraHidden;
  updateCamera(camera.srcObject);
});
el('camera-move').addEventListener('click', () => {
  const corners = ['bottom-right', 'bottom-left', 'top-left', 'top-right'];
  camera.dataset.corner = corners[(corners.indexOf(camera.dataset.corner) + 1) % corners.length];
});
document.addEventListener('fullscreenchange', updateFullscreen);
el('fullscreen').addEventListener('click', () => {
  const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  change.catch(updateFullscreen);
});

async function openInvitation() {
  if (controller) leave('ended');
  const next = invitation = readInvitation(location.hash);
  // Keep the invitation in memory only. Pasting another link into the same tab generates hashchange.
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (!next) return status('live.invalid');
  status('live.connecting');
  const settings = await loadLiveConfiguration(new URL('../../', import.meta.url));
  if (invitation !== next) return;
  config = settings;
  if (!config.enabled) return status('live.unavailable');
  await join();
}

await initializeLocale().catch(() => {});
document.title = t('live.title');
window.addEventListener('hashchange', openInvitation);
await openInvitation();
