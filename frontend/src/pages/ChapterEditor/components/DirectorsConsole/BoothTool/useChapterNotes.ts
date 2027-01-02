import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type ChapterNote } from '@/api';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
import { deleteAnnotation, getAnnotations } from '@/store/annotations';

function reason(error: unknown, fallback: string): string {
  return error instanceof Error && error.message && error.message !== 'Request failed' ? error.message : fallback;
}

// Chapters whose browser notes are on their way to Studio: a second mount must not send them again.
const handingOver = new Set<string>();

/**
 * A chapter's listening notes, kept by Studio. Notes written before Studio
 * kept them lived in this browser's storage; they are handed over once, and a
 * note leaves the browser only after Studio has it.
 */
export function useChapterNotes(chapterId: string | null) {
  const [notes, setNotes] = useState<ChapterNote[]>([]);
  const [error, setError] = useState<string | null>(null);
  const chapterRef = useRef(chapterId);

  const refresh = useCallback(async (id: string) => {
    const loaded = await api.fetchChapterNotes(id);
    if (chapterRef.current === id) setNotes(loaded);
  }, []);

  useEffect(() => {
    chapterRef.current = chapterId;
    setNotes([]);
    setError(null);
    if (!chapterId) return;
    void (async () => {
      try {
        await refresh(chapterId);
        const local = getAnnotations(chapterId);
        if (local.length === 0 || handingOver.has(chapterId)) return;
        handingOver.add(chapterId);
        try {
          for (const old of local) {
            try {
              await api.addChapterNote(chapterId, { segment_id: old.segmentId, text: old.notes, position_seconds: null });
              deleteAnnotation(chapterId, old.segmentId);
            } catch {
              // Its line is gone or Studio refused it: it stays in the browser.
            }
          }
        } finally {
          handingOver.delete(chapterId);
        }
        await refresh(chapterId);
      } catch {
        if (chapterRef.current === chapterId) setError('The notes could not be loaded.');
      }
    })();
  }, [chapterId, refresh]);

  const run = useCallback(async (action: (id: string) => Promise<unknown>, fallback: string): Promise<boolean> => {
    const id = chapterRef.current;
    if (!id) return false;
    try {
      await action(id);
      await refresh(id);
      if (chapterRef.current === id) setError(null);
      return true;
    } catch (failure) {
      if (chapterRef.current === id) setError(reason(failure, fallback));
      return false;
    }
  }, [refresh]);

  const addNote = useCallback((segmentId: string, text: string, positionSeconds: number | null) => run(
    (id) => api.addChapterNote(id, { segment_id: segmentId, text, position_seconds: positionSeconds }),
    'The note could not be saved.',
  ), [run]);
  // Done goes through the app's undoable delete: the note leaves at once and is
  // deleted only when the Undo toast is gone, so Undo brings back the same note.
  const { hiddenIds, schedule } = usePendingDeletes();
  const doneNote = useCallback((noteId: string, message: string) => {
    const id = chapterRef.current;
    if (!id) return;
    schedule(noteId, {
      message,
      failureMessage: "Couldn't remove the note",
      run: async () => {
        await api.deleteChapterNote(id, noteId);
        setNotes((current) => current.filter((note) => note.id !== noteId));
      },
    });
  }, [schedule]);
  const shown = useMemo(() => notes.filter((note) => !hiddenIds.has(note.id)), [notes, hiddenIds]);
  const rerenderNote = useCallback((noteId: string) => run(
    (id) => api.rerenderChapterNote(id, noteId), 'That line could not be sent to render.',
  ), [run]);

  return { notes: shown, error, addNote, doneNote, rerenderNote };
}
