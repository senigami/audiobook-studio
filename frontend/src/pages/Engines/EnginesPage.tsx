import React, { useState, useEffect, useCallback } from 'react';
import { EnginesPanel } from '@/pages/Engines/components/EnginesPanel';
import { HardwareNotice } from '@/pages/Engines/components/HardwareNotice';
import { VoiceModulesPanel } from '@/pages/Engines/components/VoiceModulesPanel';
import { api } from '@/api';
import { ToolbarActions } from '@/app/layout/ToolbarActions';
import '@/pages/Settings/components/SettingsComponents.css';
import type { TtsEngine, Settings } from '@/types';

type EnginesView = 'engines' | 'module-settings';

interface EnginesPageProps {
  startupReady?: boolean;
  onRefresh?: () => void | Promise<void>;
  onShowNotification?: (message: string) => void;
  settings?: Settings;
}

export const EnginesPage: React.FC<EnginesPageProps> = ({ startupReady = true, onRefresh, onShowNotification, settings }) => {
  const [view, setView] = useState<EnginesView>('engines');
  const [engines, setEngines] = useState<TtsEngine[]>([]);
  const [enginesLoading, setEnginesLoading] = useState(false);

  const loadEngines = useCallback(async () => {
    if (!startupReady) return;
    setEnginesLoading(true);
    try {
      const data = await api.fetchEngines();
      if (Array.isArray(data)) setEngines(data);
    } catch {
      // silently degrade — EnginesPanel shows its own error
    } finally {
      setEnginesLoading(false);
    }
  }, [startupReady]);

  useEffect(() => {
    void loadEngines();
  }, [loadEngines]);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([Promise.resolve(onRefresh?.()), loadEngines()]);
  }, [onRefresh, loadEngines]);

  // The Engines settings pane (M5): engines first, then engines to add, then
  // the engine server. Module settings (every engine's settings in one list)
  // opens from the More menu and closes with Done.
  return (
    <section aria-labelledby="engines-title" className="settings-pane">
      <h1 id="engines-title" className="sr-only">Engines</h1>
      {view === 'engines' ? (
        <>
          <HardwareNotice />
          <EnginesPanel
            startupReady={startupReady}
            onRefresh={handleRefreshAll}
            onShowNotification={onShowNotification}
            settings={settings}
            onOpenModuleSettings={() => setView('module-settings')}
          />
        </>
      ) : (
        <>
          <ToolbarActions label="Module settings controls">
            <button type="button" className="settings-row-btn" onClick={() => setView('engines')}>
              Done
            </button>
          </ToolbarActions>
          <h2 className="inset-heading">Module settings</h2>
          <VoiceModulesPanel
            engines={engines}
            loading={enginesLoading}
            onShowNotification={onShowNotification}
            onRefresh={handleRefreshAll}
          />
        </>
      )}
    </section>
  );
};
