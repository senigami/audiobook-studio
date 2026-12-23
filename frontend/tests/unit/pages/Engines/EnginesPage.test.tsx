import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { EnginesPage } from '@/pages/Engines/EnginesPage';
import { PARALLEL_CAP_COPY } from '@/utils/parallelCapCopy';
import { concurrencyFixture } from '../../../helpers/capSafetyFixtures';

vi.mock('@/api', () => ({
  api: {
    fetchEngineConcurrency: vi.fn().mockResolvedValue({ global_cap: 2, global_safe_max: 8, memory_measurable: true, engines: [] }),
    fetchEngines: vi.fn(),
    refreshPlugins: vi.fn(),
    previewEnginePlugin: vi.fn(),
    confirmEnginePlugin: vi.fn(),
    cancelEnginePluginStaging: vi.fn(),
    fetchEngineLogs: vi.fn(),
    fetchHome: vi.fn().mockResolvedValue({ version: '2.0.0', runtime_services: [] }),
    restartTtsServer: vi.fn(),
  },
}));

describe('EnginesPage', () => {
  it('says which enabled engines need verification, under the same rule as the app banner (#568)', async () => {
    const base = {
      version: '1.0.0', local: false, cloud: true, network: true, languages: ['en'], capabilities: ['tts'],
      resource: {}, author: '', homepage: '', can_enable: true, settings_schema: { properties: {} }, current_settings: {},
    };
    vi.mocked(api.fetchEngines).mockResolvedValue([
      { ...base, engine_id: 'elevenlabs', display_name: 'ElevenLabs', status: 'unverified', verified: false, enabled: true,
        verification_error: 'Settings changed. Please re-verify.' },
      { ...base, engine_id: 'xtts', display_name: 'XTTS', status: 'ready', verified: true, enabled: true },
      { ...base, engine_id: 'voxtral', display_name: 'Voxtral', status: 'unverified', verified: false, enabled: false },
    ] as any);

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);

    const notice = await screen.findByTestId('engine-verify-banner');
    expect(notice).toHaveTextContent('ElevenLabs needs to be verified before it can be used.');
    expect(notice).toHaveTextContent('Settings changed. Please re-verify.');
    expect(notice).not.toHaveTextContent('Voxtral');
    expect(screen.queryByRole('link', { name: /engines page/i })).toBeNull();
  });

  it('shows the server reason when a refresh is refused during a render', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([] as any);
    const busy = "Plugins can't be refreshed while a render is in progress. Try again when the queue is idle.";
    vi.mocked(api.refreshPlugins).mockRejectedValue(Object.assign(new Error(busy), { status: 409 }));
    const notify = vi.fn();

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={notify} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh Plugins' }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith(busy));
    expect(notify).not.toHaveBeenCalledWith('Plugin refresh failed.');
  });

  it('keeps the generic message when a refresh fails without a reason', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([] as any);
    vi.mocked(api.refreshPlugins).mockRejectedValue(Object.assign(new Error('Request failed'), { status: 500 }));
    const notify = vi.fn();

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={notify} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh Plugins' }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith('Plugin refresh failed.'));
  });

  it('warns on an engine card whose inherited cap is above the comfortable limit', async () => {
    vi.mocked(api.fetchEngineConcurrency).mockResolvedValue(
      concurrencyFixture({
        engines: [
          { engine_id: 'xtts-local', engine_class: 'gpu', manifest_max: 8, requested_cap: 2, effective_cap: 2, active_count: 0, safe_max: 1, hard_max: 2 },
        ],
      }),
    );
    vi.mocked(api.fetchEngines).mockResolvedValue([
      {
        engine_id: 'xtts-local',
        display_name: 'XTTS Local',
        status: 'ready',
        verified: true,
        enabled: true,
        version: '1.2.3',
        local: true,
        cloud: false,
        network: false,
        languages: ['en'],
        capabilities: ['preview'],
        resource: { gpu: false, vram_mb: 0, cpu_heavy: true },
        author: 'Studio',
        homepage: 'https://example.com/xtts',
        can_enable: true,
        settings_schema: { properties: {} },
        current_settings: {},
      },
    ] as any);

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);

    const warning = await screen.findByText(PARALLEL_CAP_COPY.overComfortableWarning(1));
    expect(warning.closest('[role="status"]')).not.toBeNull();
    expect(
      await screen.findByText('Left empty, this engine uses the Parallel Segment Rendering setting, which is 2 right now.')
    ).toBeInTheDocument();
  });
});
