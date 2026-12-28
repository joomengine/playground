const clamp = (value, max = 1) => Math.max(0, Math.min(max, value));
const sizes = { small: 0.74, medium: 1, large: 1.28 };

// Keep the camera clear of the Live toolbar. Fractions preserve placement
// through resizes, zoom and changes to the size of the camera.
function bounds(size) {
  const { clientWidth: w, clientHeight: h } = document.documentElement;
  const stageHeight = Math.max(0, h - 62);
  const side = Math.round(Math.min(w * 0.36, Math.max(0, h - 94),
    Math.max(112, Math.min(210, w * 0.109, stageHeight * 0.28)) * sizes[size]));
  return { side, dx: Math.max(1, w - side - 32), dy: Math.max(1, h - side - 94) };
}

function initialLayout(opacity) {
  // The preview starts 21% down the stage below its 62px header. Convert
  // to full-viewport coordinates so the presenter can still drag above it.
  const { dy } = bounds('medium');
  const y = clamp((62 + (dy - 62) * 0.21) / dy);
  return { shape: 'round', size: 'medium', opacity, x: 1, y };
}

export function mountCameraControls() {
  const el = id => document.getElementById('camera-' + id);
  const camera = el('position');
  const menu = el('menu');
  const opacity = el('opacity');
  const placement = el('placement');
  const choices = menu.querySelectorAll('[data-shape], [data-size]');
  let layout, drag, original, suppressClick;

  function position() {
    if (camera.hidden) return;
    const { side, dx, dy } = bounds(layout.size);
    const left = 16 + layout.x * dx;
    const top = 16 + layout.y * dy;
    Object.assign(camera.style, { width: side + 'px', height: side + 'px', left: left + 'px', top: top + 'px' });
    if (menu.hidden) return;
    const { clientWidth: w, clientHeight: h } = document.documentElement;
    const { offsetWidth: mw, offsetHeight: mh } = menu;
    const x = left > mw + 18 ? left - mw - 12 : left + side + 12;
    const y = w < mw + side + 42 ? top + side + 8 : top;
    menu.style.left = 8 + clamp(x - 8, w - mw - 16) + 'px';
    menu.style.top = 8 + clamp(y - 8, h - mh - 81) + 'px';
  }

  function render() {
    camera.dataset.shape = layout.shape;
    camera.dataset.size = layout.size;
    camera.style.opacity = layout.opacity / 100;
    for (const button of choices) {
      const selected = button.dataset.shape === layout.shape || button.dataset.size === layout.size;
      button.setAttribute('aria-pressed', String(selected));
    }
    opacity.value = String(layout.opacity);
    menu.querySelector('output').value = layout.opacity + '%';
    position();
  }

  function closeMenu(focus = false) {
    menu.hidden = true;
    camera.setAttribute('aria-expanded', 'false');
    if (focus) camera.focus({ preventScroll: true });
  }

  function endMove(cancel = false) {
    if (cancel && original) Object.assign(layout, original);
    if (drag && camera.hasPointerCapture(drag.id)) camera.releasePointerCapture(drag.id);
    drag = original = null;
    placement.hidden = true;
    camera.classList.remove('dragging');
    if (cancel) position();
  }

  function move(x, y) {
    layout.x = clamp(x);
    layout.y = clamp(y);
    position();
  }

  camera.addEventListener('click', event => {
    if (suppressClick && event.detail) return;
    if (original) return endMove();
    if (!menu.hidden) return closeMenu();
    menu.hidden = false;
    camera.setAttribute('aria-expanded', 'true');
    position();
    if (!event.detail) menu.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  });
  menu.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.id === 'camera-close') return closeMenu(true);
    if (button.id === 'camera-move') {
      closeMenu(true);
      original = { x: layout.x, y: layout.y };
      placement.hidden = false;
      return;
    }
    if (button.dataset.shape) layout.shape = button.dataset.shape;
    if (button.dataset.size) layout.size = button.dataset.size;
    if (button.id === 'camera-reset') layout = initialLayout(100);
    render();
  });
  opacity.addEventListener('input', () => {
    layout.opacity = opacity.valueAsNumber;
    render();
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !menu.contains(event.target) && !camera.contains(event.target)) closeMenu();
  }, true);
  window.addEventListener('blur', () => closeMenu());
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || (menu.hidden && !original)) return;
    event.preventDefault();
    closeMenu(true);
    endMove(true);
  });
  camera.addEventListener('keydown', event => {
    const { x, y } = layout;
    const step = event.shiftKey ? 0.1 : 0.025;
    switch (event.key) {
      case 'ArrowLeft': move(x - step, y); break;
      case 'ArrowRight': move(x + step, y); break;
      case 'ArrowUp': move(x, y - step); break;
      case 'ArrowDown': move(x, y + step); break;
      case 'Tab': endMove(); return;
      default: return;
    }
    event.preventDefault();
  });
  placement.addEventListener('click', event => {
    const { side, dx, dy } = bounds(layout.size);
    move((event.clientX - 16 - side / 2) / dx, (event.clientY - 16 - side / 2) / dy);
    endMove();
  });

  // Capture the pointer over the Joomla iframe. A tap opens settings, while
  // a drag moves the real video and consumes the following synthetic click.
  camera.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    camera.setPointerCapture(event.pointerId);
    suppressClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: { x: layout.x, y: layout.y } };
  });
  function dragCamera(event) {
    if (drag?.id !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (!suppressClick) {
      if (Math.hypot(x, y) < 6) return;
      suppressClick = true;
      original ??= drag.start;
      closeMenu();
      camera.classList.add('dragging');
    }
    const { dx, dy } = bounds(layout.size);
    move(drag.start.x + x / dx, drag.start.y + y / dy);
  }
  camera.addEventListener('pointermove', dragCamera);
  camera.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    dragCamera(event);
    if (suppressClick) endMove();
    else drag = null;
  });
  camera.addEventListener('lostpointercapture', event => {
    if (drag?.id === event.pointerId) endMove(true);
  });
  window.addEventListener('resize', position);
  new ResizeObserver(position).observe(menu);

  return {
    update(visible, active) {
      if (!active) layout = null;
      if (!visible) {
        camera.hidden = true;
        closeMenu();
        endMove();
        return;
      }
      // A new presentation starts slightly translucent. Reset restores full opacity.
      layout ??= initialLayout(85);
      camera.hidden = false;
      render();
    },
  };
}
