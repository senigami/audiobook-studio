import { useCallback, useEffect, useRef } from 'react';
import { api } from '@/api';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import type { ChapterVisit } from '@/hooks/chapter/useChapterLoader';

export const useChapterPersistence = (
  state: ChapterEditorState,
  chapterId: string,
  loadChapter: (source?: string) => Promise<void>,
  chapterVisit: ChapterVisit,
  markLoadedValues: (visit: number, title: string, text: string) => void
) => {
  const {
    chapter, setChapter, title, text, runAnalysis,
    setSaving, setSegments, setScriptViewData,
    setCharacters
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

  const handleSave = useCallback(async (manualTitle?: string, manualText?: string) => {
    if (!chapter || chapter.id !== chapterId || !chapterVisit.isCurrent()) return false;
    const finalTitle = manualTitle !== undefined ? manualTitle : title;
    const finalText = manualText !== undefined ? manualText : text;
    if (finalTitle === chapter.title && finalText === chapter.text_content) return true;

    setSaving(true);
    try {
      const result = await api.updateChapter(chapterId, { title: finalTitle, text_content: finalText });
      if (!chapterVisit.isCurrent()) return true;
      if (result.chapter) setChapter(result.chapter);
      markLoadedValues(chapterVisit.visit, finalTitle, finalText);
      if (finalText !== chapter.text_content) {
          const [updatedSegs, updatedScript] = await Promise.all([
            api.fetchSegments(chapterId),
            api.fetchScriptView(chapterId).catch(() => null)
          ]);
          if (!chapterVisit.isCurrent()) return true;
          setSegments(updatedSegs);
          if (updatedScript) setScriptViewData(updatedScript);
          runAnalysis(finalText);
      }
      return true;
    } catch (e) { console.error("Save failed", e); return false; }
    finally {
      if (savingResetTimerRef.current) clearTimeout(savingResetTimerRef.current);
      savingResetTimerRef.current = setTimeout(() => {
        savingResetTimerRef.current = null;
        setSaving(false);
      }, 500);
    }
  }, [chapter, chapterId, title, text, runAnalysis, chapterVisit, markLoadedValues, setChapter, setSaving, setSegments, setScriptViewData]);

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
    handleVoiceChange,
    handleUpdateCharacterColor
  };
};
