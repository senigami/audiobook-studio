/**
 * The workspace tab a chapter was last worked on. Write is the default for a
 * chapter that has none recorded, so every chapter opens into Write first.
 */
export const DEFAULT_CHAPTER_TAB = 'write';

export function getChapterTabStorageKey(chapterId: string): string {
  return `studio.chapter.${chapterId}.lastTab`;
}

/**
 * The remembered tab, or Write. ``knownTabs`` lists the tabs that still exist:
 * a stored value outside it (a retired mode, a hand-edited key) falls back to
 * Write rather than to whichever tool happens to be first.
 */
export function getLastChapterTab(chapterId: string, knownTabs?: readonly string[]): string {
  if (typeof window === 'undefined') return DEFAULT_CHAPTER_TAB;
  try {
    const stored = window.localStorage.getItem(getChapterTabStorageKey(chapterId));
    if (!stored) return DEFAULT_CHAPTER_TAB;
    if (knownTabs && !knownTabs.includes(stored)) return DEFAULT_CHAPTER_TAB;
    return stored;
  } catch {
    return DEFAULT_CHAPTER_TAB;
  }
}

export function setLastChapterTab(chapterId: string, toolId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getChapterTabStorageKey(chapterId), toolId);
  } catch {
    // Ignore storage errors.
  }
}

/** Forget a deleted chapter's remembered tab so the key does not outlive it. */
export function clearLastChapterTab(chapterId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getChapterTabStorageKey(chapterId));
  } catch {
    // Ignore storage errors.
  }
}
