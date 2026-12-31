export const BOOK_STAGES = ['book', 'contents', 'cast', 'pronunciation', 'publish', 'backups'] as const;

export type BookStage = (typeof BOOK_STAGES)[number];

/** The stages the book toolbar's segmented control shows, in order. Backups lives in the More menu. */
export const TOOLBAR_STAGES = ['book', 'contents', 'cast', 'pronunciation', 'publish'] as const satisfies readonly BookStage[];

export const BOOK_STAGE_LABELS: Record<BookStage, string> = {
  book: 'Book',
  contents: 'Contents',
  cast: 'Cast',
  pronunciation: 'Pronunciation',
  publish: 'Publish',
  backups: 'Backups',
};

export function isToolbarStage(stage: BookStage): boolean {
  return (TOOLBAR_STAGES as readonly BookStage[]).includes(stage);
}

/** Stage ids that were renamed; old routes and stored choices map to the new id. */
const LEGACY_STAGE_ALIASES: Record<string, BookStage> = {
  lexicon: 'pronunciation',
};

export function isBookStage(value: string | undefined): value is BookStage {
  return BOOK_STAGES.includes(value as BookStage);
}

/** The current stage id for a renamed one (`lexicon` -> `pronunciation`), else undefined. */
export function resolveLegacyStage(value: string | undefined): BookStage | undefined {
  return value ? LEGACY_STAGE_ALIASES[value] : undefined;
}

export function getBookStageStorageKey(bookId: string): string {
  return `studio.book.${bookId}.lastStage`;
}

export function getLastStage(bookId: string): BookStage {
  if (typeof window === 'undefined') {
    return 'book';
  }

  try {
    const stored = window.localStorage.getItem(getBookStageStorageKey(bookId));
    const storedStage = stored ?? undefined;
    if (isBookStage(storedStage)) {
      return storedStage;
    }

    return resolveLegacyStage(storedStage) ?? 'book';
  } catch {
    return 'book';
  }
}

export function setLastStage(bookId: string, stage: BookStage): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(getBookStageStorageKey(bookId), stage);
  } catch {
    // Ignore storage errors; the route itself remains authoritative.
  }
}

/** Storage key for the last-opened chapter within a book (used to restore the workspace). */
export function getLastChapterStorageKey(bookId: string): string {
  return `studio.book.${bookId}.lastChapter`;
}

export function getLastChapter(bookId: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    return window.localStorage.getItem(getLastChapterStorageKey(bookId)) ?? null;
  } catch {
    return null;
  }
}

/** Forget a deleted chapter, so nothing reopens it. */
export function clearLastChapter(bookId: string, chapterId: string): void {
  if (getLastChapter(bookId) !== chapterId) return;
  try {
    window.localStorage.removeItem(getLastChapterStorageKey(bookId));
  } catch {
    // Ignore storage errors.
  }
}

export function setLastChapter(bookId: string, chapterId: string): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(getLastChapterStorageKey(bookId), chapterId);
  } catch {
    // Ignore storage errors.
  }
}
