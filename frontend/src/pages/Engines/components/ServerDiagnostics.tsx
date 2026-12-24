/**
 * ServerDiagnostics.tsx: the Engines pane's "Engine server" group (M5), last
 * on the pane. A Status row (state capsule, when it was checked, port and the
 * server's own message) and a Restart engine server row. Data comes from
 * api.fetchHome() runtime_services, the same source Settings > About reads.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import type { RuntimeService } from '@/types';
import { api } from '@/api';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';

/** Format a last-checked timestamp (seconds) as "Xs ago" / "Xm ago". */
const formatLastChecked = (seconds: number): string => {
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${Math.round(seconds)}s ago`;
  return `${Math.round(seconds / 60)}m ago`;
};

interface ServerDiagnosticsProps {
  onRefresh?: () => void | Promise<void>;
  /** A note under the group. */
  footnote?: string;
}

export const ServerDiagnostics: React.FC<ServerDiagnosticsProps> = ({ onRefresh, footnote }) => {
  const [ttsService, setTtsService] = useState<RuntimeService | null>(null);
  const [loading, setLoading] = useState(true);
  const [restarting, setRestarting] = useState(false);
  const [lastCheckedAgo, setLastCheckedAgo] = useState<number | null>(null);
  const [fetchTime, setFetchTime] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const home = await api.fetchHome();
      const services: RuntimeService[] = home?.runtime_services ?? [];
      const svc = services.find((s) => s.kind === 'tts_server') ?? null;
      setTtsService(svc);
      setFetchTime(new Date());
    } catch {
      // silently ignore — show stale data
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Update "last checked ago" counter every 5 seconds
  useEffect(() => {
    if (!fetchTime) return;
    const tick = () => {
      const elapsed = (Date.now() - fetchTime.getTime()) / 1000;
      setLastCheckedAgo(elapsed);
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [fetchTime]);

  const handleRestart = async () => {
    setRestarting(true);
    try {
      await api.restartTtsServer();
      await load();
      await Promise.resolve(onRefresh?.());
    } catch {
      // best-effort
    } finally {
      setRestarting(false);
    }
  };

  const isRunning = ttsService?.healthy === true;
  const statusWord = (ttsService?.status ?? (isRunning ? 'running' : 'unknown')).replace(/_/g, ' ');
  const statusLabel = statusWord.charAt(0).toUpperCase() + statusWord.slice(1);
  const port = ttsService?.port ?? null;
  const message = ttsService?.message ?? null;
  const serverDetail = [port ? `port ${port}` : null, message].filter(Boolean).join(' · ');

  return (
    <SettingsGroup id="engine-server" title="Engine server" footnote={footnote}>
      {loading ? (
        <SettingsRow
          title="Status"
          description="Checking the engine server…"
          control={<RefreshCw size={14} className="spin" aria-hidden="true" />}
        />
      ) : (
        <SettingsRow
          title="Status"
          description={
            <>
              <span data-testid="last-health-check">
                {lastCheckedAgo !== null ? `Checked ${formatLastChecked(lastCheckedAgo)}` : 'Not checked yet'}
              </span>
              {serverDetail ? ` · ${serverDetail}` : ''}
            </>
          }
          control={
            <span data-testid="server-status-label">
              <StatusCapsule tone={isRunning ? 'success' : 'warning'}>{statusLabel}</StatusCapsule>
            </span>
          }
        />
      )}
      <button
        type="button"
        className="inset-action-row"
        disabled={restarting || loading}
        onClick={handleRestart}
        data-testid="restart-server-btn"
      >
        {restarting && <RefreshCw size={14} className="spin" aria-hidden="true" />}
        {restarting ? 'Restarting engine server…' : 'Restart engine server'}
      </button>
    </SettingsGroup>
  );
};
