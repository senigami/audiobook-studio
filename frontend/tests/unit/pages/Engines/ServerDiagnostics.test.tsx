import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { api } from '@/api';
import { ServerDiagnostics } from '@/pages/Engines/components/ServerDiagnostics';

vi.mock('@/api', () => ({
  api: {
    fetchHome: vi.fn(),
    restartTtsServer: vi.fn(),
  },
}));

const makeTtsService = (overrides: Record<string, any> = {}) => ({
  id: 'tts_server',
  label: 'TTS Server',
  kind: 'tts_server',
  healthy: true,
  status: 'running',
  port: 7862,
  message: 'uptime 3h 12m',
  can_restart: true,
  ...overrides,
});

const makeHomeResponse = (ttsService = makeTtsService()) => ({
  version: '2.0.0',
  runtime_services: [ttsService],
});

describe('ServerDiagnostics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders server status and port from the TTS server runtime service', async () => {
    vi.mocked(api.fetchHome).mockResolvedValue(makeHomeResponse());

    render(<ServerDiagnostics />);

    await waitFor(() => {
      expect(screen.getByTestId('server-status-label')).toHaveTextContent('Running');
    });

    expect(screen.getByText(/port 7862/)).toBeInTheDocument();
    // The "Checked" time is set one render after the status arrives.
    await waitFor(() => expect(screen.getByTestId('last-health-check')).toHaveTextContent(/^Checked /));
  });

  it('shows "Unknown" status when no TTS server service is present', async () => {
    vi.mocked(api.fetchHome).mockResolvedValue({ version: '2.0.0', runtime_services: [] });

    render(<ServerDiagnostics />);

    await waitFor(() => {
      expect(screen.getByTestId('server-status-label')).toHaveTextContent('Unknown');
    });
  });

  it('fires api.restartTtsServer and re-fetches home when Restart server is clicked', async () => {
    vi.mocked(api.fetchHome).mockResolvedValue(makeHomeResponse());
    vi.mocked(api.restartTtsServer).mockResolvedValue({ ok: true });
    const onRefresh = vi.fn();

    render(<ServerDiagnostics onRefresh={onRefresh} />);

    await waitFor(() => {
      expect(screen.getByTestId('restart-server-btn')).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId('restart-server-btn'));

    await waitFor(() => {
      expect(api.restartTtsServer).toHaveBeenCalledTimes(1);
    });

    // re-fetch happens after restart
    await waitFor(() => {
      expect(api.fetchHome).toHaveBeenCalledTimes(2);
    });

    expect(onRefresh).toHaveBeenCalled();
  });

  it('disables Restart button while restart is in progress', async () => {
    let resolveRestart!: () => void;
    const restartPromise = new Promise<void>((res) => { resolveRestart = res; });
    vi.mocked(api.fetchHome).mockResolvedValue(makeHomeResponse());
    vi.mocked(api.restartTtsServer).mockReturnValue(restartPromise as any);

    render(<ServerDiagnostics />);

    await waitFor(() => {
      expect(screen.getByTestId('restart-server-btn')).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId('restart-server-btn'));

    expect(await screen.findByTestId('restart-server-btn')).toBeDisabled();

    resolveRestart();
    await waitFor(() => {
      expect(screen.getByTestId('restart-server-btn')).not.toBeDisabled();
    });
  });
});
