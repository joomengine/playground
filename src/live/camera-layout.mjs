// Coordinates describe the fraction of available travel, so the inset stays
// inside its own viewport when the viewer's screen differs from the presenter's.
export const DEFAULT_CAMERA_LAYOUT = Object.freeze({
  shape: 'round', size: 'medium', x: 1, y: 1, opacity: 100, allowViewerAdjustments: false,
});

const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;
const geometryKeys = ['shape', 'size', 'x', 'y'];
const settingsKeys = ['opacity', 'allowViewerAdjustments'];
const layoutKeys = [...geometryKeys, ...settingsKeys];

/** Read a complete layout or one of the two independently validated channel messages. */
export function readCameraLayout(value, previous = DEFAULT_CAMERA_LAYOUT) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const count = Object.keys(value).length;
  const keys = [geometryKeys, settingsKeys, layoutKeys].find(group => group.length === count);
  if (!keys || !keys.every(key => Object.hasOwn(value, key))) return null;
  // Original presenters send only geometry. Start fully opaque and locked.
  const { shape, size, x, y, opacity, allowViewerAdjustments } = { ...previous, ...value };
  if (!['round', 'square'].includes(shape) || !['small', 'medium', 'large'].includes(size)
      || !fraction(x) || !fraction(y) || !Number.isInteger(opacity) || opacity < 10 || opacity > 100
      || typeof allowViewerAdjustments !== 'boolean') return null;
  return Object.freeze({ shape, size, x, y, opacity, allowViewerAdjustments });
}

export function sameCameraGeometry(a, b) {
  return a.shape === b.shape && a.size === b.size && a.x === b.x && a.y === b.y;
}

export function sameCameraSettings(a, b) {
  return a.opacity === b.opacity && a.allowViewerAdjustments === b.allowViewerAdjustments;
}

export function sameCameraLayout(a, b) {
  return sameCameraGeometry(a, b) && sameCameraSettings(a, b);
}
