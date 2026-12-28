import { useState, useEffect, useCallback, useRef } from 'react';
import type { GlobalState } from '@/types';
import { onHomeDataRefreshRequest } from '@/utils/homeDataRefresh';

const STARTUP_RETRY_MS = 1000;
// Debounce window for external refetch calls (reconnect, job completion bursts).
// Multiple calls within this window coalesce into a single fetch.
const REFETCH_DEBOUNCE_MS = 300;

const isStartupReady = (data: GlobalState | null) => data?.system_info?.startup_ready !== false;

export const useInitialData = () => {
  const [data, setData] = useState<GlobalState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const latestRequestRef = useRef(0);
  const hasBeenReadyRef = useRef(false);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  // Resolves false when the caller should try again. Once the app has
  // shown, a server that is still starting up must not cover it again.
  const fetchHome = useCallback(async () => {
    // An older response arriving late must not overwrite a newer one.
    const request = ++latestRequestRef.current;
    try {
      const res = await fetch('/api/home', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Failed to load application data (HTTP ${res.status})`);
      }
      const json = await res.json();
      if (request !== latestRequestRef.current) return true; // the newer request retries
      setData(json);
      setError(null);
      const ready = isStartupReady(json);
      if (ready) hasBeenReadyRef.current = true;
      setLoading(!hasBeenReadyRef.current);
      return ready;
    } catch (e) {
      console.error('Failed to fetch home data', e);
      if (request !== latestRequestRef.current) return true; // the newer request retries
      setError(e instanceof Error ? e.message : 'Failed to load application data');
      setLoading(true);
      return false;
    }
  }, []);

  const poll = useCallback(async () => {
    clearRetryTimer();
    const ready = await fetchHome();
    if (!ready && !cancelledRef.current) {
      clearRetryTimer();
      retryTimerRef.current = window.setTimeout(() => {
        void poll();
      }, STARTUP_RETRY_MS);
    }
  }, [clearRetryTimer, fetchHome]);

  // Debounced refetch for external callers (reconnect, job completion). Rapid
  // back-to-back calls within REFETCH_DEBOUNCE_MS coalesce to a single fetch so
  // a reconnect + simultaneous job-done event doesn't fire two /api/home requests.
  const refetch = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void poll();
    }, REFETCH_DEBOUNCE_MS);
  }, [poll]);

  useEffect(() => {
    cancelledRef.current = false;

    void poll();

    return () => {
      cancelledRef.current = true;
      clearRetryTimer();
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [poll, clearRetryTimer]);

  // A voice created elsewhere (Add voice in the chapter editor) asks for a
  // reload so the voice lists read the new library.
  useEffect(() => onHomeDataRefreshRequest(refetch), [refetch]);

  return { data, loading, error, refetch };
};
