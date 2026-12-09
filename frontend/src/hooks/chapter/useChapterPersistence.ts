import { useCallback, useEffect, useRef } from 'react';
import { api } from '@/api';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';

export const useChapterPersistence = (
  state: ChapterEditorState,
  chapterId: string,
  loadChapter: (source?: string) => Promise<void>,
  markLoadedValues?: (chapterId: string, title: string, text: string) => void
) => {
  const {
    chapter, setChapter, title, text, runAnalysis,
    setSaving, setSegments, setScriptViewData,
    setCharacters
  } = state;

  // A save that resolves after an in-place switch to another chapter must not
  // touch the new chapter's state.
  const activeChapterIdRef = useRef(chapterId);
  useEffect(() => { activeChapterIdRef.current = chapterId; }, [chapterId]);

  const handleSave = useCallback(async (manualTitle?: string, manualText?: string) => {
    if (!chapter) return false;
    const finalTitle = manualTitle !== undefined ? manualTitle : title;
    const finalText = manualText !== undefined ? manualText : text;
    if (finalTitle === chapter.title && finalText === chapter.text_content) return true;

    setSaving(true);
    try {
      const result = await api.updateChapter(chapterId, { title: finalTitle, text_content: finalText });
      if (activeChapterIdRef.current !== chapterId) return true;
      if (result.chapter) setChapter(result.chapter);
      markLoadedValues?.(chapterId, finalTitle, finalText);
      if (finalText !== chapter.text_content) {
          const [updatedSegs, updatedScript] = await Promise.all([
            api.fetchSegments(chapterId),
            api.fetchScriptView(chapterId).catch(() => null)
          ]);
          if (activeChapterIdRef.current !== chapterId) return true;
          setSegments(updatedSegs);
          if (updatedScript) setScriptViewData(updatedScript);
          runAnalysis(finalText);
      }
      return true;
    } catch (e) { console.error("Save failed", e); return false; }
    finally { setTimeout(() => setSaving(false), 500); }
  }, [chapter, chapterId, title, text, runAnalysis, markLoadedValues, setChapter, setSaving, setSegments, setScriptViewData]);

  const handleVoiceChange = useCallback(async (voice: string, onError?: (msg: string) => void) => {
      const previousVoice = state.localVoice;
      const previousChapterVoice = chapter?.speaker_profile_name ?? null;
      state.setLocalVoice(voice);
      setChapter(prev => prev ? { ...prev, speaker_profile_name: voice || null } : prev);
      try {
        await api.updateChapter(chapterId, { speaker_profile_name: voice || null });
      } catch (e) {
        console.error(e);
        state.setLocalVoice(previousVoice);
        setChapter(prev => prev ? { ...prev, speaker_profile_name: previousChapterVoice } : prev);
        onError?.(e instanceof Error ? e.message : 'The chapter voice could not be saved.');
      }
  }, [chapter, chapterId, state.localVoice, state.setLocalVoice, setChapter]);

  const handleUpdateCharacterColor = useCallback(async (id: string, color: string) => {
    try {
      setCharacters(prev => prev.map(c => c.id === id ? { ...c, color } : c));
      await api.updateCharacter(id, undefined, undefined, undefined, color);
    } catch (e) { console.error("Color update failed", e); loadChapter('color-refresh'); }
  }, [loadChapter, setCharacters]);

  return {
    handleSave,
    handleVoiceChange,
    handleUpdateCharacterColor
  };
};
