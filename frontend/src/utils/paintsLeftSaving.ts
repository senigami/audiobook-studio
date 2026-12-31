// Cast paints still saving for a chapter whose Cast view has closed. Loading its
// script waits for them, but not for ever. Text saves never do.
const LIMIT_MS = 10_000;
const saving = new Map<string, Promise<unknown>>();
let openChapter: string | null = null;

const askFirst = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  // Some browsers still ask only when this is set.
  event.returnValue = true;
};
let unsaved = 0;

/** The browser asks before closing or reloading the page until the returned function is called. */
export function askBeforeClosing(): () => void {
  if (unsaved === 0) window.addEventListener('beforeunload', askFirst);
  unsaved += 1;
  let asking = true;
  return () => {
    if (!asking) return;
    asking = false;
    unsaved -= 1;
    if (unsaved === 0) window.removeEventListener('beforeunload', askFirst);
  };
}

export function leftSaving(chapterId: string, done: Promise<unknown>): void {
  const stopAsking = askBeforeClosing();
  const all: Promise<unknown> = Promise.allSettled([saving.get(chapterId), done]).then(() => {
    stopAsking();
    if (saving.get(chapterId) === all) saving.delete(chapterId);
  });
  saving.set(chapterId, all);
}

/** Undefined when there is nothing to wait for, so callers keep their timing. */
export function paintsSaving(chapterId: string): Promise<void> | undefined {
  const paints = saving.get(chapterId);
  if (!paints) return undefined;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      // Later readers need not wait for a save that does not answer.
      if (saving.get(chapterId) === paints) saving.delete(chapterId);
      resolve();
    }, LIMIT_MS);
    void paints.then(() => { clearTimeout(timer); resolve(); });
  });
}

export const setOpenChapter = (chapterId: string | null) => { openChapter = chapterId; };
export const isOpenChapter = (chapterId: string) => openChapter === chapterId;
