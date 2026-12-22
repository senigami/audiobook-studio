import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api';
import { deriveChapterLifecycle } from '@/pages/Book/lib/chapterLifecycle';
import type { ResyncPreviewData } from '@/pages/ChapterEditor/components/ResyncPreviewModal';
import type { Chapter } from '@/types';

type SaveState = 'idle' | 'editing' | 'saving' | 'saved' | 'error';

export function useChapterText(chapter: Chapter | null, onSaved?: () => Promise<void> | void) {
  const [loadedChapter, setLoadedChapter] = useState<Chapter | null>(chapter);
  const [text, setText] = useState(chapter?.text_content || '');
  const [loading, setLoading] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [previewData, setPreviewData] = useState<ResyncPreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [resyncing, setResyncing] = useState(false);

  // Refs so the autosave cleanup can flush with the latest values without
  // stale-closure issues.
  const pendingSaveRef = useRef(false);
  const latestTextRef = useRef(text);
  const latestChapterRef = useRef(loadedChapter);
  // The chapter this hook is on now. A save response for any other chapter
  // lands too late to adopt: taking it would point the editor at the old
  // chapter and autosave the new chapter's text into it.
  const currentChapterIdRef = useRef(chapter?.id ?? null);
  currentChapterIdRef.current = chapter?.id ?? null;

  useEffect(() => {
    let cancelled = false;

    if (!chapter) {
      setLoadedChapter(null);
      setText('');
      setSaveState('idle');
      return;
    }

    setLoadedChapter(chapter);
    setText(chapter.text_content || '');
    setSaveState('idle');
    setLoading(true);
    void api.fetchChapter(chapter.id, chapter.project_id)
      .then((fullChapter) => {
        if (cancelled) return;
        setLoadedChapter(fullChapter);
        setText(fullChapter.text_content || '');
      })
      .catch((error) => {
        if (!cancelled) console.error('Failed to load chapter text', error);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chapter?.id]);

  const lifecycle = useMemo(
    () => (loadedChapter ? deriveChapterLifecycle(loadedChapter) : 'Draft'),
    [loadedChapter],
  );
  // Stale/Error chapters already have (or attempted) a production run, so edits
  // must go through the explicit resync flow rather than silently autosaving.
  const isProduced = lifecycle === 'Cast' || lifecycle === 'Rendered' || lifecycle === 'Stale' || lifecycle === 'Error';
  const originalText = loadedChapter?.text_content || '';
  const hasTextChanges = text.replace(/\r\n/g, '\n') !== originalText.replace(/\r\n/g, '\n');

  // Keep refs in sync so the cleanup closure always sees current values.
  useEffect(() => {
    latestTextRef.current = text;
  });
  useEffect(() => {
    latestChapterRef.current = loadedChapter;
  });

  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });

  // Debounced autosave. The cleanup only cancels the timer: a keystroke re-runs
  // this effect, and that must restart the wait, never fire a save.
  useEffect(() => {
    if (!loadedChapter || isProduced || !hasTextChanges) {
      pendingSaveRef.current = false;
      return;
    }
    setSaveState('editing');
    pendingSaveRef.current = true;
    const timer = setTimeout(async () => {
      pendingSaveRef.current = false;
      setSaveState('saving');
      try {
        const result = await api.updateChapter(loadedChapter.id, { text_content: text });
        if (currentChapterIdRef.current !== loadedChapter.id) return;
        setLoadedChapter(result.chapter);
        setSaveState('saved');
        await onSavedRef.current?.();
      } catch (error) {
        console.error('Failed to autosave chapter text', error);
        setSaveState('error');
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, [hasTextChanges, isProduced, loadedChapter, text]);

  // Flush on unmount or chapter change, and only when an edit is still waiting
  // on the debounce, so the last keystrokes are not lost.
  useEffect(() => {
    return () => {
      if (!pendingSaveRef.current) return;
      pendingSaveRef.current = false;
      const pendingChapter = latestChapterRef.current;
      if (pendingChapter) {
        void api.updateChapter(pendingChapter.id, { text_content: latestTextRef.current });
      }
    };
  }, [chapter?.id]);

  const requestResyncPreview = async () => {
    if (!loadedChapter || !hasTextChanges) return false;
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const result = await api.previewSourceTextResync(loadedChapter.id, text);
      setPreviewData(result);
      return true;
    } catch (error) {
      console.error('Preview failed', error);
      return false;
    } finally {
      setPreviewLoading(false);
    }
  };

  const confirmResync = async (render: boolean = true) => {
    if (!loadedChapter) return false;
    setResyncing(true);
    try {
      const result = await api.updateChapter(loadedChapter.id, { text_content: text });
      setLoadedChapter(result.chapter);
      setPreviewData(null);
      setSaveState('saved');
      // The sync keeps the rows (and audio) of unchanged lines and gives edited
      // or new lines fresh unrendered rows, so a plain queue (force=false)
      // renders only those: the render reuse gate validates each segment's
      // artifact and skips the ones still good (queue-jobs spec 3.7, #424).
      if (render) {
        try {
          await api.addProcessingQueue(
            result.chapter.project_id,
            result.chapter.id,
            0,
            result.chapter.speaker_profile_name || undefined,
            false,
          );
        } catch (queueError) {
          console.error('Failed to queue chapter after resync', queueError);
        }
      }
      await onSaved?.();
      return true;
    } catch (error) {
      console.error('Resync save failed', error);
      return false;
    } finally {
      setResyncing(false);
    }
  };

  return {
    chapter: loadedChapter,
    text,
    setText,
    loading,
    lifecycle,
    isProduced,
    saveState,
    hasTextChanges,
    previewData,
    previewLoading,
    resyncing,
    requestResyncPreview,
    confirmResync,
    clearPreview: () => setPreviewData(null),
  };
}
