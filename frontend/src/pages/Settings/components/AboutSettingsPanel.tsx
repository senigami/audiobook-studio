import React, { useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import type { TtsEngine, RenderStats, RuntimeService } from '@/types';
import { api } from '@/api';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { CreditsCard } from '@/pages/Settings/components/CreditsCard';
import { useDevMode } from '@/utils/devMode';

export const AboutSettingsPanel: React.FC<{ onRefresh?: () => void | Promise<void> }> = ({ onRefresh }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const devMode = useDevMode();

  useEffect(() => {
    const loadStatus = async () => {
      try {
        const home = await api.fetchHome();
        setData(home);
      } catch (err) {
        console.error('Failed to load about data', err);
      } finally {
        setLoading(false);
      }
    };
    loadStatus();
  }, []);

  if (loading) {
    return (
      <>
        <div className="settings-loading" role="status">
          <RefreshCw size={20} className="spin" aria-hidden="true" />
          <p>Gathering system info...</p>
        </div>
        <CreditsCard />
      </>
    );
  }

  const renderStats: RenderStats = data?.render_stats || {};
  // "Backend API" is an internal service row (the studio process itself);
  // it carries no user-actionable information, so gate it behind Developer
  // Mode along with the other internals rows below. "TTS Server" stays
  // always visible — its health + Restart control is genuinely useful.
  const runtimeServices: RuntimeService[] = (data?.runtime_services || []).filter(
    (service: RuntimeService) => devMode || service.label !== 'Backend API'
  );
  const engineList: TtsEngine[] = data?.engines || [];
  const audioDurationSeconds = typeof renderStats.audio_duration_seconds === 'number' ? renderStats.audio_duration_seconds : 0;
  const renderWordCount = typeof renderStats.word_count === 'number' ? renderStats.word_count : 0;
  const renderChars = typeof renderStats.chars === 'number' ? renderStats.chars : 0;
  const engineLabels = engineList.map((engine) => engine.display_name).filter(Boolean);
  const enginePluginValue = engineList.length > 0 ? `${engineList.length} loaded` : 'None loaded';
  const enginePluginSummary = engineLabels.length > 0 ? engineLabels.join(' · ') : 'Refresh plugins on the Engines pane to find engines.';
  
  const formatDurationSmart = (seconds: number) => {
    const totalMinutes = Math.max(0, Math.round(seconds / 60));
    if (totalMinutes <= 0) return '0m';
    const days = Math.floor(totalMinutes / (24 * 60));
    const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
    const minutes = totalMinutes % 60;
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  };
  
  const formatSinceDate = (timestamp?: number | null) => {
    if (!timestamp) return 'the first render';
    return `${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(timestamp * 1000))}`;
  };

  const refreshHome = async () => {
    const home = await api.fetchHome();
    setData(home);
    await Promise.resolve(onRefresh?.());
  };

  const resetTally = async () => {
    try {
      await api.resetRenderStats();
      await refreshHome();
    } catch (err) {
      console.error('Failed to reset render stats', err);
    }
  };

  const restartService = async () => {
    try {
      await api.restartTtsServer();
      await refreshHome();
    } catch (err) {
      console.error('Failed to restart TTS Server', err);
    }
  };

  // About as a System Settings pane (M5): version and engines first, then the
  // tally and the diagnostics in their own groups, then credits and licences.
  return (
    <>
      <SettingsGroup id="about-studio" title="Audiobook Studio">
        <SettingsRow title="Version" control={<span className="settings-value">{data?.version || '2.0.0'}</span>} />
        <SettingsRow
          title="Engines"
          description={enginePluginSummary}
          control={<span className="settings-value">{enginePluginValue}</span>}
        />
      </SettingsGroup>

      <SettingsGroup
        id="about-tally"
        title="Production tally"
        footnote={`Counting since ${formatSinceDate(renderStats.since_timestamp)}. Resetting starts a new count from now and keeps every past render.`}
      >
        <SettingsRow title="Audio" control={<span className="settings-value">{formatDurationSmart(audioDurationSeconds)}</span>} />
        <SettingsRow title="Words" control={<span className="settings-value">{renderWordCount.toLocaleString()}</span>} />
        <SettingsRow title="Characters" control={<span className="settings-value">{renderChars.toLocaleString()}</span>} />
        <button type="button" className="inset-action-row" onClick={resetTally}>
          Reset tally
        </button>
      </SettingsGroup>

      <SettingsGroup id="about-diagnostics" title="Diagnostics">
        <SettingsRow
          title="Local access"
          description="This computer only"
          control={<span className="settings-value">{data?.system_info?.local_url || 'Unavailable'}</span>}
        />
        <SettingsRow
          title="Network access"
          description={data?.system_info?.network_url ? 'Other devices on your network' : "Couldn't find a network address"}
          control={<span className="settings-value">{data?.system_info?.network_url || 'Unavailable'}</span>}
        />
        {devMode && (
          <SettingsRow
            title="Frontend client"
            description={typeof window !== 'undefined' && navigator.onLine ? 'Online' : 'Offline'}
            control={<span className="settings-value">{typeof window !== 'undefined' ? window.location.origin : 'Browser session'}</span>}
          />
        )}
        {devMode && (
          <SettingsRow
            title="Backend runtime"
            description="Service bridge"
            control={<span className="settings-value">{data?.system_info?.backend_mode || 'Single process'}</span>}
          />
        )}
        {devMode && (
          <SettingsRow
            title="Orchestrator"
            control={<span className="settings-value">{data?.system_info?.orchestrator || 'Studio 2.0'}</span>}
          />
        )}
        {runtimeServices.map((service) => {
          const statusLabel = service.status || (service.healthy ? 'healthy' : 'unhealthy');
          return (
            <SettingsRow
              key={service.id}
              title={service.label}
              description={
                (service.url ? `${service.url}${service.port ? ` · port ${service.port}` : ''}` : 'Not launched')
                + (service.message ? ` · ${service.message}` : '')
              }
              control={
                <>
                  <StatusCapsule tone={service.healthy ? 'success' : 'warning'}>{sentenceCase(statusLabel)}</StatusCapsule>
                  {service.can_restart && (
                    <button type="button" className="settings-row-btn" onClick={restartService}>
                      Restart
                    </button>
                  )}
                </>
              }
            />
          );
        })}
      </SettingsGroup>

      <CreditsCard />
    </>
  );
};

/** "healthy" -> "Healthy": status words from the server read as sentence case. */
function sentenceCase(text: string): string {
  const spaced = text.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
