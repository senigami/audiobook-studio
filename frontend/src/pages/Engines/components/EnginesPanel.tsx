import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { RefreshCw, FileText, Loader2, MoreHorizontal, SlidersHorizontal, Upload } from 'lucide-react';
import type { TtsEngine, Settings } from '@/types';
import { api } from '@/api';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { PluginTrustModal, type PluginPreviewInfo } from '@/components/overlays/PluginTrustModal';
import { EngineCard } from '@/pages/Engines/components/EngineCard';
import { EngineVerifyNotice } from '@/app/EngineVerifyBanner';
import { safeHttpUrl } from '@/utils/safeUrl';
import { OfficialRegistryPanel } from '@/pages/Engines/components/OfficialRegistryPanel';
import { useLiveTtsLogLines } from '@/hooks/useLiveTtsLogLines';
import { useEngineConcurrency } from '@/hooks/useEngineConcurrency';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { ToolbarActions } from '@/app/layout/ToolbarActions';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';
import { ENGINES_CHANGED_EVENT } from '@/utils/engineEvents';
import { useStudioSocketConnection } from '@/hooks/useStudioSocketConnection';
import { NoEngineBanner } from '@/pages/Engines/components/NoEngineBanner';
import { ServerDiagnostics } from '@/pages/Engines/components/ServerDiagnostics';
import { PluginUpdatesFootnote, PluginUpdatesGroup } from '@/pages/Engines/components/PluginUpdates';
import { usePluginUpdates } from '@/pages/Engines/components/usePluginUpdates';

interface EnginesPanelProps {
  onShowNotification?: (message: string) => void;
  onRefresh?: () => void | Promise<void>;
  startupReady?: boolean;
  settings?: Settings;
  /** Opens the Module settings view; listed in the More menu. */
  onOpenModuleSettings?: () => void;
  /** Move focus to the Installed heading once it shows (coming back from Module settings). */
  focusInstalled?: boolean;
}

export const EnginesPanel: React.FC<EnginesPanelProps> = ({ onShowNotification, onRefresh, startupReady = true, settings, onOpenModuleSettings, focusInstalled = false }) => {
  const { engineCaps, requestedCaps, limitedBy, safeMax, hardMax, memoryMeasurable, refresh: refreshLimits } = useEngineConcurrency();
  const [engines, setEngines] = useState<TtsEngine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [installModal, setInstallModal] = useState<{ open: boolean; message: string }>({ open: false, message: '' });
  const [trustModal, setTrustModal] = useState<{
    open: boolean;
    preview: PluginPreviewInfo | null;
    stagingToken: string | null;
  }>({ open: false, preview: null, stagingToken: null });
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<string>('');
  const [fetchingLogs, setFetchingLogs] = useState(false);
  // Official registry entries, used for the Website row in an expanded plugin.
  const [registry, setRegistry] = useState<any[]>([]);
  // Bumped by Refresh plugins so the registry is read again.
  const [registryKey, setRegistryKey] = useState(0);
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const data = await api.fetchOfficialPluginRegistry();
        if (mounted && Array.isArray(data)) setRegistry(data);
      } catch {
        // The Website row is optional; the registry panel reports its own load error.
      }
    })();
    return () => { mounted = false; };
  }, [registryKey]);
  const websiteFor = (engineId: string): string | null => {
    const entry = registry.find((p) => p?.id === `tts_${engineId}` && p?.trust_level === 'official');
    return entry ? safeHttpUrl(entry.homepage) ?? safeHttpUrl(entry.repo_url) : null;
  };
  // Logos Studio ships for official engines, by engine id; a plugin's own logo wins over these.
  const registryLogos: Record<string, string> = {};
  for (const entry of registry) {
    if (typeof entry?.id === 'string' && typeof entry?.logo_url === 'string' && entry.id.startsWith('tts_')) {
      registryLogos[entry.id.slice(4)] = entry.logo_url;
    }
  }
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const logsEndRef = useRef<HTMLDivElement | null>(null);
  // Track the active staging token so we can clean it up if the panel unmounts
  // (e.g. user navigates away) while a trust prompt is still pending.
  const pendingStagingTokenRef = useRef<string | null>(null);
  const { liveLines, markRefreshStart, resetCursor: resetLiveCursor } = useLiveTtsLogLines(showLogs);

  // Reloads can overlap; only the newest answer is shown.
  const newestLoad = useRef(0);
  const loadEngines = useCallback(async () => {
    const load = ++newestLoad.current;
    try {
      setLoading(true);
      const data = await api.fetchEngines();
      if (load !== newestLoad.current) return;
      if (Array.isArray(data)) {
        setEngines(data);
        setError(null);
      } else {
        setEngines([]);
        setError('Unexpected engine payload received from the server.');
      }
    } catch (err) {
      if (load !== newestLoad.current) return;
      setError('Failed to load engines. Ensure the TTS Server is running if enabled.');
    } finally {
      if (load === newestLoad.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (startupReady) {
      loadEngines();
    }
  }, [startupReady, loadEngines]);

  // An engine can turn itself on while this page is open.
  useEffect(() => {
    const reload = () => { void loadEngines(); };
    window.addEventListener(ENGINES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(ENGINES_CHANGED_EVENT, reload);
  }, [loadEngines]);

  // A change announced while the socket was down is picked up when it is back.
  const connected = useStudioSocketConnection();
  const wasDisconnected = useRef(false);
  useEffect(() => {
    if (!connected) {
      wasDisconnected.current = true;
    } else if (wasDisconnected.current) {
      wasDisconnected.current = false;
      void loadEngines();
    }
  }, [connected, loadEngines]);

  const refreshAppState = async () => {
    await Promise.all([
      loadEngines(),
      Promise.resolve(onRefresh?.()),
    ]);
  };

  const updates = usePluginUpdates({
    engines,
    ready: startupReady,
    onChanged: refreshAppState,
    onListChanged: () => setRegistryKey((key) => key + 1),
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await api.refreshPlugins();
      setRegistryKey((key) => key + 1);
      await refreshAppState();
      onShowNotification?.('Plugins refreshed successfully.');
    } catch (err) {
      console.error('Refresh failed', err);
      // A 409 carries the server's reason (a render is running); say that.
      const status = (err as { status?: number } | null)?.status;
      const reason = status === 409 && err instanceof Error ? err.message : '';
      onShowNotification?.(reason || 'Plugin refresh failed.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleInstallPlugin = () => {
    // Open file selector instead of just showing instructions
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Reset input immediately so re-selecting the same file works.
    if (fileInputRef.current) fileInputRef.current.value = '';

    setImporting(true);
    try {
      const res = await api.previewEnginePlugin(file);
      if (!res.ok || !res.staging_token) {
        onShowNotification?.(res.message || 'Plugin preview failed.');
        return;
      }
      // Show trust modal — user must confirm before we complete the install.
      setTrustModal({
        open: true,
        preview: {
          engine_id: res.engine_id,
          display_name: res.display_name,
          version: res.version ?? null,
          requirements: Array.isArray(res.requirements) ? res.requirements : [],
        },
        stagingToken: res.staging_token,
      });
      pendingStagingTokenRef.current = res.staging_token;
    } catch (err: any) {
      onShowNotification?.(`Import failed: ${err.message || err}`);
    } finally {
      setImporting(false);
    }
  };

  const handleGithubInstall = async (url: string) => {
    setImporting(true);
    try {
      const res = await api.previewGithubEnginePlugin(url);
      if (!res.ok || !res.staging_token) {
        onShowNotification?.(res.message || 'GitHub plugin preview failed.');
        return;
      }
      setTrustModal({
        open: true,
        preview: {
          engine_id: res.engine_id,
          display_name: res.display_name,
          version: res.version ?? null,
          requirements: Array.isArray(res.requirements) ? res.requirements : [],
          official: typeof res.official === 'boolean' ? res.official : undefined,
          source_url: url,
        },
        stagingToken: res.staging_token,
      });
      pendingStagingTokenRef.current = res.staging_token;
    } catch (err: any) {
      onShowNotification?.(`GitHub Install failed: ${err.message || err}`);
    } finally {
      setImporting(false);
    }
  };

  const handleTrustConfirm = async () => {
    const { stagingToken, preview } = trustModal;
    setTrustModal({ open: false, preview: null, stagingToken: null });
    pendingStagingTokenRef.current = null;
    if (!stagingToken) return;

    setImporting(true);
    try {
      const res = await api.confirmEnginePlugin(stagingToken);
      if (res.ok || res.engine_id) {
        onShowNotification?.(`Plugin ${res.engine_id || preview?.engine_id || ''} imported successfully.`);
        await refreshAppState();
      } else {
        onShowNotification?.(res.message || 'Install failed.');
      }
    } catch (err: any) {
      onShowNotification?.(`Install failed: ${err.message || err}`);
    } finally {
      setImporting(false);
    }
  };

  const handleTrustCancel = async () => {
    const { stagingToken } = trustModal;
    setTrustModal({ open: false, preview: null, stagingToken: null });
    pendingStagingTokenRef.current = null;
    if (!stagingToken) return;
    try {
      await api.cancelEnginePluginStaging(stagingToken);
    } catch {
      // Best-effort cleanup; silence errors.
    }
  };

  // On unmount, discard any still-pending staged plugin so its extracted
  // directory does not leak on the TTS Server until the next restart sweep.
  useEffect(() => {
    return () => {
      const token = pendingStagingTokenRef.current;
      if (token) {
        pendingStagingTokenRef.current = null;
        void api.cancelEnginePluginStaging(token).catch(() => {});
      }
    };
  }, []);

  const handleFetchLogs = async () => {
    const refreshStartedAfterFrameId = markRefreshStart();
    setFetchingLogs(true);
    setShowLogs(true);
    try {
      // The backend watchdog buffer captures all TTS server output
      const res = await api.fetchEngineLogs('all');
      setLogs(res.logs || '');
      // Reconcile: the backend text is fresh, but preserve live frames that arrived during this fetch.
      resetLiveCursor({ preserveAfterFrameId: refreshStartedAfterFrameId });
      if (!res.logs && res.message) {
        onShowNotification?.(res.message);
      }
    } catch (err) {
      onShowNotification?.('Failed to fetch diagnostics logs.');
    } finally {
      setFetchingLogs(false);
    }
  };

  const combinedLogs = useMemo(() => {
    if (liveLines.length === 0) return logs;
    const formatTimestamp = (isoString?: string): string => {
      if (!isoString) return '';
      try {
        const date = new Date(isoString);
        if (isNaN(date.getTime())) return '';
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const seconds = String(date.getSeconds()).padStart(2, '0');
        const ms = String(date.getMilliseconds()).padStart(3, '0');
        return `${hours}:${minutes}:${seconds}.${ms}`;
      } catch {
        return '';
      }
    };

    const liveText = liveLines.map(entry => {
      const timePart = formatTimestamp(entry.timestamp);
      const label = entry.pluginShortName ? entry.pluginShortName.substring(0, 10) : '';
      const prefix = [
        timePart ? `[${timePart}]` : '',
        label ? `[${label}]` : '',
      ].filter(Boolean).join(' ');
      return prefix ? `${prefix} ${entry.line}` : entry.line;
    }).join('\n');

    if (!logs) return liveText;
    return `${logs.endsWith('\n') ? logs : `${logs}\n`}${liveText}`;
  }, [logs, liveLines]);

  useEffect(() => {
    if (!showLogs) return;
    logsEndRef.current?.scrollIntoView({ block: 'end' });
  }, [combinedLogs, showLogs]);

  // The "No engine is on" fix. An engine that was never checked is verified
  // first (the same verify the row runs), then switched on. Each step says
  // which one failed, and the rows are refreshed either way.
  const retryFirstStart = async (engine: TtsEngine) => {
    try {
      await api.retryFirstStart(engine.engine_id);
      await refreshAppState();
    } catch {
      onShowNotification?.(`Couldn't try ${engine.display_name} again.`);
    }
  };

  // The same saved choice as switching the engine off, so its first check stops running.
  const leaveEngineOff = async (engine: TtsEngine) => {
    try {
      await api.updateEngineSettings(engine.engine_id, { enabled: false });
    } catch {
      onShowNotification?.(`Couldn't save that for ${engine.display_name || engine.engine_id}.`);
    }
    await refreshAppState();
  };

  const turnOnEngine = async (engine: TtsEngine, verifyFirst: boolean) => {
    const name = engine.display_name || engine.engine_id;
    if (verifyFirst) {
      let res;
      try {
        res = await api.verifyEngine(engine.engine_id);
      } catch {
        await refreshAppState();
        onShowNotification?.(`Couldn't check ${name}.`);
        return;
      }
      if (!res?.ok) {
        await refreshAppState();
        onShowNotification?.(`Verification failed: ${res?.error || res?.message || 'Unknown error'}`);
        return;
      }
    }
    try {
      await api.updateEngineSettings(engine.engine_id, { enabled: true });
      await refreshAppState();
      onShowNotification?.(`${name} enabled.`);
    } catch {
      await refreshAppState();
      onShowNotification?.(`Failed to enable ${name}.`);
    }
  };

  const showInstalled = !loading || engines.length > 0;
  useEffect(() => {
    if (focusInstalled && showInstalled) {
      document.getElementById('engines-installed-heading')?.focus();
    }
  }, [focusInstalled, showInstalled]);

  // Rarely used actions live in the toolbar's More menu (M5).
  const moreMenu = (
    <ToolbarActions label="Engines controls">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept=".zip"
        aria-label="Plugin file"
        className="settings-file-input"
      />
      <ActionMenu
        entityLabel="Engines"
        trigger={
          <span className="settings-toolbar-btn" aria-hidden="true">
            <MoreHorizontal size={16} />
          </span>
        }
        items={[
          { label: importing ? 'Importing…' : 'Import plugin file…', icon: Upload, disabled: importing, onClick: handleInstallPlugin },
          { label: refreshing ? 'Refreshing…' : 'Refresh plugins', icon: RefreshCw, disabled: refreshing, onClick: handleRefresh },
          {
            label: showLogs ? 'Hide diagnostics' : 'Show diagnostics',
            icon: FileText,
            disabled: fetchingLogs && !showLogs,
            onClick: showLogs ? () => setShowLogs(false) : handleFetchLogs,
          },
          ...(onOpenModuleSettings ? [{ label: 'Module settings', icon: SlidersHorizontal, onClick: onOpenModuleSettings }] : []),
        ]}
      />
    </ToolbarActions>
  );

  if (loading && engines.length === 0) {
    return (
      <>
        {moreMenu}
        <div className="settings-loading" role="status">
          <RefreshCw size={20} className="spin" aria-hidden="true" />
          <p>Discovering engines...</p>
        </div>
      </>
    );
  }

  return (
    <>
      {moreMenu}
      {(importing || refreshing) && (
        <p className="inset-footnote" role="status">
          {importing ? 'Importing the plugin…' : 'Refreshing plugins…'}
        </p>
      )}
      {error && (
        <div className="settings-callout settings-callout--error" role="alert">
          <span className="settings-callout__text">{error}</span>
        </div>
      )}
      {/* After a failed load the list is empty for the wrong reason; say nothing about it. */}
      {!error && <NoEngineBanner engines={engines} onTurnOn={turnOnEngine} onRetry={retryFirstStart} onLeaveOff={leaveEngineOff} />}
      {/* Same rule and wording as the app-wide banner, from this page's live list (#568). */}
      <EngineVerifyNotice engines={engines} onRefresh={refreshAppState} onEnginesPage />

      <PluginUpdatesGroup model={updates} engines={engines} registryLogos={registryLogos} />

      <SettingsGroup
        id="engines-installed"
        title="Installed"
        focusableHeading
        footnote={engines.length > 0 && updates.status ? <PluginUpdatesFootnote model={updates} /> : undefined}
      >
        {engines.length === 0 ? (
          error
            ? <SettingsRow title="Couldn't load your engines" description="Refresh plugins from the More menu to try again." />
            : <SettingsRow title="No engines installed" description="Add one from the list below." />
        ) : (
          engines.map((engine) => (
            <EngineCard
              key={engine.engine_id}
              engine={engine}
              onUpdate={refreshAppState}
              onShowNotification={onShowNotification}
              settings={settings}
              safeMax={safeMax[engine.engine_id]}
              hardMax={hardMax[engine.engine_id]}
              effectiveCap={engineCaps[engine.engine_id]}
              requestedCap={requestedCaps[engine.engine_id]}
              limitedBy={limitedBy[engine.engine_id]}
              memoryMeasurable={memoryMeasurable}
              onLimitsRefresh={refreshLimits}
              websiteUrl={websiteFor(engine.engine_id)}
              registryLogoUrl={registryLogos[engine.engine_id]}
            />
          ))
        )}
      </SettingsGroup>

      <OfficialRegistryPanel
        onInstallGithubUrl={handleGithubInstall}
        importing={importing}
        installedIds={engines.map((engine) => `tts_${engine.engine_id}`)}
        reloadKey={registryKey}
      />

      <ServerDiagnostics
        onRefresh={refreshAppState}
        footnote="Import a plugin file, refresh plugins, diagnostics and module settings are in the More menu."
      />

      {showLogs && (
        <SettingsGroup id="engines-diagnostics" title="Engine server diagnostics">
          {/* A labelled region, not role="log": streamed lines are not read aloud one by one. */}
          <div className="engines-log" aria-label="Engine server log" role="region" tabIndex={0}>
            {fetchingLogs && !combinedLogs ? (
              <span className="engines-log__loading">
                <Loader2 size={14} className="spin" aria-hidden="true" /> Streaming logs...
              </span>
            ) : combinedLogs || 'No diagnostics captured yet.'}
            <div ref={logsEndRef} aria-hidden="true" />
          </div>
          <button type="button" className="inset-action-row" onClick={() => setShowLogs(false)}>
            Hide diagnostics
          </button>
        </SettingsGroup>
      )}

      <ConfirmModal
        isOpen={installModal.open}
        title="Install TTS Plugin"
        message={installModal.message}
        onConfirm={() => setInstallModal({ open: false, message: '' })}
        onCancel={() => setInstallModal({ open: false, message: '' })}
        confirmText="Understood"
        isAlert={true}
        isDestructive={false}
      />

      <PluginTrustModal
        isOpen={trustModal.open}
        preview={trustModal.preview}
        mode="import"
        onConfirm={handleTrustConfirm}
        onCancel={handleTrustCancel}
      />
    </>
  );
};
