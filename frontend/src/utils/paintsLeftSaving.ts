// Cast paints still saving for a chapter whose Cast view has closed. Anything
// that reads that chapter, or writes its text, waits for them.
const saving = new Map<string, Promise<unknown>>();
let openChapter: string | null = null;

export function leftSaving(chapterId: string, done: Promise<unknown>): void {
  const all: Promise<unknown> = Promise.allSettled([saving.get(chapterId), done]).then(() => {
    if (saving.get(chapterId) === all) saving.delete(chapterId);
  });
  saving.set(chapterId, all);
}

/** Undefined when there is nothing to wait for, so callers keep their timing. */
export const paintsSaving = (chapterId: string) => saving.get(chapterId);

export const setOpenChapter = (chapterId: string | null) => { openChapter = chapterId; };
export const isOpenChapter = (chapterId: string) => openChapter === chapterId;
