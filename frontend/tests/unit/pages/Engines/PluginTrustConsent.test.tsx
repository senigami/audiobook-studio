import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { EnginesPanel } from '@/pages/Engines/components/EnginesPanel';

vi.mock('@/api', () => ({
  api: {
    fetchEngineConcurrency: vi.fn().mockResolvedValue({ global_cap: 2, global_safe_max: 8, memory_measurable: true, engines: [] }),
    checkPluginUpdates: vi.fn().mockResolvedValue({ status_version: 1, updates: [], checked_at: null, last_check_failed: false }),
    fetchPluginUpdates: vi.fn().mockResolvedValue({ status_version: 1, updates: [], checked_at: null, last_check_failed: false }),
    fetchEngines: vi.fn().mockResolvedValue([]),
    fetchOfficialPluginRegistry: vi.fn().mockResolvedValue([]),
    previewGithubEnginePlugin: vi.fn(),
    confirmEnginePlugin: vi.fn(),
    cancelEnginePluginStaging: vi.fn().mockResolvedValue({}),
    fetchEngineLogs: vi.fn(),
  },
}));

const REPO = 'https://github.com/someone/acme-tts.git';

async function startInstall(official: boolean) {
  vi.mocked(api.previewGithubEnginePlugin).mockResolvedValue({
    ok: true,
    staging_token: 'tok-1',
    engine_id: 'acme',
    display_name: 'Acme TTS',
    version: '1.0.0',
    requirements: [],
    official,
  });
  render(<EnginesPanel startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
  const input = await screen.findByPlaceholderText('https://github.com/owner/repo.git');
  fireEvent.change(input, { target: { value: REPO } });
  fireEvent.click(await screen.findByRole('button', { name: 'Install plugin from GitHub URL' }));
  return screen.findByRole('dialog');
}

describe('plugin trust warning (GitHub install)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the Community badge and names the repo in the consent dialog', async () => {
    const dialog = await startInstall(false);
    expect(dialog).toHaveTextContent('Community');
    expect(screen.getByTestId('plugin-trust-source')).toHaveTextContent('Community. Not reviewed');
    expect(screen.getByTestId('plugin-trust-repo')).toHaveTextContent(REPO);
  });

  it('Cancel discards the staged plugin and never confirms (no code loads)', async () => {
    await startInstall(false);
    fireEvent.click(screen.getByText('Cancel'));
    await waitFor(() => expect(api.cancelEnginePluginStaging).toHaveBeenCalledWith('tok-1'));
    expect(api.confirmEnginePlugin).not.toHaveBeenCalled();
  });
});
