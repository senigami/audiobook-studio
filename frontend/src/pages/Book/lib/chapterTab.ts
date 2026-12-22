/**
 * The workspace tab a chapter was last worked on. Write is the default for a
 * chapter that has none recorded, so every chapter opens into Write first.
 */
export const DEFAULT_CHAPTER_TAB = 'write';

export function getChapterTabStorageKey(chapterId: string): string {
  return `studio.chapter.${chapterId}.lastTab`;
}

export function getLastChapterTab(chapterId: string): string {
  if (typeof window === 'undefined') return DEFAULT_CHAPTER_TAB;
  try {
    return window.localStorage.getItem(getChapterTabStorageKey(chapterId)) || DEFAULT_CHAPTER_TAB;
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
