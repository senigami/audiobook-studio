/**
 * GeneralSettingsPanelDevMode.test.tsx
 *
 * Tests that the Developer Mode toggle in General Settings correctly flips
 * localStorage and causes the sidebar's Developer settings pane to appear/disappear.
 *
 * Mocks: localStorage (external storage), fetch (external network).
 * Does NOT mock devMode or GeneralSettingsPanel.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SettingsRoute } from '@/pages/Settings/SettingsRoute';
import { NavRail } from '@/app/layout/NavRail';
import { STORAGE_KEY } from '@/utils/devMode';

vi.mock('@/api', () => ({
  api: {
    fetchEngineConcurrency: vi.fn().mockResolvedValue({ global_cap: 2, global_safe_max: 8, memory_measurable: true, engines: [] }),
    fetchHome: vi.fn().mockResolvedValue({ version: '2.0.0', engines: [], render_stats: {}, runtime_services: [], system_info: {} }),
    fetchEngines: vi.fn().mockResolvedValue([]),
    refreshPlugins: vi.fn(),
    updateEngineSettings: vi.fn(),
    clearEngineSetting: vi.fn(),
    resetEngineCalibration: vi.fn(),
    verifyEngine: vi.fn(),
    installEngineDependencies: vi.fn(),
    fetchEngineRequirements: vi.fn().mockResolvedValue({ ok: true, requirements: [] }),
    removeEnginePlugin: vi.fn(),
    fetchEngineLogs: vi.fn(),
    installPlugin: vi.fn(),
    resetRenderStats: vi.fn(),
    restartTtsServer: vi.fn(),
    importEnginePlugin: vi.fn(),
    previewEnginePlugin: vi.fn(),
    confirmEnginePlugin: vi.fn(),
    cancelEnginePluginStaging: vi.fn(),
  },
}));

const defaultProps = {
  settings: { safe_mode: false } as any,
  speakerProfiles: [] as any,
  speakers: [] as any,
  engines: [] as any,
  onRefresh: vi.fn(),
  onShowNotification: vi.fn(),
};

describe('GeneralSettingsPanel Developer Mode toggle', () => {
  beforeEach(() => {
    localStorage.clear();
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as any;
  });

  afterEach(() => {
    localStorage.clear();
  });

  // The Developer pane is listed in the sidebar's Settings group, so render
  // the rail beside the route to see it appear.
  const renderWithRail = () =>
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <NavRail />
        <SettingsRoute {...defaultProps} />
      </MemoryRouter>
    );

  const devToggle = () => screen.getByRole('switch', { name: 'Developer mode' });
  const developerPane = () =>
    within(screen.getByRole('group', { name: 'Settings' })).queryByRole('button', { name: 'Developer' });

  it('Developer toggle is OFF by default and the Developer pane is absent', () => {
    renderWithRail();

    expect(devToggle().getAttribute('aria-checked')).toBe('false');
    expect(developerPane()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('clicking the Developer mode switch writes true to localStorage and lists the Developer pane', async () => {
    renderWithRail();

    fireEvent.click(devToggle());

    expect(localStorage.getItem(STORAGE_KEY)).toBe('true');
    await waitFor(() => expect(developerPane()).not.toBeNull());
  });

  it('turning Developer mode off again removes the Developer pane', async () => {
    localStorage.setItem(STORAGE_KEY, 'true');

    renderWithRail();

    expect(developerPane()).not.toBeNull();
    expect(devToggle().getAttribute('aria-checked')).toBe('true');
    fireEvent.click(devToggle());

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    await waitFor(() => expect(developerPane()).toBeNull());
  });
});
