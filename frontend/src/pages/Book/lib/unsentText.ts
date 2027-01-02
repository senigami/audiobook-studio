import { askBeforeClosing } from '@/utils/paintsLeftSaving';
import { dismissToastByKey, emitToast } from '@/utils/toast';

/**
 * Chapter text that was typed but is not known to be saved, kept in the browser
 * until it is. It is offered when the chapter opens again, so closing the tab,
 * the Back button or a stopped Studio loses nothing.
 */
export interface UnsentText {
  text: string;
  /** The revision the edit started from. */
  base: string | null;
  /** Texts sent without an answer: the server may hold any of them. */
  sent: string[];
  /** The person cancelled the save of this very text, so it is not sent by itself. */
  declined?: boolean;
  /** Shown as an offer once, so it only ever comes back when the person asks. */
  offered?: boolean;
}

const RETRY_MS = 2000;
// An offer nobody answered has its own slot, so words typed after it never replace it.
const keyFor = (chapterId: string, offer = false) => `studio-unsent-${offer ? 'offer' : 'text'}:${chapterId}`;
// Held here when the browser's storage is full or blocked.
const kept = new Map<string, UnsentText>();
const abandoned = new Set<string>();

export function keepUnsent(chapterId: string, unsent: UnsentText, offer = false): void {
  const key = keyFor(chapterId, offer);
  kept.delete(key);
  try {
    window.localStorage.setItem(key, JSON.stringify(unsent));
  } catch {
    // A copy in memory still covers everything but closing the page.
    kept.set(key, unsent);
  }
}

export function unsentFor(chapterId: string, offer = false): UnsentText | null {
  const key = keyFor(chapterId, offer);
  const held = kept.get(key);
  if (held) return held;
  try {
    const stored = JSON.parse(window.localStorage.getItem(key) ?? 'null') as UnsentText | null;
    return stored && typeof stored.text === 'string' && Array.isArray(stored.sent) ? stored : null;
  } catch {
    return null;
  }
}

export function dropUnsent(chapterId: string, offer = false): void {
  const key = keyFor(chapterId, offer);
  kept.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing could be stored either.
  }
}

/** The person chose to lose this chapter's edits: leaving it next keeps nothing. */
export const abandonUnsent = (chapterId: string) => { abandoned.add(chapterId); };
export const takeAbandoned = (chapterId: string) => abandoned.delete(chapterId);

interface Sending { stopped: boolean; wake: () => void; done: Promise<void> }
const sending = new Map<string, Sending>();

/**
 * Sends a left chapter's text, again every 2 seconds while Studio does not
 * answer. `send` rejects with a status when the server refused the text; it then
 * stays kept, and `onRefused` says so.
 */
export function sendUntilSaved(chapterId: string, title: string, send: () => Promise<void>, onRefused: (error: unknown) => void): void {
  const key = `unsent-${chapterId}`;
  const entry: Sending = { stopped: false, wake: () => undefined, done: Promise.resolve() };
  const stopAsking = askBeforeClosing();
  const run = async () => {
    let told = false;
    while (!entry.stopped) {
      try {
        await send();
        // A newer edit may have been kept meanwhile by the reopened chapter.
        if (!entry.stopped) dropUnsent(chapterId);
        if (told) emitToast(`Saved your last edits to ${title || 'the chapter'}.`);
        break;
      } catch (error) {
        const status = (error as { status?: number } | null)?.status ?? 0;
        if (status === 404) { dropUnsent(chapterId); dropUnsent(chapterId, true); break; }
        if (status >= 400 && status < 500) { if (!entry.stopped) onRefused(error); break; }
        console.error('Failed to save chapter text on leave', error);
        if (entry.stopped) break;
        if (!told) emitToast(`Your last edits to ${title || 'a chapter'} are waiting for Studio.`, undefined, { key, ms: 10_000 });
        told = true;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, RETRY_MS);
          entry.wake = () => { clearTimeout(timer); resolve(); };
        });
      }
    }
    if (told) dismissToastByKey(key);
    stopAsking();
    if (sending.get(chapterId) === entry) sending.delete(chapterId);
  };
  sending.set(chapterId, entry);
  entry.done = run();
}

/** The chapter is open again and takes its text over. Undefined when nothing was being sent. */
export function stopSending(chapterId: string): Promise<void> | undefined {
  const entry = sending.get(chapterId);
  if (!entry) return undefined;
  entry.stopped = true;
  entry.wake();
  return entry.done;
}
