// Cast paints still saving for a chapter whose Cast view has closed. Anything
// that reads that chapter, or writes its text, waits for them, but not for ever.
const LIMIT_MS = 10_000;
const saving = new Map<string, Promise<unknown>>();
let openChapter: string | null = null;

export function leftSaving(chapterId: string, done: Promise<unknown>): void {
  const all: Promise<unknown> = Promise.allSettled([saving.get(chapterId), done]).then(() => {
    if (saving.get(chapterId) === all) saving.delete(chapterId);
  });
  saving.set(chapterId, all);
}

/**
 * Calls `run` once, when the chapter's paints are saved, after the limit, or at
 * once if the page is closing, so nothing typed is left unsent. Null when there
 * is nothing to wait for: the caller goes ahead itself and keeps its timing.
 */
export function afterPaints<T>(chapterId: string, run: (closing: boolean) => T | Promise<T>) {
  const paints = saving.get(chapterId);
  if (!paints) return null;
  let drop = () => {};
  const done = new Promise<T>((resolve, reject) => {
    let over = false;
    const go = (closing: boolean) => {
      if (over) return;
      drop();
      try { resolve(run(closing)); } catch (error) { reject(error); }
    };
    const onPageHide = () => go(true);
    const timer = setTimeout(() => {
      // Later readers need not wait for a save that does not answer.
      if (saving.get(chapterId) === paints) saving.delete(chapterId);
      go(false);
    }, LIMIT_MS);
    drop = () => {
      over = true;
      clearTimeout(timer);
      window.removeEventListener('pagehide', onPageHide);
    };
    window.addEventListener('pagehide', onPageHide);
    void paints.then(() => go(false));
  });
  return { done, drop: () => drop() };
}

export const paintsSaving = (chapterId: string) => afterPaints(chapterId, () => undefined)?.done;

export const setOpenChapter = (chapterId: string | null) => { openChapter = chapterId; };
export const isOpenChapter = (chapterId: string) => openChapter === chapterId;
