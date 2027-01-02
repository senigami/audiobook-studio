import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { EnginesPanel } from '@/pages/Engines/components/EnginesPanel';

vi.mock('@/api', () => ({
  api: {
    fetchEngineConcurrency: vi.fn().mockResolvedValue({ global_cap: 2, global_safe_max: 8, memory_measurable: true, engines: [] }),
    checkPluginUpdates: vi.fn().mockResolvedValue({ status_version: 1, updates: [], checked_at: null, last_check_failed: false }),
    fetchPluginUpdates: vi.fn().mockResolvedValue({ status_version: 1, updates: [], checked_at: null, last_check_failed: false }),
    fetchEngines: vi.fn(),
    fetchOfficialPluginRegistry: vi.fn(),
    previewGithubEnginePlugin: vi.fn(),
    confirmEnginePlugin: vi.fn(),
    cancelEnginePluginStaging: vi.fn().mockResolvedValue({}),
    fetchEngineLogs: vi.fn(),
  },
}));

const engine = (engine_id: string, display_name: string) => ({
  engine_id, display_name, status: 'ready', verified: true, enabled: true, version: '1.0.0',
  local: false, cloud: true, network: true, languages: ['en'], capabilities: ['tts'], resource: {},
  author: '', homepage: '', can_enable: true, settings_schema: { properties: {} },
});

const entry = (id: string, homepage: string, repo_url: string) => ({
  id, name: id, version: '1.0.0', trust_level: 'official', commit: 'a'.repeat(40), homepage, repo_url,
});

describe('Engines page Website row (registry wiring)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('links an official plugin to its registry homepage, matched by tts_<engine_id>', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([engine('voxtral', 'Voxtral')] as any);
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([
      entry('tts_voxtral', 'https://github.com/senigami/studio-tts-voxtral', 'https://github.com/senigami/studio-tts-voxtral.git'),
    ]);
    render(<EnginesPanel startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Voxtral', expanded: false }));
    const link = await screen.findByRole('link', { name: /^Website, github\.com\/senigami\/studio-tts-voxtral/ });
    expect(link).toHaveAttribute('href', 'https://github.com/senigami/studio-tts-voxtral');
  });

  it('never turns a non-http homepage into a link; falls back to an http(s) repo_url', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([engine('voxtral', 'Voxtral'), engine('acme', 'Acme')] as any);
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([
      entry('tts_voxtral', 'javascript:alert(1)', 'https://github.com/senigami/studio-tts-voxtral.git'),
      entry('tts_acme', 'javascript:alert(1)', 'data:text/html,hi'),
    ]);
    render(<EnginesPanel startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Voxtral', expanded: false }));
    fireEvent.click(await screen.findByRole('button', { name: 'Acme', expanded: false }));
    const link = await screen.findByRole('link', { name: /^Website, / });
    expect(link).toHaveAttribute('href', 'https://github.com/senigami/studio-tts-voxtral.git');
    // Only one Website link: the acme entry has no http(s) address, so it gets none.
    expect(screen.getAllByRole('link', { name: /^Website, / })).toHaveLength(1);
    expect(screen.getAllByText('Website')).toHaveLength(1);
  });

  it('an installed engine shows its own logo first, then the registry logo, then its letter', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([
      { ...engine('voxtral', 'Voxtral'), logo_url: '/api/engines/voxtral/assets/assets/logo.svg' },
      engine('acme', 'Acme'),
      engine('plain', 'Plain'),
    ] as any);
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([
      { ...entry('tts_voxtral', '', ''), logo_url: '/api/engines/registry/tts_voxtral/logo' },
      { ...entry('tts_acme', '', ''), logo_url: '/api/engines/registry/tts_acme/logo' },
    ]);
    render(<EnginesPanel startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
    const tile = async (name: string) =>
      (await screen.findByRole('button', { name, expanded: false })).closest('.engine-row__summary')!.querySelector('.inset-nav-row__icon')!;
    await waitFor(async () =>
      expect((await tile('Acme')).querySelector('img')).toHaveAttribute('src', '/api/engines/registry/tts_acme/logo'));
    expect((await tile('Voxtral')).querySelector('img')).toHaveAttribute('src', '/api/engines/voxtral/assets/assets/logo.svg');
    expect((await tile('Plain')).querySelector('img')).toBeNull();
    expect((await tile('Plain')).textContent).toBe('P');
  });
});
