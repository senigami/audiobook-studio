import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { EnginesPage } from '@/pages/Engines/EnginesPage';
import { PARALLEL_CAP_COPY } from '@/utils/parallelCapCopy';
import { concurrencyFixture } from '../../../helpers/capSafetyFixtures';

vi.mock('@/api', () => ({
  api: {
    fetchEngineConcurrency: vi.fn().mockResolvedValue({ global_cap: 2, global_safe_max: 8, memory_measurable: true, engines: [] }),
    checkPluginUpdates: vi.fn().mockResolvedValue({ status_version: 1, updates: [], checked_at: null, last_check_failed: false }),
    fetchPluginUpdates: vi.fn().mockResolvedValue({ status_version: 1, updates: [], checked_at: null, last_check_failed: false }),
    fetchEngines: vi.fn(),
    refreshPlugins: vi.fn(),
    previewEnginePlugin: vi.fn(),
    confirmEnginePlugin: vi.fn(),
    cancelEnginePluginStaging: vi.fn(),
    fetchEngineLogs: vi.fn(),
    fetchHome: vi.fn().mockResolvedValue({ version: '2.0.0', runtime_services: [] }),
    restartTtsServer: vi.fn(),
    updateEngineSettings: vi.fn(),
    verifyEngine: vi.fn(),
    fetchOfficialPluginRegistry: vi.fn().mockResolvedValue([]),
  },
}));

/** Opens the toolbar's More menu and picks an item. */
async function chooseFromMoreMenu(item: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'More actions for Engines' }));
  const matches = await screen.findAllByRole('button', { name: item });
  // The menu is portaled to the end of the body, after any in-page button of the same name.
  fireEvent.click(matches[matches.length - 1]);
}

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
    await chooseFromMoreMenu('Refresh plugins');

    await waitFor(() => expect(notify).toHaveBeenCalledWith(busy));
    expect(notify).not.toHaveBeenCalledWith('Plugin refresh failed.');
  });

  it('keeps the generic message when a refresh fails without a reason', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([] as any);
    vi.mocked(api.refreshPlugins).mockRejectedValue(Object.assign(new Error('Request failed'), { status: 500 }));
    const notify = vi.fn();

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={notify} />);
    await chooseFromMoreMenu('Refresh plugins');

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

  it('puts engines first and the engine server last', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([] as any);

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);

    const headings = (await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent);
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
        'Installed',
        'Available to add',
        'Engine server',
      ]),
    );
    expect(headings[0]).toBe('Installed');
  });

  it('shows and hides the engine server log from the More menu', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([] as any);
    vi.mocked(api.fetchEngineLogs).mockResolvedValue({ logs: 'line one from the server' } as any);

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
    expect(screen.queryByRole('region', { name: 'Engine server log' })).toBeNull();

    await chooseFromMoreMenu('Show diagnostics');
    expect(await screen.findByRole('region', { name: 'Engine server log' })).toBeInTheDocument();

    await chooseFromMoreMenu('Hide diagnostics');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Engine server log' })).toBeNull());
  });

  it('opens the plugin file picker from the More menu', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([] as any);
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
    await chooseFromMoreMenu('Import plugin file…');

    expect(pick).toHaveBeenCalledTimes(1);
    expect(pick.mock.contexts[0]).toBe(screen.getByLabelText('Plugin file'));
    pick.mockRestore();
  });

  it('turns XTTS on from the "No engine is on" banner after checking it, and never offers Mixed', async () => {
    const base = {
      version: '1.0.0', network: false, languages: ['en'], capabilities: ['tts'], resource: {}, author: '', homepage: '',
      settings_schema: { properties: {} }, current_settings: {}, enabled: false,
    };
    const engines = [
      { ...base, engine_id: 'mixed', display_name: 'Mixed', local: true, cloud: false, status: 'unverified', verified: false,
        can_enable: false, behavior: { features: ['delegation_only'] } },
      { ...base, engine_id: 'xtts', display_name: 'XTTS', local: true, cloud: false, status: 'unverified', verified: false,
        can_enable: false },
    ];
    vi.mocked(api.fetchEngines).mockResolvedValue(engines as any);
    vi.mocked(api.verifyEngine).mockResolvedValue({ ok: true } as any);
    vi.mocked(api.updateEngineSettings).mockResolvedValue({ ok: true } as any);
    const notify = vi.fn();

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={notify} />);

    const banner = await screen.findByTestId('no-engine-banner');
    expect(banner).toHaveTextContent('No engine is on');
    expect(banner).toHaveTextContent('XTTS runs on this computer and needs no account.');
    fireEvent.click(within(banner).getByRole('button', { name: 'Turn on XTTS' }));

    await waitFor(() => expect(api.updateEngineSettings).toHaveBeenCalledWith('xtts', { enabled: true }));
    expect(api.verifyEngine).toHaveBeenCalledWith('xtts');
    expect(vi.mocked(api.verifyEngine).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.updateEngineSettings).mock.invocationCallOrder[0],
    );
    expect(notify).toHaveBeenCalledWith('XTTS enabled.');
  });

  it('does not turn the engine on when its check fails', async () => {
    const engine = {
      engine_id: 'xtts', display_name: 'XTTS', local: true, cloud: false, status: 'unverified', verified: false, enabled: false,
      can_enable: false, version: '1.0.0', settings_schema: { properties: {} }, current_settings: {},
    };
    vi.mocked(api.fetchEngines).mockResolvedValue([engine] as any);
    vi.mocked(api.verifyEngine).mockResolvedValue({ ok: false, error: 'model missing' } as any);
    vi.mocked(api.updateEngineSettings).mockClear();
    const notify = vi.fn();

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={notify} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on XTTS' }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith('Verification failed: model missing'));
    expect(api.updateEngineSettings).not.toHaveBeenCalled();
  });

  it('does not claim no engine is on when the engine list failed to load', async () => {
    vi.mocked(api.fetchEngines).mockRejectedValue(new Error('down'));

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('no-engine-banner')).toBeNull();
    expect(screen.queryByText('No engines installed')).toBeNull();
  });

  it('asks the registry again when plugins are refreshed', async () => {
    // With an engine listed the pane stays mounted through the refresh, so only
    // an explicit reload asks the registry again.
    vi.mocked(api.fetchEngines).mockResolvedValue([
      { engine_id: 'xtts', display_name: 'XTTS', local: true, cloud: false, status: 'ready', verified: true, enabled: true,
        can_enable: true, version: '1.0.0', settings_schema: { properties: {} }, current_settings: {} },
    ] as any);
    vi.mocked(api.refreshPlugins).mockResolvedValue({ ok: true } as any);
    vi.mocked(api.fetchOfficialPluginRegistry).mockClear();

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
    // On load the registry is read twice: the Available to add list and the Website rows.
    await waitFor(() => expect(api.fetchOfficialPluginRegistry).toHaveBeenCalledTimes(2));

    await chooseFromMoreMenu('Refresh plugins');
    await waitFor(() => expect(api.fetchOfficialPluginRegistry).toHaveBeenCalledTimes(4));
  });

  it('says the check failed, not the switch, when the banner fix fails to verify, and refreshes the rows', async () => {
    const engine = {
      engine_id: 'xtts', display_name: 'XTTS', local: true, cloud: false, status: 'unverified', verified: false, enabled: false,
      can_enable: false, version: '1.0.0', settings_schema: { properties: {} }, current_settings: {},
    };
    vi.mocked(api.fetchEngines).mockResolvedValue([engine] as any);
    vi.mocked(api.verifyEngine).mockRejectedValue(new Error('timeout'));
    const notify = vi.fn();

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={notify} />);
    await screen.findByRole('button', { name: 'Turn on XTTS' });
    const fetchesBefore = vi.mocked(api.fetchEngines).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Turn on XTTS' }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith("Couldn't check XTTS."));
    await waitFor(() => expect(vi.mocked(api.fetchEngines).mock.calls.length).toBeGreaterThan(fetchesBefore));
  });

  it('moves focus to the Module settings heading and back to the Installed heading on Done', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([] as any);

    render(<EnginesPage startupReady={true} onRefresh={vi.fn()} onShowNotification={vi.fn()} />);
    await chooseFromMoreMenu('Module settings');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Module settings' })).toHaveFocus());

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Installed' })).toHaveFocus());
  });
});
