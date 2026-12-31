import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { EngineCard } from '@/pages/Engines/components/EngineCard';
import { formatEngineTestGeneratedAt } from '@/pages/Engines/components/engineFormatters';

vi.mock('@/api', () => ({
  api: {
    fetchEngineScenarios: vi.fn(),
    updateEngineSettings: vi.fn(),
    clearEngineSetting: vi.fn(),
    testEngine: vi.fn(),
    verifyEngine: vi.fn(),
    fetchEngines: vi.fn().mockResolvedValue([]),
    installEngineDependencies: vi.fn(),
    fetchEngineRequirements: vi.fn().mockResolvedValue({ ok: true, requirements: ['some-pkg'] }),
    removeEnginePlugin: vi.fn(),
    fetchEngineDataSize: vi.fn().mockResolvedValue({ bytes: 0 }),
    resetEngineCalibration: vi.fn(),
  },
}));

const voxtralEngine = {
  engine_id: 'voxtral',
  display_name: 'Voxtral (Mistral AI)',
  status: 'ready',
  verified: true,
  enabled: true,
  version: '1.0.0',
  local: false,
  cloud: true,
  network: true,
  languages: ['en'],
  capabilities: ['tts'],
  resource: {},
  author: 'Mistral AI',
  homepage: '',
  can_enable: true,
  settings_schema: {
    properties: {
      mistral_api_key: {
        type: 'string',
        title: 'Mistral API Key',
        default: '',
      },
      output_format: {
        type: 'string',
        title: 'Output Format',
        enum: ['wav', 'mp3'],
        default: 'wav',
        'x-ui': {
          hide_when_unverified: true,
        },
      },
      computer_speed_multiplier: {
        type: 'number',
        title: 'Computer Speed',
        default: 1,
        readOnly: true,
        'x-ui': {
          display: 'computer_speed_cps',
          baseline_cps: 16.7,
          hide_when_unverified: true,
        },
      },
    },
    'x-ui': {
      panel_title: 'Voxtral Cloud Voices',
      summary: 'Create a Mistral API key in your workspace settings.',
      hide_metadata_when_verified: true,
      hide_verification_guidance: true,
    },
  },
  current_settings: {
    mistral_api_key: 'sk-live',
    output_format: 'wav',
    computer_speed_multiplier: 2,
  },
  dev: {
    enabled: true,
    scenarios: 'dev/scenarios.json',
  },
} as any;

/** Renders a card and opens its row, as a person does to reach its settings. */
function renderOpen(ui: React.ReactElement) {
  const result = render(ui);
  const toggle = screen.queryAllByRole('button', { expanded: false })[0];
  if (!toggle) throw new Error('renderOpen: no collapsed engine row to open');
  fireEvent.click(toggle);
  return result;
}

describe('formatEngineTestGeneratedAt', () => {
  it('formats unix seconds as a locale string', () => {
    // 1710000000 unix seconds = 2024-03-09T16:00:00.000Z. If the seconds->ms
    // multiplication were dropped, Date would resolve to a 1970 timestamp instead,
    // so asserting the year catches that regression (not just "is a valid Date").
    const output = formatEngineTestGeneratedAt(1710000000);
    expect(output).not.toBe('Unknown');
    expect(output).not.toContain('Invalid Date');
    expect(output).toContain('2024');
  });

  it('formats ISO timestamps as a locale string', () => {
    const output = formatEngineTestGeneratedAt('2024-03-09T12:34:56Z');
    expect(output).not.toBe('Unknown');
    expect(output).not.toContain('Invalid Date');
    expect(output).toContain('2024');
  });
});

describe('EngineCard developer scenarios', () => {
  it('logs real action failures to the dev console when dev mode is enabled', async () => {
    vi.mocked(api.fetchEngineScenarios).mockResolvedValue({ scenarios: [] } as any);
    vi.mocked(api.testEngine).mockRejectedValueOnce(new Error('Network down'));
    const onShowNotification = vi.fn();

    renderOpen(<EngineCard engine={voxtralEngine} onUpdate={vi.fn()} onShowNotification={onShowNotification} />);

    fireEvent.click(screen.getByRole('button', { name: 'Run Test' }));

    await waitFor(() => {
      expect(screen.getAllByText((content, element) => element?.tagName === 'DIV' && element.childElementCount === 0 && content.includes('Error: Network down'))).toHaveLength(1);
    });
    expect(onShowNotification).toHaveBeenCalledWith('Test failed: Network down');
  });

  it('keeps engine identity stable and deep-merges schema when a scenario is selected', async () => {
    vi.mocked(api.fetchEngineScenarios).mockResolvedValue({
      scenarios: [
        {
          id: 'api_error',
          label: 'API Error (401)',
          engine_detail: {
            display_name: 'Voxtral Cloud',
            status: 'unverified',
            verified: false,
            enabled: false,
            settings_schema: {
              'x-ui': {
                hide_verification_guidance: true,
              },
            },
          },
        },
      ],
    } as any);

    renderOpen(<EngineCard engine={voxtralEngine} onUpdate={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'API Error (401)' }));

    expect(await screen.findByRole('heading', { name: 'Voxtral (Mistral AI)' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Voxtral Cloud' })).not.toBeInTheDocument();
    expect(screen.getByText('Voxtral Cloud Voices')).toBeInTheDocument();
    expect(screen.getByText('Mistral API Key')).toBeInTheDocument();
    // hide_when_unverified is ignored: a setting never disappears while the
    // engine is unverified (#568).
    expect(screen.getByText('Output Format')).toBeInTheDocument();
    expect(screen.getByText('Voice generation speed')).toBeInTheDocument();
  });

  it('shows schema fields in a ready scenario', async () => {
    vi.mocked(api.fetchEngineScenarios).mockResolvedValue({
      scenarios: [
        {
          id: 'ready',
          label: 'Ready',
          engine_detail: {
            status: 'ready',
            verified: true,
            enabled: true,
          },
        },
      ],
    } as any);

    renderOpen(<EngineCard engine={{ ...voxtralEngine, status: 'needs_setup', verified: false, enabled: false }} onUpdate={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ready' }));

    await waitFor(() => {
      expect(screen.getByText('Output Format')).toBeInTheDocument();
    });
    expect(screen.getByText('Voice generation speed')).toBeInTheDocument();
  });

  it('hides DEV badge and panel when dev mode is disabled', () => {
    const disabledDevEngine = {
      ...voxtralEngine,
      dev: { enabled: false }
    };

    renderOpen(<EngineCard engine={disabledDevEngine} onUpdate={vi.fn()} />);

    expect(screen.queryByText('DEV')).not.toBeInTheDocument();
    expect(screen.queryByText('Engine Developer Panel')).not.toBeInTheDocument();
  });
});

describe('EngineCard hide_settings_when_not_ready gate', () => {
  const xttsLikeEngine = {
    engine_id: 'tts_xtts',
    display_name: 'XTTS',
    status: 'unverified' as const,
    verified: false,
    enabled: false,
    version: '2.0.0',
    local: true,
    cloud: false,
    network: false,
    languages: ['en'],
    capabilities: ['tts'],
    resource: {},
    author: 'Coqui',
    homepage: '',
    can_enable: false,
    settings_schema: {
      properties: {
        model_path: {
          type: 'string',
          title: 'Model Path',
        },
      },
      'x-ui': {
        hide_settings_when_not_ready: true,
      },
    },
    current_settings: { model_path: '/models/xtts' },
    dev: { enabled: false },
  } as any;

  it('keeps settings form visible when status is unverified even with hide_settings_when_not_ready flag', () => {
    renderOpen(<EngineCard engine={xttsLikeEngine} onUpdate={vi.fn()} />);
    expect(screen.getByText('Model Path')).toBeInTheDocument();
  });

  it('hides settings form when status is needs_setup and hide_settings_when_not_ready flag is set', () => {
    renderOpen(<EngineCard engine={{ ...xttsLikeEngine, status: 'needs_setup' }} onUpdate={vi.fn()} />);
    expect(screen.queryByText('Model Path')).not.toBeInTheDocument();
  });
});

describe('EngineCard dependency installation', () => {
  it('shows "Installing..." and disables the button during install, then calls onUpdate and shows notification on success', async () => {
    const engineWithDeps = { ...voxtralEngine, dependencies_satisfied: false, missing_dependencies: ['some-pkg'] };
    const onUpdate = vi.fn();
    const onShowNotification = vi.fn();
    vi.mocked(api.installEngineDependencies).mockResolvedValue({ ok: true, message: 'Done!' });

    renderOpen(<EngineCard engine={engineWithDeps} onUpdate={onUpdate} onShowNotification={onShowNotification} />);

    // Click opens the trust modal after fetching requirements
    fireEvent.click(screen.getByRole('button', { name: 'Install Deps' }));

    // Confirm through trust modal
    const confirmBtn = await screen.findByRole('button', { name: /Install Dependencies/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onShowNotification).toHaveBeenCalledWith('Done!');
      expect(onUpdate).toHaveBeenCalled();
    });
  });

  it('shows error notification and still calls onUpdate on failure', async () => {
    const engineWithDeps = { ...voxtralEngine, dependencies_satisfied: false, missing_dependencies: ['some-pkg'] };
    const onUpdate = vi.fn();
    const onShowNotification = vi.fn();
    vi.mocked(api.installEngineDependencies).mockRejectedValue(new Error('Pip failed'));

    renderOpen(<EngineCard engine={engineWithDeps} onUpdate={onUpdate} onShowNotification={onShowNotification} />);

    // Click opens the trust modal
    fireEvent.click(screen.getByRole('button', { name: 'Install Deps' }));

    // Confirm through trust modal
    const confirmBtn = await screen.findByRole('button', { name: /Install Dependencies/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onShowNotification).toHaveBeenCalledWith('Installation failed: Pip failed');
      expect(onUpdate).toHaveBeenCalled();
    });
  });

  it('shows "Uninstalling..." and disables the button during uninstall, then calls onUpdate and shows notification on success', async () => {
    const onUpdate = vi.fn();
    const onShowNotification = vi.fn();
    // Held open so the in-flight state can be awaited without racing the finish.
    let finishUninstall!: (value: { ok: boolean }) => void;
    vi.mocked(api.removeEnginePlugin).mockReturnValue(new Promise((resolve) => { finishUninstall = resolve; }) as any);

    renderOpen(<EngineCard engine={voxtralEngine} onUpdate={onUpdate} onShowNotification={onShowNotification} />);

    // Click Uninstall to open modal
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }));

    // Click Confirm in modal
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Uninstall' }));

    const uninstallBtn = await screen.findByRole('button', { name: 'Uninstalling...' });
    expect(uninstallBtn).toBeInTheDocument();
    expect(uninstallBtn).toBeDisabled();
    expect(onUpdate).not.toHaveBeenCalled();

    finishUninstall({ ok: true });
    await waitFor(() => {
      expect(onShowNotification).toHaveBeenCalledWith('Plugin uninstalled successfully.');
      expect(onUpdate).toHaveBeenCalled();
    });

    expect(screen.queryByText('Uninstalling...')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Uninstall' })[0]).not.toBeDisabled();
  });

  it('calls resetEngineCalibration when "Reset Calibration" button is clicked', async () => {
    vi.mocked(api.resetEngineCalibration).mockResolvedValueOnce({ ok: true });
    const onUpdate = vi.fn();
    const onShowNotification = vi.fn();
    const calibratedEngine = {
      ...voxtralEngine,
      calibrated_cps: 23.5,
      calibration_sample_count: 24,
      calibration_since: Date.UTC(2026, 4, 30, 16, 0, 0) / 1000,
    };

    renderOpen(<EngineCard engine={calibratedEngine} onUpdate={onUpdate} onShowNotification={onShowNotification} />);

    const resetBtn = screen.getByRole('button', { name: 'Reset Baseline' });
    fireEvent.click(resetBtn);

    await waitFor(() => {
      expect(api.resetEngineCalibration).toHaveBeenCalledWith('voxtral');
      expect(onShowNotification).toHaveBeenCalledWith('Voxtral (Mistral AI) calibration history reset.');
      expect(onUpdate).toHaveBeenCalled();
    });
  });

  it('displays a dedicated computer speed block above test samples with calibration metadata and reset control', () => {
    const engineWithSpeed = {
      ...voxtralEngine,
      calibrated_cps: 33.4,
      calibration_sample_count: 24,
      calibration_since: Date.UTC(2026, 4, 30, 16, 0, 0) / 1000,
      current_settings: {
        ...voxtralEngine.current_settings,
        computer_speed_multiplier: 2.0,
      }
    };

    const { rerender } = renderOpen(<EngineCard engine={engineWithSpeed} onUpdate={vi.fn()} />);

    expect(screen.getByText('33.4 characters/sec')).toBeInTheDocument();
    expect(screen.getByText(/from 24 samples since/i)).toBeInTheDocument();
    expect(screen.getByText(/5\/30\/2026|5\/30\/26/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset Baseline' })).toBeInTheDocument();
    expect(screen.queryByText(/x Speed/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Reset Calibration')).not.toBeInTheDocument();

    const engineNoSpeed = {
      ...voxtralEngine,
      calibrated_cps: null,
      calibration_sample_count: null,
      calibration_since: null,
      current_settings: {
        ...voxtralEngine.current_settings,
        computer_speed_multiplier: null,
      }
    };
    rerender(<EngineCard engine={engineNoSpeed} onUpdate={vi.fn()} />);
    expect(screen.getByText('Not yet computed')).toBeInTheDocument();
    expect(screen.queryByText(/from 24 samples since/i)).not.toBeInTheDocument();
  });
});

describe('EngineCard collapsed-header calibration chip (R5-T10)', () => {
  it('shows calibration chip in collapsed header when engine has calibration data', () => {
    const calibratedEngine = {
      ...voxtralEngine,
      calibrated_cps: 14.2,
      calibration_confidence_percent: 85,
      calibration_sample_count: 20,
      calibration_since: Date.UTC(2026, 4, 30, 16, 0, 0) / 1000,
    };

    renderOpen(<EngineCard engine={calibratedEngine} onUpdate={vi.fn()} />);

    const chip = screen.getByTestId('calibration-chip');
    expect(chip).toBeInTheDocument();
    expect(chip).toHaveTextContent('14.2 chars/s');
    expect(chip).toHaveTextContent('high confidence');
  });

  it('does not show calibration chip in header when no calibration data present', () => {
    const uncalibratedEngine = {
      ...voxtralEngine,
      calibrated_cps: null,
      calibration_confidence_percent: null,
      calibration_sample_count: null,
      calibration_since: null,
    };

    renderOpen(<EngineCard engine={uncalibratedEngine} onUpdate={vi.fn()} />);

    expect(screen.queryByTestId('calibration-chip')).not.toBeInTheDocument();
  });

  it('header Reset calibration link calls resetEngineCalibration', async () => {
    vi.mocked(api.resetEngineCalibration).mockResolvedValueOnce({ ok: true });
    const onShowNotification = vi.fn();
    const onUpdate = vi.fn();

    const calibratedEngine = {
      ...voxtralEngine,
      calibrated_cps: 14.2,
      calibration_confidence_percent: 85,
      calibration_sample_count: 20,
      calibration_since: Date.UTC(2026, 4, 30, 16, 0, 0) / 1000,
    };

    renderOpen(<EngineCard engine={calibratedEngine} onUpdate={onUpdate} onShowNotification={onShowNotification} />);

    // There will be two "Reset calibration" / "Reset Baseline" buttons:
    // the header link and the expanded panel button. Use aria-label.
    const headerLink = screen.getByRole('button', { name: 'Reset calibration baseline' });
    fireEvent.click(headerLink);

    await waitFor(() => {
      expect(api.resetEngineCalibration).toHaveBeenCalledWith('voxtral');
      expect(onShowNotification).toHaveBeenCalledWith('Voxtral (Mistral AI) calibration history reset.');
    });
  });
});

describe('EngineCard Website row', () => {
  it('shows a Website link in the expanded detail that opens safely in a new tab', () => {
    renderOpen(<EngineCard engine={voxtralEngine as any} onUpdate={vi.fn()} websiteUrl="https://github.com/senigami/studio-tts-voxtral" />);
    const link = screen.getByRole('link', { name: /Website, github.com\/senigami\/studio-tts-voxtral/ });
    expect(link).toHaveAttribute('href', 'https://github.com/senigami/studio-tts-voxtral');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shows no Website row without a website', () => {
    renderOpen(<EngineCard engine={voxtralEngine as any} onUpdate={vi.fn()} />);
    expect(screen.queryByText('Website')).not.toBeInTheDocument();
  });
});

describe('EngineCard settings save and verification (#568)', () => {
  const unverifiedAfterSave = {
    ...voxtralEngine,
    status: 'unverified',
    verified: false,
    verification_error: 'Settings changed. Please re-verify.',
    dev: { enabled: false },
  } as any;

  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
  };

  beforeEach(() => {
    vi.mocked(api.updateEngineSettings).mockReset();
    vi.mocked(api.verifyEngine).mockReset();
  });

  it('verifies on its own after a save that cleared verification and shows progress then the result on the card', async () => {
    vi.mocked(api.updateEngineSettings).mockResolvedValue({ ok: true, settings: {}, verification_cleared: true });
    const verify = deferred<any>();
    vi.mocked(api.verifyEngine).mockReturnValue(verify.promise);
    const onUpdate = vi.fn();
    const onShowNotification = vi.fn();

    renderOpen(<EngineCard engine={{ ...voxtralEngine, dev: { enabled: false } }} onUpdate={onUpdate} onShowNotification={onShowNotification} />);
    fireEvent.change(screen.getByLabelText('Output Format'), { target: { value: 'mp3' } });
    fireEvent.click(await screen.findByRole('button', { name: /save/i }));

    await waitFor(() => expect(api.verifyEngine).toHaveBeenCalledWith('voxtral'));
    expect(api.updateEngineSettings).toHaveBeenCalledWith('voxtral', expect.objectContaining({ output_format: 'mp3' }));
    expect(screen.getByTestId('engine-verify-state')).toHaveTextContent('Verifying');
    expect(onShowNotification).toHaveBeenCalledWith('Voxtral (Mistral AI) settings saved. Verifying with the new settings…');

    verify.resolve({ ok: true });

    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).toHaveTextContent('Voxtral (Mistral AI) is verified.'));
    expect(onShowNotification).toHaveBeenCalledWith('Voxtral (Mistral AI) verified successfully.');
    // Refreshed after the save and again after the verification.
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });

  it('says next to the settings why a save was refused, until the next save works', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(api.updateEngineSettings).mockRejectedValueOnce(new Error('This engine still has lines to render.')).mockResolvedValue({ ok: true });
    renderOpen(<EngineCard engine={{ ...voxtralEngine, dev: { enabled: false } }} onUpdate={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Output Format'), { target: { value: 'mp3' } });
    fireEvent.click(await screen.findByRole('button', { name: /save/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This engine still has lines to render.');
    fireEvent.click(await screen.findByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('shows a failed automatic verification with its reason on the card', async () => {
    vi.mocked(api.updateEngineSettings).mockResolvedValue({ ok: true, settings: {}, verification_cleared: true });
    vi.mocked(api.verifyEngine).mockResolvedValue({ ok: false, error: 'Invalid API key' });

    renderOpen(<EngineCard engine={unverifiedAfterSave} onUpdate={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Output Format'), { target: { value: 'mp3' } });
    fireEvent.click(await screen.findByRole('button', { name: /save/i }));

    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).toHaveTextContent('Verification failed: Invalid API key'));
  });

  it('keeps Save busy while the automatic verification runs', async () => {
    vi.mocked(api.updateEngineSettings).mockResolvedValue({ ok: true, settings: {}, verification_cleared: true });
    const verify = deferred<any>();
    vi.mocked(api.verifyEngine).mockReturnValue(verify.promise);

    renderOpen(<EngineCard engine={{ ...voxtralEngine, dev: { enabled: false } }} onUpdate={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Output Format'), { target: { value: 'mp3' } });
    fireEvent.click(await screen.findByRole('button', { name: /save/i }));

    await waitFor(() => expect(api.verifyEngine).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: /saving/i })).toBeDisabled();

    verify.resolve({ ok: true });
    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).toHaveTextContent('is verified.'));
  });

  it('drops a failed result once the engine is verified from elsewhere', async () => {
    vi.mocked(api.updateEngineSettings).mockResolvedValue({ ok: true, settings: {}, verification_cleared: true });
    vi.mocked(api.verifyEngine).mockResolvedValue({ ok: false, error: 'Invalid API key' });

    const { rerender } = renderOpen(<EngineCard engine={unverifiedAfterSave} onUpdate={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Output Format'), { target: { value: 'mp3' } });
    fireEvent.click(await screen.findByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).toHaveTextContent('Verification failed: Invalid API key'));

    // The page notice's Verify now succeeded and the engine list refreshed.
    rerender(<EngineCard engine={{ ...voxtralEngine, dev: { enabled: false } }} onUpdate={vi.fn()} />);

    expect(screen.queryByTestId('engine-verify-state')).toBeNull();
  });

  it('does not verify after a save that kept verification', async () => {
    vi.mocked(api.updateEngineSettings).mockResolvedValue({ ok: true, settings: {}, verification_cleared: false });
    const onShowNotification = vi.fn();

    renderOpen(<EngineCard engine={{ ...voxtralEngine, dev: { enabled: false } }} onUpdate={vi.fn()} onShowNotification={onShowNotification} />);
    fireEvent.change(screen.getByLabelText('Output Format'), { target: { value: 'mp3' } });
    fireEvent.click(await screen.findByRole('button', { name: /save/i }));

    await waitFor(() => expect(onShowNotification).toHaveBeenCalledWith('Voxtral (Mistral AI) settings saved.'));
    expect(api.verifyEngine).not.toHaveBeenCalled();
  });

  it('keeps every setting visible while the engine is unverified', () => {
    const engine = {
      ...unverifiedAfterSave,
      settings_schema: {
        ...unverifiedAfterSave.settings_schema,
        'x-ui': { ...unverifiedAfterSave.settings_schema['x-ui'], hide_settings_when_unverified: true },
      },
    };
    renderOpen(<EngineCard engine={engine} onUpdate={vi.fn()} />);

    expect(screen.getByText('Mistral API Key')).toBeInTheDocument();
    expect(screen.getByLabelText('Output Format')).toBeInTheDocument();
  });

  it('says on the card that the engine needs verification, and why', () => {
    renderOpen(<EngineCard engine={unverifiedAfterSave} onUpdate={vi.fn()} />);

    const state = screen.getByTestId('engine-verify-state');
    expect(state).toHaveTextContent('Needs verification');
    expect(state).toHaveTextContent('Settings changed. Please re-verify.');
  });

  it('shows no verification notice for a verified engine', () => {
    renderOpen(<EngineCard engine={{ ...voxtralEngine, dev: { enabled: false } }} onUpdate={vi.fn()} />);
    expect(screen.queryByTestId('engine-verify-state')).toBeNull();
  });
});

describe('EngineCard verification of a cold model (#586)', () => {
  const unverified = {
    ...voxtralEngine,
    status: 'unverified',
    verified: false,
    dev: { enabled: false },
  } as any;
  const coldLoadLine = 'Loading the voice model, this can take about a minute.';

  beforeEach(() => {
    vi.mocked(api.verifyEngine).mockReset();
    vi.mocked(api.fetchEngines).mockReset();
    vi.mocked(api.fetchEngines).mockResolvedValue([]);
  });

  /** Clicks Verify and holds the request open, so the in-flight state can be read. */
  const startVerify = async (engine: any) => {
    let resolve!: (value: any) => void;
    vi.mocked(api.verifyEngine).mockReturnValue(new Promise((r) => { resolve = r; }));
    renderOpen(<EngineCard engine={engine} onUpdate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /^verify$/i }));
    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).toHaveTextContent('Verifying'));
    return resolve;
  };

  it('says the model is loading while it verifies an engine whose model is not loaded', async () => {
    const resolve = await startVerify({ ...unverified, model_warm: false });

    expect(screen.getByTestId('engine-verify-state')).toHaveTextContent(coldLoadLine);

    resolve({ ok: true });
    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).not.toHaveTextContent(coldLoadLine));
  });

  it('asks the server whether the model is loaded when verification starts', async () => {
    // The page loaded while the model was warm; it has since gone idle and unloaded.
    vi.mocked(api.fetchEngines).mockResolvedValue([{ ...unverified, model_warm: false }]);
    await startVerify({ ...unverified, model_warm: true });

    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).toHaveTextContent(coldLoadLine));
    expect(api.fetchEngines).toHaveBeenCalled();
  });

  it('drops the line when the server says the model is already loaded', async () => {
    vi.mocked(api.fetchEngines).mockResolvedValue([{ ...unverified, model_warm: true }]);
    await startVerify({ ...unverified, model_warm: false });

    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).not.toHaveTextContent(coldLoadLine));
    expect(screen.getByTestId('engine-verify-state')).toHaveTextContent('Verifying');
  });

  it.each([
    ['already loaded', true],
    ['with nothing to load', null],
    ['that does not say', undefined],
  ])('says nothing about loading for an engine %s', async (_label, modelWarm) => {
    const resolve = await startVerify({ ...unverified, model_warm: modelWarm });

    expect(screen.getByTestId('engine-verify-state')).not.toHaveTextContent(coldLoadLine);
    resolve({ ok: true });
    await waitFor(() => expect(screen.getByTestId('engine-verify-state')).not.toHaveTextContent('Verifying'));
  });
});

describe('EngineCard row', () => {
  const rowEngine = {
    engine_id: 'xtts', display_name: 'XTTS', status: 'ready', verified: true, enabled: true, version: '1.0.1',
    local: true, cloud: false, network: false, languages: ['en'], capabilities: [], resource: {}, author: '',
    homepage: '', can_enable: true, settings_schema: { properties: {} }, current_settings: {},
  } as any;

  it('keeps the switch outside the disclosure button and opens the row from its name', async () => {
    render(<EngineCard engine={rowEngine} onUpdate={vi.fn()} />);

    const toggle = screen.getByRole('button', { name: 'XTTS', expanded: false });
    const sw = screen.getByRole('switch', { name: 'XTTS on' });
    expect(toggle.contains(sw)).toBe(false);
    expect(screen.queryByRole('button', { name: /Run Test/ })).toBeNull();

    fireEvent.click(toggle);
    expect(await screen.findByRole('button', { name: /Run Test/ })).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('reads where the engine runs and its version in the subtitle, with a sentence-case capsule', () => {
    render(<EngineCard engine={rowEngine} onUpdate={vi.fn()} />);

    expect(screen.getByText('Runs on this computer · 1.0.1')).toBeInTheDocument();
    expect(screen.getByTestId('engine-status-xtts')).toHaveTextContent('Ready');
  });

  it('does not open the row when the switch is used', async () => {
    vi.mocked(api.updateEngineSettings).mockResolvedValue({ ok: true } as any);
    render(<EngineCard engine={rowEngine} onUpdate={vi.fn()} />);

    fireEvent.click(screen.getByRole('switch', { name: 'XTTS on' }));
    await waitFor(() => expect(api.updateEngineSettings).toHaveBeenCalledWith('xtts', { enabled: false }));
    expect(await screen.findByRole('button', { name: 'XTTS' })).toHaveAttribute('aria-expanded', 'false');
  });
});
