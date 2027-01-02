import React, { useMemo } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Settings as AppSettings, SpeakerProfile, TtsEngine } from '@/types';
import {
  SETTINGS_REDIRECTS,
  VALID_SETTINGS_PATHS,
  getActiveSettingsTab,
  normalizeSettingsPath
} from '@/pages/Settings/settingsRouteConfig';
import '@/pages/Settings/components/SettingsComponents.css';
import { GeneralSettingsPanel } from '@/pages/Settings/components/GeneralSettingsPanel';
import { InsightsSettingsPanel } from '@/pages/Settings/components/InsightsSettingsPanel';
import { AboutSettingsPanel } from '@/pages/Settings/components/AboutSettingsPanel';
import { DeveloperSettingsPanel } from '@/pages/Settings/components/DeveloperSettingsPanel';
import { useDevMode } from '@/utils/devMode';
import { useEngineConcurrency } from '@/hooks/useEngineConcurrency';

interface SettingsRouteProps {
  settings: AppSettings | undefined;
  speakerProfiles?: SpeakerProfile[];
  speakers?: import('@/types').Speaker[];
  engines?: TtsEngine[];
  startupReady?: boolean;
  onRefresh: () => void;
  onShowNotification?: (message: string) => void;
}

export const SettingsRoute: React.FC<SettingsRouteProps> = ({
  settings,
  speakerProfiles,
  speakers = [],
  engines = [],
  startupReady: _startupReady = true,
  onRefresh,
  onShowNotification
}) => {
  const { pathname } = useLocation();
  const devMode = useDevMode();
  const { globalSafeMax, globalHardMax, globalCap, globalRunningCap, globalCapIsAuto, memoryMeasurable, refresh: refreshLimits } = useEngineConcurrency();
  const canonicalPathname = useMemo(() => normalizeSettingsPath(pathname), [pathname]);
  const activeTab = useMemo(() => getActiveSettingsTab(canonicalPathname), [canonicalPathname]);

  if (!VALID_SETTINGS_PATHS.has(canonicalPathname)) {
    return <Navigate to="/settings" replace />;
  }
  // Redirect old sub-paths that have been re-homed to standalone pages (R-G).
  const redirectTarget = SETTINGS_REDIRECTS[canonicalPathname];
  if (redirectTarget) {
    return <Navigate to={redirectTarget} replace />;
  }
  // Redirect away from /settings/developer if dev mode is off
  if (activeTab.id === 'developer' && !devMode) {
    return <Navigate to="/settings" replace />;
  }

  // A System Settings pane (M5): the sidebar lists the panes and the window
  // toolbar names this one, so the pane holds only its inset groups.
  return (
    <section aria-labelledby="settings-title" className="settings-pane">
      <h1 id="settings-title" className="sr-only">{activeTab.label}</h1>
      {activeTab.id === 'general' && (
        <GeneralSettingsPanel
          settings={settings}
          speakerProfiles={speakerProfiles}
          speakers={speakers}
          engines={engines}
          onRefresh={onRefresh}
          onShowNotification={onShowNotification}
          globalSafeMax={globalSafeMax}
          globalHardMax={globalHardMax}
          globalCap={globalCap}
          globalRunningCap={globalRunningCap}
          globalCapIsAuto={globalCapIsAuto}
          memoryMeasurable={memoryMeasurable}
          onLimitsRefresh={refreshLimits}
        />
      )}
      {activeTab.id === 'insights' && <InsightsSettingsPanel engines={engines} />}
      {activeTab.id === 'about' && <AboutSettingsPanel onRefresh={onRefresh} />}
      {activeTab.id === 'developer' && <DeveloperSettingsPanel />}
    </section>
  );
};
