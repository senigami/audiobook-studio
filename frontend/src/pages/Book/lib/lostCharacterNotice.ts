import { emitToast } from '@/utils/toast';
import type { ResyncPreviewData } from '@/pages/ChapterEditor/components/ResyncPreviewModal';

/**
 * Leaving Write while Play's question is open saves the words, which can drop
 * a line's character. These say so: at once when the app is still there, or
 * the next time the chapter opens when the tab was closed.
 */

interface Notice { message: string; detail: string }

const keyFor = (chapterId: string) => `studio-lost-character:${chapterId}`;
const shorten = (text: string) => (text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text);

function noticeFor(title: string, preview: ResyncPreviewData | null): Notice | null {
  const count = preview?.lost_assignments_count ?? 0;
  if (!preview || count === 0) return null;
  const line = preview.lost_assignments?.[0];
  const which = line
    ? `${line.character_name}: “${shorten(line.text)}”${count > 1 ? ` and ${count - 1} more` : ''}`
    : '';
  return {
    message: `Saved your words in ${title || 'the chapter'}. ${count === 1 ? '1 line' : `${count} lines`} lost ${count === 1 ? 'its' : 'their'} character.`,
    detail: `Set it again in Cast. ${which}`.trim(),
  };
}

const show = ({ message, detail }: Notice) => emitToast(message, { label: 'OK', onClick: () => undefined }, { tone: 'error', detail });

export function tellLostCharacter(title: string, preview: ResyncPreviewData | null): void {
  const notice = noticeFor(title, preview);
  if (notice) show(notice);
}

/** For a tab that is closing: nobody is there to read a message now. */
export function keepLostCharacter(chapterId: string, title: string, preview: ResyncPreviewData | null): void {
  const notice = noticeFor(title, preview);
  if (!notice) return;
  try {
    window.localStorage.setItem(keyFor(chapterId), JSON.stringify(notice));
  } catch {
    // Storage is full or blocked: the words are saved either way.
  }
}

/** The closing tab's save was refused, so nothing was dropped. */
export function forgetLostCharacter(chapterId: string): void {
  try {
    window.localStorage.removeItem(keyFor(chapterId));
  } catch {
    // Nothing could be stored either.
  }
}

export function showKeptLostCharacter(chapterId: string): void {
  try {
    const kept = window.localStorage.getItem(keyFor(chapterId));
    if (!kept) return;
    window.localStorage.removeItem(keyFor(chapterId));
    show(JSON.parse(kept) as Notice);
  } catch {
    // An unreadable note is dropped.
  }
}
