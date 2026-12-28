import { applyTranslations } from '../i18n.mjs';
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

function placeCamera(frame, target, { x, y, shape, size }, screen = null) {
  if (frame.hidden) return;
  const { left, top, diameter, dx, dy } = bounds(screen, size);
  target.dataset.shape = shape;
  target.dataset.size = size;
  Object.assign(frame.style, {
    left: Math.round(left + x * dx) + 'px', top: Math.round(top + y * dy) + 'px',
    width: diameter + 'px', height: diameter + 'px',
  });
}

// Viewers only render the presenter's layout. A resize changes the available
// area without changing the position chosen by the presenter.
export function mountCameraView(screen, frame, camera) {
  let layout = DEFAULT_CAMERA_LAYOUT;
  const place = () => placeCamera(frame, camera, layout, screen);
  new ResizeObserver(place).observe(screen);
  screen.addEventListener('resize', place);
  document.addEventListener('fullscreenchange', place);
  window.addEventListener('resize', place);
  return {
    update(available, next = DEFAULT_CAMERA_LAYOUT) {
      layout = next;
      frame.hidden = !available;
      place();
    },
  };
}

function createMenu() {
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
  applyTranslations(menu);
  document.body.append(menu);
  return menu;
}

/** The presenter moves a temporary guide instead of sharing a second camera image. */
export function mountCameraControls({ onChange }) {
  const trigger = el('camera-settings');
  const menu = createMenu();
  const guide = el('camera-placement');
  const target = el('camera-position');
  let layout = DEFAULT_CAMERA_LAYOUT;
  let drag, original, pendingFrame;

  function place() {
    if (target.hidden) return;
    placeCamera(target, target, layout);
    guide.classList.toggle('hint-below', layout.y < 0.5);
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
    const { shape, size } = layout;
    for (const button of menu.querySelectorAll('[data-shape], [data-size]')) {
      button.setAttribute('aria-pressed', String(button.dataset.shape === shape || button.dataset.size === size));
    }
    place();
  }

  function change(patch) {
    onChange({ ...layout, ...patch });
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
      case 'camera-move':
        menu.hidePopover();
        original = layout;
        guide.hidden = target.hidden = false;
        place();
        target.focus({ preventScroll: true });
        break;
    }
  });

  function move(x, y) {
    change({ x: clamp(x, 1), y: clamp(y, 1) });
  }
  target.addEventListener('keydown', event => {
    const { x, y } = layout;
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
    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, ...layout };
  });
  function applyDrag(event) {
    const { dx, dy } = bounds(null, drag.size);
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
  guide.addEventListener('click', event => {
    if (event.target !== guide) return;
    const { left, top, diameter, dx, dy } = bounds(null, layout.size);
    move((event.clientX - left - diameter / 2) / dx, (event.clientY - top - diameter / 2) / dy);
    stopMoving();
  });
  window.addEventListener('resize', () => { place(); placeMenu(); });
  return {
    update(available, next = DEFAULT_CAMERA_LAYOUT) {
      layout = next;
      trigger.hidden = !available;
      if (!available) {
        if (menu.matches(':popover-open')) menu.hidePopover();
        stopMoving();
      }
      render();
    },
  };
}
