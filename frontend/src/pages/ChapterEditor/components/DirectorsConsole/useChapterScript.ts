import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api';
import type { ScriptViewResponse } from '@/types';
import { paintsSaving } from '@/utils/paintsLeftSaving';

/**
 * The chapter's script (lines, paragraphs and each line's performance_data)
 * for Listen and Revise. A response that arrives after the chapter changed
 * is dropped, so a quick chapter switch never shows the wrong text.
 */
export function useChapterScript(chapterId: string | null) {
  const [script, setScript] = useState<ScriptViewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const requestedRef = useRef<string | null>(null);

  const load = useCallback(async (id: string) => {
    requestedRef.current = id;
    setLoading(true);
    try {
      const painting = paintsSaving(id);
      if (painting) await painting;
      const data = await api.fetchScriptView(id);
      if (requestedRef.current !== id) return null;
      setScript(data);
      return data;
    } catch (error) {
      console.error('Failed to load the chapter script', error);
      return null;
    } finally {
      if (requestedRef.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!chapterId) return;
    setScript(null);
    void load(chapterId);
  }, [chapterId, load]);

  const reload = useCallback(
    async () => (chapterId ? load(chapterId) : null),
    [chapterId, load],
  );

  return { script, setScript, loading, reload };
}
