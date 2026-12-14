/**
 * AboutSettingsPanelCredits.test.tsx
 *
 * The Credits card is static: it must show while the About data is still
 * loading and when loading has finished.
 * Mocks: the network boundary (@/api.fetchHome). Does NOT mock AboutSettingsPanel or CreditsCard.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { AboutSettingsPanel } from '@/pages/Settings/components/AboutSettingsPanel';

vi.mock('@/api', () => ({
  api: {
    fetchHome: vi.fn(),
    resetRenderStats: vi.fn(),
    restartTtsServer: vi.fn(),
  },
}));

const renderPanel = () =>
  render(
    <MemoryRouter>
      <AboutSettingsPanel />
    </MemoryRouter>,
  );

describe('AboutSettingsPanel credits', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.fetchHome).mockReset();
  });

  it('shows the Credits card while the About data is still loading', () => {
    vi.mocked(api.fetchHome).mockReturnValue(new Promise(() => {}) as never);
    renderPanel();
    expect(screen.getByText('Gathering system info...')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Credits' })).toBeInTheDocument();
  });

  it('shows the Credits card after the About data has loaded', async () => {
    vi.mocked(api.fetchHome).mockResolvedValue({
      version: '2.0.0',
      engines: [],
      render_stats: {},
      runtime_services: [],
      system_info: {},
    } as never);
    renderPanel();
    expect(await screen.findByText('Studio Version')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Credits' })).toBeInTheDocument();
  });

  it('shows the Credits card even when the About data fails to load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchHome).mockRejectedValue(new Error('backend down'));
    renderPanel();
    expect(await screen.findByText('Studio Version')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Credits' })).toBeInTheDocument();
  });
});
