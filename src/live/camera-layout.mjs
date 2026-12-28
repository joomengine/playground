// Coordinates describe the fraction of available travel, so the inset stays
// inside its own viewport when the viewer's screen differs from the presenter's.
export const DEFAULT_CAMERA_LAYOUT = Object.freeze({ shape: 'round', size: 'medium', x: 1, y: 1 });

const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;

/** Allow only a complete, bounded camera layout from the UI or a remote peer. */
export function readCameraLayout(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 4) return null;
  const { shape, size, x, y } = value;
  if (!['round', 'square'].includes(shape) || !['small', 'medium', 'large'].includes(size)
      || !fraction(x) || !fraction(y)) return null;
  return Object.freeze({ shape, size, x, y });
}

export function sameCameraLayout(a, b) {
  return a.shape === b.shape && a.size === b.size && a.x === b.x && a.y === b.y;
}
