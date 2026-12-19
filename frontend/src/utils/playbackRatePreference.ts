/**
 * The listener's chosen playback speed, kept across tracks and reloads.
 * Speed is a preference of the person, not of a track, so it lives in
 * localStorage like the rail width does; storage errors fall back to 1x.
 */
export const PLAYBACK_RATE_STORAGE_KEY = 'studio-playback-rate';
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export const DEFAULT_PLAYBACK_RATE = 1;

/** Snaps any number to the nearest offered speed. */
export function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return DEFAULT_PLAYBACK_RATE;
  return PLAYBACK_RATES.reduce((best, option) => (
    Math.abs(option - rate) < Math.abs(best - rate) ? option : best
  ), DEFAULT_PLAYBACK_RATE as number);
}

export function getPlaybackRatePreference(): number {
  try {
    const stored = localStorage.getItem(PLAYBACK_RATE_STORAGE_KEY);
    return stored == null ? DEFAULT_PLAYBACK_RATE : clampPlaybackRate(Number(stored));
  } catch {
    return DEFAULT_PLAYBACK_RATE;
  }
}

export function setPlaybackRatePreference(rate: number): void {
  try {
    localStorage.setItem(PLAYBACK_RATE_STORAGE_KEY, String(clampPlaybackRate(rate)));
  } catch {
    // ignore storage errors
  }
}

/** Label for a speed, e.g. "1.25×". */
export function formatPlaybackRate(rate: number): string {
  return `${rate}×`;
}
