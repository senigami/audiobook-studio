import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api';
import type { ScriptViewResponse } from '@/types';
import { paintsSaving } from '@/utils/paintsLeftSaving';

const RETRY_MS = 2000;

/**
 * The chapter's script (lines, paragraphs and each line's performance_data)
 * for Listen and Revise. A response that arrives after the chapter changed
 * is dropped, so a quick chapter switch never shows the wrong text. A first
 * load that fails (Studio restarting) is tried until it lands.
 */
export function useChapterScript(chapterId: string | null) {
  const [script, setScript] = useState<ScriptViewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  /** Studio did not answer; the script is asked for again until it does. */
  const [waiting, setWaiting] = useState(false);
  const requestedRef = useRef<string | null>(null);
  const missingRef = useRef(false);

  const load = useCallback(async (id: string) => {
    requestedRef.current = id;
    setLoading(true);
    try {
      const painting = paintsSaving(id);
      if (painting) await painting;
      const data = await api.fetchScriptView(id);
      if (requestedRef.current !== id) return null;
      setScript(data);
      setWaiting(false);
      return data;
    } catch (error) {
      missingRef.current = (error as { status?: number } | null)?.status === 404;
      if (requestedRef.current === id) setWaiting(!missingRef.current);
      console.error('Failed to load the chapter script', error);
      return null;
    } finally {
      if (requestedRef.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!chapterId) return;
    setScript(null);
    setWaiting(false);
    missingRef.current = false;
    let ended = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const loadUntilShown = async () => {
      if (await load(chapterId) || ended || missingRef.current) return;
      retryTimer = setTimeout(() => { void loadUntilShown(); }, RETRY_MS);
    };
    void loadUntilShown();
    return () => {
      ended = true;
      clearTimeout(retryTimer);
    };
  }, [chapterId, load]);

  const reload = useCallback(
    async () => (chapterId ? load(chapterId) : null),
    [chapterId, load],
  );

  return { script, setScript, loading, waiting, reload };
}
