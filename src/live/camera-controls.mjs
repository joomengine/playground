import { applyTranslations, t } from '../i18n.mjs';
import { DEFAULT_CAMERA_LAYOUT } from './camera-layout.mjs';

const el = id => document.getElementById(id);
const clamp = (value, max) => Math.max(0, Math.min(value, max));

// Work in the visible screen area, excluding letterboxing and the playback
// controls. Only the fraction of available travel crosses the connection.
function bounds(screen, size) {
  const rect = screen?.getBoundingClientRect() ?? { left: 0, top: 0, width: innerWidth, height: innerHeight };
  let { left, top, width, height } = rect;
  if (screen?.videoWidth && screen.videoHeight) {
    const scale = Math.min(width / screen.videoWidth, height / screen.videoHeight);
    width = screen.videoWidth * scale;
    height = screen.videoHeight * scale;
    left += (rect.width - width) / 2;
    top += (rect.height - height) / 2;
  }
  const edge = Math.min(12, width / 10, height / 10);
  const bottom = Math.max(edge, Math.min(76 - (rect.height - height) / 2, height / 5));
  const side = Math.min(width, height);
  const scale = { small: 0.18, medium: 0.26, large: 0.35 }[size];
  const diameter = Math.min(side * 0.6, Math.max(320, Math.min(960, side)) * scale);
  return { left: left + edge, top: top + edge, diameter,
    dx: width - edge * 2 - diameter, dy: height - edge - bottom - diameter };
}

function createMenu(viewer) {
  const menu = document.createElement('div');
  menu.id = 'camera-menu';
  menu.popover = 'auto';
  menu.setAttribute('role', 'group');
  menu.dataset.i18nAriaLabel = 'live.cameraSettings';
  function button(parent, name, key) {
    const control = document.createElement('button');
    control.type = 'button';
    if (name) control.id = 'camera-' + name;
    control.dataset.i18n = 'live.' + key;
    parent.append(control);
    return control;
  }
  function choices(property, key, values) {
    const group = document.createElement('fieldset');
    const label = document.createElement('legend');
    label.dataset.i18n = 'live.' + key;
    const row = document.createElement('div');
    for (const value of values) button(row, null, value).dataset[property] = value;
    group.append(label, row);
    menu.append(group);
  }
  choices('shape', 'cameraShape', ['round', 'square']);
  choices('size', 'cameraSize', ['small', 'medium', 'large']);
  button(menu, 'move', 'moveCamera');
  button(menu, 'reset', 'resetCamera');
  if (viewer) {
    button(menu, 'follow', 'followPresenter');
    button(menu, 'toggle', 'hideCamera');
  }
  applyTranslations(menu);
  document.body.append(menu);
  return menu;
}

/** The presenter moves a temporary guide, keeping a second webcam image out
 * of the screen capture. Viewers can move their own video independently. */
export function mountCameraControls({ screen, onChange } = {}) {
  const viewer = Boolean(screen);
  const trigger = el('camera-settings');
  const menu = createMenu(viewer);
  const guide = el('camera-placement');
  const target = viewer ? el('camera') : el('camera-position');
  const frame = viewer ? el('camera-frame') : target;
  let shared = DEFAULT_CAMERA_LAYOUT, overrides = {}, hidden = false;
  let drag, original, pendingFrame;
  const layout = () => ({ ...shared, ...overrides });

  function place() {
    if (frame.hidden) return;
    const { x, y, shape, size } = layout();
    const { left, top, diameter, dx, dy } = bounds(screen, size);
    target.dataset.shape = shape;
    target.dataset.size = size;
    Object.assign(frame.style, {
      left: Math.round(left + x * dx) + 'px', top: Math.round(top + y * dy) + 'px',
      width: diameter + 'px', height: diameter + 'px',
    });
    if (guide) guide.classList.toggle('hint-below', y < 0.5);
  }

  function placeMenu() {
    if (!menu.matches(':popover-open')) return;
    const rect = trigger.getBoundingClientRect();
    const x = rect.right - menu.offsetWidth;
    const y = rect.top > menu.offsetHeight + 12 ? rect.top - menu.offsetHeight - 8 : rect.bottom + 8;
    menu.style.left = 8 + clamp(x - 8, innerWidth - menu.offsetWidth - 16) + 'px';
    menu.style.top = 8 + clamp(y - 8, innerHeight - menu.offsetHeight - 16) + 'px';
  }

  function render() {
    const { shape, size } = layout();
    for (const button of menu.querySelectorAll('[data-shape], [data-size]')) {
      button.setAttribute('aria-pressed', String(button.dataset.shape === shape || button.dataset.size === size));
    }
    if (viewer) {
      // Keep the same menu reachable when its usual anchor is hidden.
      frame.hidden = hidden || trigger.hidden;
      if (hidden && trigger.parentElement === frame) el('fullscreen').before(trigger);
      if (!hidden && trigger.parentElement !== frame) frame.append(trigger);
      const toggle = el('camera-toggle');
      toggle.dataset.i18n = hidden ? 'live.showCamera' : 'live.hideCamera';
      toggle.textContent = t(toggle.dataset.i18n);
      el('camera-follow').disabled = !Object.keys(overrides).length;
      el('camera-move').disabled = hidden;
    }
    place();
  }

  function change(patch) {
    if (viewer) {
      Object.assign(overrides, patch);
      render();
    } else onChange({ ...shared, ...patch });
  }

  function stopMoving() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = drag = null;
    if (!original) return;
    original = null;
    guide.hidden = target.hidden = true;
    if (!trigger.hidden) trigger.focus({ preventScroll: true });
  }

  menu.addEventListener('toggle', () => {
    trigger.setAttribute('aria-expanded', String(menu.matches(':popover-open')));
    placeMenu();
  });
  menu.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { shape, size } = button.dataset;
    if (shape) return change({ shape });
    if (size) return change({ size });
    switch (button.id) {
      case 'camera-reset': return change({ x: 1, y: 1 });
      case 'camera-follow':
        overrides = {};
        render();
        break;
      case 'camera-toggle':
        menu.hidePopover();
        hidden = !hidden;
        render();
        trigger.focus({ preventScroll: true });
        break;
      case 'camera-move':
        menu.hidePopover();
        if (guide) {
          original = shared;
          guide.hidden = target.hidden = false;
          place();
        }
        target.focus({ preventScroll: true });
        break;
    }
  });

  function move(x, y) {
    change({ x: clamp(x, 1), y: clamp(y, 1) });
  }
  target.addEventListener('keydown', event => {
    const { x, y } = layout();
    const step = event.shiftKey ? 0.1 : 0.025;
    switch (event.key) {
      case 'ArrowLeft': move(x - step, y); break;
      case 'ArrowRight': move(x + step, y); break;
      case 'ArrowUp': move(x, y - step); break;
      case 'ArrowDown': move(x, y + step); break;
      case 'Escape':
        if (original) change(original);
        stopMoving();
        break;
      case 'Enter': case ' ': stopMoving(); break;
      case 'Tab': stopMoving(); return;
      default: return;
    }
    event.preventDefault();
  });
  target.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    event.preventDefault();
    target.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, ...layout() };
  });
  function applyDrag(event) {
    const { dx, dy } = bounds(screen, drag.size);
    move(drag.x + (event.clientX - drag.startX) / Math.max(1, dx),
      drag.y + (event.clientY - drag.startY) / Math.max(1, dy));
  }
  target.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    cancelAnimationFrame(pendingFrame);
    pendingFrame = requestAnimationFrame(() => applyDrag(event));
  });
  target.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    applyDrag(event);
    stopMoving();
  });
  target.addEventListener('lostpointercapture', stopMoving);
  guide?.addEventListener('click', event => {
    if (event.target !== guide) return;
    const { left, top, diameter, dx, dy } = bounds(null, shared.size);
    move((event.clientX - left - diameter / 2) / dx, (event.clientY - top - diameter / 2) / dy);
    stopMoving();
  });
  window.addEventListener('resize', () => { place(); placeMenu(); });
  if (screen) {
    new ResizeObserver(place).observe(screen);
    screen.addEventListener('resize', place);
    document.addEventListener('fullscreenchange', place);
  }

  return {
    update(available, next = DEFAULT_CAMERA_LAYOUT) {
      shared = next;
      trigger.hidden = !available;
      if (!available) {
        if (menu.matches(':popover-open')) menu.hidePopover();
        stopMoving();
      }
      render();
    },
    reset() {
      overrides = {};
      hidden = false;
    },
  };
}
