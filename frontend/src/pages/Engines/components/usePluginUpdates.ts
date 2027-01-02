import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TtsEngine } from '@/types';
import { api, type PluginUpdate, type PluginUpdateStatus } from '@/api';

export type RowState =
  | { phase: 'waiting' }
  | { phase: 'updating' }
  | { phase: 'checking' }
  | { phase: 'updated'; version: string; note?: string }
  | { phase: 'failed'; message: string };

interface PluginUpdatesOptions {
  engines: TtsEngine[];
  /** False until the app has started; nothing is asked before that. */
  ready: boolean;
  /** Reloads the engine list after an update. */
  onChanged: () => void | Promise<void>;
  /** The reviewed list may have changed, so lists that read it load again. */
  onListChanged?: () => void;
}

const FAILED = 'The update could not be installed.';

/** "today at 9:40 AM", or the date when it was another day. */
export function lastCheckedText(checkedAt: number, now: Date = new Date()): string {
  const when = new Date(checkedAt * 1000);
  const time = when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = when.toDateString() === now.toDateString()
    ? 'today'
    : when.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  return `${day} at ${time}`;
}

/**
 * Which installed plugins have a newer reviewed version, and the actions on
 * them. The server downloads the list at most once a day when this page
 * opens; Check now asks for it at once.
 */
export function usePluginUpdates({ engines, ready, onChanged, onListChanged }: PluginUpdatesOptions) {
  const [status, setStatus] = useState<PluginUpdateStatus | null>(null);
  // Every update offered during this visit, so a finished one stays on show.
  const [rows, setRows] = useState<PluginUpdate[]>([]);
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [running, setRunning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const enginesRef = useRef(engines);
  enginesRef.current = engines;
  const runningRef = useRef(false);

  const take = useCallback((next: PluginUpdateStatus) => {
    // An older or stubbed server can answer without the list.
    const updates = Array.isArray(next?.updates) ? next.updates : [];
    setStatus(next);
    setRows((seen) => {
      const fresh = new Map(updates.map((item) => [item.engine_id, item]));
      const kept = seen.map((item) => fresh.get(item.engine_id) ?? item);
      const known = new Set(seen.map((item) => item.engine_id));
      return [...kept, ...updates.filter((item) => !known.has(item.engine_id))];
    });
  }, []);

  useEffect(() => {
    if (!ready) return;
    let live = true;
    api.checkPluginUpdates(false)
      .then((next) => { if (live) { take(next); if (next.downloaded) onListChanged?.(); } })
      .catch(() => {});
    return () => { live = false; };
    // Once per visit: the server decides whether a day has passed.
  }, [ready]);

  // An install, removal or refresh changes what can be updated.
  const installedKey = useMemo(() => engines.map((e) => `${e.engine_id}@${e.version}`).sort().join(','), [engines]);
  const firstKey = useRef(true);
  useEffect(() => {
    if (firstKey.current) { firstKey.current = false; return; }
    if (!ready || runningRef.current) return;
    let live = true;
    api.fetchPluginUpdates().then((next) => { if (live) take(next); }).catch(() => {});
    return () => { live = false; };
  }, [installedKey, ready, take]);

  const setRow = (engineId: string, state: RowState) => setStates((all) => ({ ...all, [engineId]: state }));

  const updateEngine = async (item: PluginUpdate) => {
    const wasVerified = Boolean(enginesRef.current.find((e) => e.engine_id === item.engine_id)?.verified);
    setRow(item.engine_id, { phase: 'updating' });
    let version = item.available_version;
    try {
      const result = await api.updateEnginePlugin(item.engine_id);
      if (typeof result?.version === 'string' && result.version) version = result.version;
    } catch (err) {
      setRow(item.engine_id, { phase: 'failed', message: err instanceof Error && err.message ? err.message : FAILED });
      return;
    }
    let note: string | undefined;
    if (wasVerified) {
      // A new version has not passed its check yet, and lines wait for that.
      setRow(item.engine_id, { phase: 'checking' });
      try {
        const verified = await api.verifyEngine(item.engine_id);
        if (!verified?.ok) note = 'Its check did not pass. Open it under Installed to see why.';
      } catch {
        note = 'Its check did not run. Verify it under Installed.';
      }
    }
    setRow(item.engine_id, { phase: 'updated', version, note });
  };

  const run = async (items: PluginUpdate[]) => {
    if (runningRef.current || items.length === 0) return;
    runningRef.current = true;
    setRunning(true);
    setStates((all) => ({ ...all, ...Object.fromEntries(items.map((item) => [item.engine_id, { phase: 'waiting' } as RowState])) }));
    try {
      // One at a time: each update restarts an engine on the same server.
      for (const item of items) await updateEngine(item);
    } finally {
      runningRef.current = false;
      setRunning(false);
      await Promise.resolve(onChanged()).catch(() => {});
      await api.fetchPluginUpdates().then(take).catch(() => {});
    }
  };

  const pending = rows.filter((item) => {
    const phase = states[item.engine_id]?.phase;
    return phase !== 'updated' && (status?.updates ?? []).some((u) => u.engine_id === item.engine_id);
  });

  const checkNow = async () => {
    setChecking(true);
    setCheckFailed(false);
    try {
      const next = await api.checkPluginUpdates(true);
      take(next);
      setCheckFailed(next.last_check_failed);
      if (next.downloaded) onListChanged?.();
    } catch {
      setCheckFailed(true);
    } finally {
      setChecking(false);
    }
  };

  return {
    status, rows, states, running, pending, checking, checkFailed,
    updateOne: (item: PluginUpdate) => run([item]),
    updateAll: () => run(pending),
    checkNow,
  };
}

export type PluginUpdatesModel = ReturnType<typeof usePluginUpdates>;
