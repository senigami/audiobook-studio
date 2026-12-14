/** Zoom preset data for the mock tape controls (kept out of the component file for fast refresh). */

// ---------------------------------------------------------------------------
// Zoom presets

export const ZOOM_PRESETS = [120, 60, 30, 15, 8] as const;
export type ZoomPreset = (typeof ZOOM_PRESETS)[number];

/**
 * Step through zoom presets.
 * 'out' → more seconds visible (larger index, wider window).
 * 'in'  → fewer seconds visible (smaller index, tighter window).
 */
export function snapZoom(current: ZoomPreset, direction: 'in' | 'out'): ZoomPreset {
  const idx = ZOOM_PRESETS.indexOf(current);
  if (direction === 'out') return ZOOM_PRESETS[Math.min(idx + 1, ZOOM_PRESETS.length - 1)];
  return ZOOM_PRESETS[Math.max(idx - 1, 0)];
}
