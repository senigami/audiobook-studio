import { paintsSaving } from '@/utils/paintsLeftSaving';
import { api } from '@/api';
import { emitToast } from '@/utils/toast';

/**
 * Leaving Write while Play is still asking saves the words, which can drop a
 * line's character. These say so from what the save really did: at once when
 * the app is still there, or the next time the chapter opens when the tab was
 * closed.
 */

export interface VoicedLine { id: string; text: string; character: string }

interface Note { title: string; sentText: string; voiced: VoicedLine[] }

const keyFor = (chapterId: string) => `studio-lost-character:${chapterId}`;
const shorten = (text: string) => (text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text);
const sameText = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

export async function voicedLines(chapterId: string): Promise<VoicedLine[]> {
  const painting = paintsSaving(chapterId);
  if (painting) await painting;
  const segments = await api.fetchSegments(chapterId);
  return segments
    .filter((segment) => segment.character_id)
    .map((segment) => ({ id: segment.id, text: segment.text_content.trim(), character: segment.character_name || 'Unknown' }));
}

/** A save keeps a line's id when it keeps the line, so a missing id is a lost line. */
async function missingFrom(chapterId: string, before: VoicedLine[]): Promise<VoicedLine[]> {
  if (before.length === 0) return [];
  const kept = new Set((await api.fetchSegments(chapterId)).map((segment) => segment.id));
  return before.filter((line) => !kept.has(line.id));
}

function show(title: string, count: number, line: VoicedLine | undefined, saved: boolean) {
  const lines = `${count === 1 ? '1 line' : `${count} lines`}`;
  const lost = `lost ${count === 1 ? 'its' : 'their'} character.`;
  const which = line ? ` ${line.character}: “${shorten(line.text)}”${count > 1 ? ` and ${count - 1} more` : ''}` : '';
  emitToast(
    saved ? `Saved your words in ${title || 'the chapter'}. ${lines} ${lost}` : `${lines} in ${title || 'the chapter'} ${lost}`,
    { label: 'OK', onClick: () => undefined },
    { tone: 'error', detail: `Set it again in Cast.${which}` },
  );
}

/** `count` is what the save reported; `before` only names the line. */
export async function tellLostCharacter(chapterId: string, title: string, count: number, before: VoicedLine[] | null): Promise<void> {
  if (count === 0) return;
  const lost = await missingFrom(chapterId, before ?? []).catch(() => []);
  show(title, count, lost[0], true);
}

/** For a tab that is closing: nobody is there to read a message, or the save's answer. */
export function keepLostCharacter(chapterId: string, note: Note): void {
  if (note.voiced.length === 0) return;
  try {
    window.localStorage.setItem(keyFor(chapterId), JSON.stringify(note));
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

export async function showKeptLostCharacter(chapterId: string, storedText: string): Promise<void> {
  try {
    const kept = window.localStorage.getItem(keyFor(chapterId));
    if (!kept) return;
    window.localStorage.removeItem(keyFor(chapterId));
    const note = JSON.parse(kept) as Note;
    const lost = await missingFrom(chapterId, note.voiced);
    // A refused save, or a later edit elsewhere, leaves other text: claim no save then.
    if (lost.length > 0) show(note.title, lost.length, lost[0], sameText(note.sentText, storedText));
  } catch {
    // An unreadable note is dropped.
  }
}
