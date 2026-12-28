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

function createMenu(viewer) {
  const menu = document.createElement('div');
  menu.id = 'camera-menu';
  menu.popover = 'manual';
  menu.setAttribute('role', 'group');
  menu.dataset.i18nAriaLabel = 'live.cameraSettings';
  function add(parent, tag, key) {
    const element = document.createElement(tag);
    if (key) element.dataset.i18n = 'live.' + key;
    if (tag === 'button') element.type = 'button';
    parent.append(element);
    return element;
  }
  function choices(property, key, values) {
    const group = add(menu, 'fieldset');
    add(group, 'legend', key);
    const row = add(group, 'div');
    for (const value of values) add(row, 'button', value).dataset[property] = value;
  }
  const heading = add(menu, 'div');
  add(heading, 'strong', 'cameraSettings');
  const close = add(heading, 'button');
  close.id = 'camera-close';
  close.dataset.i18nAriaLabel = 'a11y.closeDialog';
  close.textContent = '×';
  choices('shape', 'cameraShape', ['round', 'square']);
  choices('size', 'cameraSize', ['small', 'medium', 'large']);
  const label = add(menu, 'label');
  label.htmlFor = 'camera-opacity';
  add(label, 'span', 'opacity');
  const percent = add(label, 'output');
  const opacity = add(menu, 'input');
  Object.assign(opacity, { type: 'range', min: '10', max: '100', step: '5', id: 'camera-opacity' });
  percent.htmlFor.add(opacity.id);
  add(menu, 'button', 'moveCamera').id = 'camera-move';
  add(menu, 'button', viewer ? 'followPresenter' : 'resetLayout').id = 'camera-reset';
  if (!viewer) {
    const allow = add(menu, 'button', 'allowViewerAdjustments');
    allow.id = 'camera-allow';
    allow.setAttribute('role', 'switch');
  }
  applyTranslations(menu);
  document.body.append(menu);
  return menu;
}

// Position the menu beside the camera. A detached self-view has its own
// coordinate system and can even be on a different display.
function positionMenu(menu, trigger) {
  if (!trigger || !menu.matches(':popover-open')) return;
  const win = trigger.ownerDocument.defaultView;
  const rect = trigger.getBoundingClientRect();
  const left = rect.left + win.screenX - window.screenX;
  const top = rect.top + win.screenY - window.screenY;
  const x = left > menu.offsetWidth + 20 ? left - menu.offsetWidth - 12 : left + rect.width + 12;
  const y = innerWidth < menu.offsetWidth + rect.width + 36 ? top + rect.height + 8 : top;
  menu.style.left = 8 + clamp(x - 8, innerWidth - menu.offsetWidth - 16) + 'px';
  menu.style.top = 8 + clamp(y - 8, innerHeight - menu.offsetHeight - 16) + 'px';
}

/** The presenter sends a layout. A viewer can override individual properties
 * locally only while permission is enabled. No viewer commands travel back. */
export function mountCameraControls({ screen, frame, camera, onChange, onInteract }) {
  const viewer = Boolean(screen);
  const menu = createMenu(viewer);
  const opacity = el('camera-opacity');
  const allow = el('camera-allow');
  const guide = el('camera-placement');
  const target = viewer ? frame : el('camera-position');
  let trigger, available = false, shared = DEFAULT_CAMERA_LAYOUT, overrides = {};
  let drag, original, pendingFrame;
  const layout = () => ({ ...shared, ...overrides });
  const canEdit = () => available && (!viewer || shared.allowViewerAdjustments);

  function place() {
    const current = layout();
    placeCamera(target, viewer ? camera : target, current, screen);
    if (!guide.hidden) guide.classList.toggle('hint-below', current.y < 0.5);
  }

  function render() {
    const current = layout();
    if (viewer) {
      frame.hidden = !available;
      frame.disabled = !canEdit();
      frame.dataset.i18nAriaLabel = canEdit() ? 'live.cameraAction' : 'live.camera';
      frame.setAttribute('aria-label', t(frame.dataset.i18nAriaLabel));
      camera.style.opacity = current.opacity / 100;
    }
    for (const button of menu.querySelectorAll('[data-shape], [data-size]')) {
      button.setAttribute('aria-pressed', String(button.dataset.shape === current.shape || button.dataset.size === current.size));
    }
    opacity.value = String(current.opacity);
    menu.querySelector('output').value = current.opacity + '%';
    allow?.setAttribute('aria-checked', String(shared.allowViewerAdjustments));
    place();
  }

  function change(patch) {
    if (!canEdit()) return;
    if (viewer) {
      Object.assign(overrides, patch);
      render();
    } else onChange({ ...shared, ...patch });
  }

  function hideMenu(restoreFocus = false) {
    if (!menu.matches(':popover-open')) return;
    menu.hidePopover();
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  }

  function stopMoving() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = drag = original = null;
    guide.hidden = true;
    if (!viewer) target.hidden = true;
  }

  function startMoving() {
    hideMenu();
    original = viewer ? { ...overrides } : shared;
    guide.hidden = target.hidden = false;
    place();
  }

  function toggleMenu(event) {
    if (!canEdit()) return;
    if (menu.matches(':popover-open')) return hideMenu();
    onInteract?.();
    stopMoving();
    menu.showPopover();
    trigger.setAttribute('aria-expanded', 'true');
    positionMenu(menu, trigger);
    if (!event.detail) menu.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  }

  document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target) && !trigger?.contains(event.target)) hideMenu();
  }, true);
  function escape(event) {
    if (event.key !== 'Escape') return;
    if (menu.matches(':popover-open')) {
      event.preventDefault();
      hideMenu(true);
    } else if (original) {
      event.preventDefault();
      if (viewer) { overrides = original; render(); }
      else change(original);
      stopMoving();
    }
  }
  document.addEventListener('keydown', escape);
  opacity.addEventListener('input', () => change({ opacity: opacity.valueAsNumber }));
  menu.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || !canEdit()) return;
    const { shape, size } = button.dataset;
    if (shape) return change({ shape });
    if (size) return change({ size });
    switch (button.id) {
      case 'camera-close': return hideMenu(true);
      case 'camera-allow':
        if (!viewer) change({ allowViewerAdjustments: !shared.allowViewerAdjustments });
        break;
      case 'camera-reset':
        if (!viewer) return change({ ...DEFAULT_CAMERA_LAYOUT, allowViewerAdjustments: shared.allowViewerAdjustments });
        overrides = {};
        render();
        break;
      case 'camera-move':
        startMoving();
        target.focus({ preventScroll: true });
        break;
    }
  });

  function move(x, y) {
    change({ x: clamp(x, 1), y: clamp(y, 1) });
  }

  // Pointer capture keeps the same drag alive outside the video. Treat small
  // movements as a tap and suppress the synthetic click following a real drag.
  function bind(control, opensMenu) {
    let moved = false;
    control.addEventListener('click', event => {
      if (!opensMenu || !canEdit() || (moved && event.detail)) return;
      if (original) return stopMoving();
      toggleMenu(event);
    });
    control.addEventListener('keydown', event => {
      if (!canEdit()) return;
      const { x, y } = layout();
      const step = event.shiftKey ? 0.1 : 0.025;
      switch (event.key) {
        case 'ArrowLeft': move(x - step, y); break;
        case 'ArrowRight': move(x + step, y); break;
        case 'ArrowUp': move(x, y - step); break;
        case 'ArrowDown': move(x, y + step); break;
        case 'Enter': case ' ':
          if (!original) return;
          stopMoving();
          break;
        case 'Tab': stopMoving(); return;
        default: return;
      }
      event.preventDefault();
    });
    control.addEventListener('pointerdown', event => {
      if (!canEdit() || !event.isPrimary || event.button !== 0 || drag) return;
      control.setPointerCapture(event.pointerId);
      moved = false;
      drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, ...layout() };
    });
    function applyDrag(event) {
      if (!drag || !canEdit()) return;
      const { dx, dy } = bounds(screen, drag.size);
      move(drag.x + (event.clientX - drag.startX) / Math.max(1, dx),
        drag.y + (event.clientY - drag.startY) / Math.max(1, dy));
    }
    control.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      if (!moved) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
        moved = true;
        hideMenu();
        if (!viewer && !original) {
          onInteract?.();
          startMoving();
        }
      }
      cancelAnimationFrame(pendingFrame);
      pendingFrame = requestAnimationFrame(() => applyDrag(event));
    });
    control.addEventListener('pointerup', event => {
      if (drag?.id !== event.pointerId) return;
      if (moved) applyDrag(event);
      stopMoving();
    });
    control.addEventListener('lostpointercapture', event => {
      if (drag?.id === event.pointerId) stopMoving();
    });
  }

  guide.addEventListener('click', event => {
    if (event.target !== guide || !canEdit()) return;
    const { left, top, diameter, dx, dy } = bounds(screen, layout().size);
    move((event.clientX - left - diameter / 2) / Math.max(1, dx),
      (event.clientY - top - diameter / 2) / Math.max(1, dy));
    stopMoving();
  });
  bind(target, viewer);
  if (viewer) {
    trigger = frame;
    frame.setAttribute('aria-controls', menu.id);
    new ResizeObserver(place).observe(screen);
    screen.addEventListener('resize', place);
    document.addEventListener('fullscreenchange', () => { hideMenu(); place(); });
  }
  window.addEventListener('resize', () => { place(); positionMenu(menu, trigger); });
  return {
    attachPreview(control) {
      trigger = control;
      bind(control, true);
      control.ownerDocument.addEventListener('keydown', escape);
      return () => {
        hideMenu();
        stopMoving();
        trigger = null;
      };
    },
    update(enabled, next = DEFAULT_CAMERA_LAYOUT) {
      available = enabled;
      shared = next;
      if (!canEdit()) {
        hideMenu();
        stopMoving();
        if (!shared.allowViewerAdjustments) overrides = {};
      }
      render();
    },
  };
}
