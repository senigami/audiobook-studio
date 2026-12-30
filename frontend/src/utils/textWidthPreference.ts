/**
 * How wide the chapter text runs, 0 (the narrow reading column) to 100 (all
 * the room there is). A preference of the person, shared by every book and
 * editor mode, so it lives in localStorage; storage errors fall back to 50.
 */
export const TEXT_WIDTH_STORAGE_KEY = 'studio-text-width';
export const DEFAULT_TEXT_WIDTH = 50;

export function clampTextWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_TEXT_WIDTH;
  return Math.round(Math.min(100, Math.max(0, width)));
}

export function getTextWidthPreference(): number {
  try {
    const stored = localStorage.getItem(TEXT_WIDTH_STORAGE_KEY);
    return stored ? clampTextWidth(Number(stored)) : DEFAULT_TEXT_WIDTH;
  } catch {
    return DEFAULT_TEXT_WIDTH;
  }
}

export function setTextWidthPreference(width: number): void {
  try {
    localStorage.setItem(TEXT_WIDTH_STORAGE_KEY, String(clampTextWidth(width)));
  } catch {
    // ignore storage errors
  }
}
