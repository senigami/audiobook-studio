import { useCallback, useEffect, useRef } from 'react';
import { api } from '@/api';
import { emitToast } from '@/utils/toast';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import type { ChapterVisit, SavedValues } from '@/hooks/chapter/useChapterLoader';

/** What persistence needs from the loader. */
export interface ChapterLoaderLink {
  loadChapter: (source?: string) => Promise<unknown>;
  loadServerCopy: () => Promise<void>;
  chapterVisit: ChapterVisit;
  markSaved: (saved: SavedValues) => void;
  getTextBaseRevision: () => string | null;
}

/** Says a text save was refused as stale and offers the server copy. */
export function emitChapterConflictToast(onLoadServerCopy: () => void) {
  emitToast(
    'This chapter changed somewhere else',
    { label: 'Load server copy', onClick: onLoadServerCopy },
    { tone: 'error', detail: 'Your edits are still here and are not saved.' },
  );
}

const normalized = (value: string | null | undefined) => (value || '').replace(/\r\n/g, '\n');
const isConflict = (error: unknown) => (error as { status?: number } | null)?.status === 409;

export const useChapterPersistence = (
  state: ChapterEditorState,
  chapterId: string,
  loader: ChapterLoaderLink
) => {
  const { loadChapter, loadServerCopy, chapterVisit, markSaved, getTextBaseRevision } = loader;
  const {
    chapter, setChapter, title, text, runAnalysis,
    setSaving, setSegments, setScriptViewData,
    setCharacters, saveConflictError, setSaveConflictError
  } = state;

  // Delayed "saving" indicator reset; cleared on unmount and chapter change so
  // it never sets state afterwards.
  const savingResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (savingResetTimerRef.current) {
        clearTimeout(savingResetTimerRef.current);
        savingResetTimerRef.current = null;
        setSaving(false);
      }
    };
  }, [chapterId, setSaving]);

  // The server refused a text save made from an older revision. The draft
  // stays; saving pauses until the user loads the server copy.
  const reportConflict = useCallback((message: string) => {
    setSaveConflictError(message);
    emitChapterConflictToast(() => { void loadServerCopy(); });
  }, [loadServerCopy, setSaveConflictError]);

  const handleSave = useCallback(async (manualTitle?: string, manualText?: string) => {
    if (!chapter || !chapterVisit.isCurrent()) return false;
    const finalTitle = manualTitle !== undefined ? manualTitle : title;
    const finalText = manualText !== undefined ? manualText : text;
    const titleChanged = finalTitle !== chapter.title;
    const textChanged = normalized(finalText) !== normalized(chapter.text_content);
    if (!titleChanged && !textChanged) return true;

    // A text save carries the revision the draft was edited from, so the
    // server can refuse it rather than overwrite newer text.
    const baseRevision = textChanged ? getTextBaseRevision() : null;
    if (textChanged && (saveConflictError || !baseRevision)) {
      if (!baseRevision && !saveConflictError) {
        emitToast("Couldn't save: the chapter text did not finish loading", undefined, { tone: 'error' });
      }
      return false;
    }

    setSaving(true);
    try {
      const result = await api.updateChapter(chapterId, {
        ...(titleChanged ? { title: finalTitle } : {}),
        ...(textChanged ? { text_content: finalText, base_revision: baseRevision! } : {}),
      });
      if (!chapterVisit.isCurrent()) return true;
      if (!textChanged) {
        // A title save takes only the title: the response's text may be newer
        // text from elsewhere, which only a load may apply.
        if (result.chapter) setChapter(prev => prev ? { ...prev, title: result.chapter.title } : prev);
        markSaved({ title: finalTitle });
        return true;
      }
      if (result.chapter) setChapter(result.chapter);
      // The response's text_revision is the revision this save wrote.
      markSaved({
        title: titleChanged ? finalTitle : undefined,
        text: { content: finalText, revision: result.chapter?.text_revision ?? null },
      });
      const [updatedSegs, updatedScript] = await Promise.all([
        api.fetchSegments(chapterId),
        api.fetchScriptView(chapterId).catch(() => null)
      ]);
      if (!chapterVisit.isCurrent()) return true;
      setSegments(updatedSegs);
      if (updatedScript) setScriptViewData(updatedScript);
      runAnalysis(finalText);
      return true;
    } catch (e) {
      if (isConflict(e)) {
        if (chapterVisit.isCurrent()) reportConflict(e instanceof Error ? e.message : 'This chapter changed somewhere else.');
        return false;
      }
      console.error("Save failed", e);
      return false;
    }
    finally {
      if (savingResetTimerRef.current) clearTimeout(savingResetTimerRef.current);
      savingResetTimerRef.current = setTimeout(() => {
        savingResetTimerRef.current = null;
        setSaving(false);
      }, 500);
    }
  }, [chapter, chapterId, title, text, runAnalysis, chapterVisit, markSaved, getTextBaseRevision, saveConflictError, reportConflict, setChapter, setSaving, setSegments, setScriptViewData]);

  const handleVoiceChange = useCallback(async (voice: string, onError?: (msg: string) => void) => {
      if (!chapterVisit.isCurrent()) return;
      const previousVoice = state.localVoice;
      const previousChapterVoice = chapter?.speaker_profile_name ?? null;
      state.setLocalVoice(voice);
      setChapter(prev => prev ? { ...prev, speaker_profile_name: voice || null } : prev);
      try {
        await api.updateChapter(chapterId, { speaker_profile_name: voice || null });
      } catch (e) {
        console.error(e);
        if (!chapterVisit.isCurrent()) return;
        state.setLocalVoice(previousVoice);
        setChapter(prev => prev ? { ...prev, speaker_profile_name: previousChapterVoice } : prev);
        onError?.(e instanceof Error ? e.message : 'The chapter voice could not be saved.');
      }
  }, [chapter, chapterId, chapterVisit, state.localVoice, state.setLocalVoice, setChapter]);

  const handleUpdateCharacterColor = useCallback(async (id: string, color: string) => {
    if (!chapterVisit.isCurrent()) return;
    try {
      setCharacters(prev => prev.map(c => c.id === id ? { ...c, color } : c));
      await api.updateCharacter(id, undefined, undefined, undefined, color);
    } catch (e) { console.error("Color update failed", e); loadChapter('color-refresh'); }
  }, [loadChapter, chapterVisit, setCharacters]);

  return {
    handleSave,
    loadServerCopy,
    handleVoiceChange,
    handleUpdateCharacterColor
  };
};
