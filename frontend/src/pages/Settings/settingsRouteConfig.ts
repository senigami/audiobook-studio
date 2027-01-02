export type SettingsTabId = 'general' | 'insights' | 'about' | 'developer';

export interface SettingsTab {
  id: SettingsTabId;
  label: string;
  path: string;
  devOnly?: boolean;
}

/**
 * Settings panes served by this route: General / Insights / About / Developer (dev-gated).
 * The sidebar lists them as rows with the Engines (/engines) and Outside apps
 * (/integrations) panes, which keep their own routes (M5).
 * Old bookmark paths (/settings/engines, /settings/api) redirect — see SETTINGS_REDIRECTS.
 */
export const SETTINGS_TABS: SettingsTab[] = [
  {
    id: 'general',
    label: 'General',
    path: '/settings',
  },
  {
    id: 'insights',
    label: 'Insights',
    path: '/settings/insights',
  },
  {
    id: 'about',
    label: 'About',
    path: '/settings/about',
  },
  {
    id: 'developer',
    label: 'Developer',
    path: '/settings/developer',
    devOnly: true,
  },
];

/**
 * Old Settings sub-paths that now redirect to standalone pages (R-G: old routes keep working).
 * Key = old path; value = redirect target.
 */
export const SETTINGS_REDIRECTS: Record<string, string> = {
  '/settings/engines': '/engines',
  '/settings/api': '/integrations',
};

export const VALID_SETTINGS_PATHS = new Set([
  ...SETTINGS_TABS.map((tab) => tab.path),
  ...Object.keys(SETTINGS_REDIRECTS),
]);

export const getActiveSettingsTab = (pathname: string): SettingsTab => {
  return SETTINGS_TABS.find((tab) => tab.path === pathname) ?? SETTINGS_TABS[0];
};

export const normalizeSettingsPath = (pathname: string) => {
  if (!pathname) {
    return '/settings';
  }
  const normalized = pathname.replace(/\/+$/, '');
  return normalized || '/';
};
