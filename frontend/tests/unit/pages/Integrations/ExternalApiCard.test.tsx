import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExternalApiCard } from '@/pages/Integrations/components/ExternalApiCard';
import { describeProbe } from '@/pages/Integrations/components/externalApiProbe';
import { api } from '@/api';

vi.mock('@/api', () => ({
  api: {
    fetchTtsApiStatus: vi.fn(),
    setTtsApiEnabled: vi.fn(),
    fetchTtsApiKey: vi.fn(),
    regenerateTtsApiKey: vi.fn(),
    probeTtsApi: vi.fn(),
  },
}));

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

describe('ExternalApiCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.fetchTtsApiKey.mockResolvedValue('secret-key-123');
    m.probeTtsApi.mockResolvedValue(403);
  });

  it('is off by default and shows no key', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: false, has_key: false });
    render(<ExternalApiCard />);
    const sw = await screen.findByRole('switch');
    await waitFor(() => expect(sw).not.toBeDisabled());
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText('Access key')).toBeNull();
  });

  it('turning on shows a masked key that Show reveals and Hide masks', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: false, has_key: false });
    m.setTtsApiEnabled.mockResolvedValue(undefined);
    render(<ExternalApiCard />);
    const sw = await screen.findByRole('switch');
    await waitFor(() => expect(sw).not.toBeDisabled());
    await userEvent.click(sw);
    expect(m.setTtsApiEnabled).toHaveBeenCalledWith(true);
    const value = await screen.findByTestId('api-key-value');
    expect(value.textContent).not.toContain('secret-key-123');
    await userEvent.click(screen.getByRole('button', { name: /show/i }));
    expect(screen.getByTestId('api-key-value').textContent).toBe('secret-key-123');
    await userEvent.click(screen.getByRole('button', { name: /hide/i }));
    expect(screen.getByTestId('api-key-value').textContent).not.toContain('secret-key-123');
  });

  it('a failed save leaves the switch off and says so', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: false, has_key: false });
    m.setTtsApiEnabled.mockRejectedValue(new Error('boom'));
    const notify = vi.fn();
    render(<ExternalApiCard onShowNotification={notify} />);
    const sw = await screen.findByRole('switch');
    await waitFor(() => expect(sw).not.toBeDisabled());
    await userEvent.click(sw);
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Couldn't turn on the API. It is still off."));
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('Reset key asks first, then replaces the key', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: true, has_key: true });
    m.regenerateTtsApiKey.mockResolvedValue('new-key-456');
    const confirm = vi.spyOn(window, 'confirm');
    render(<ExternalApiCard />);
    await userEvent.click(await screen.findByRole('button', { name: /reset key/i }));
    expect(m.regenerateTtsApiKey).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Apps using the old key stop working.');
    await userEvent.click(within(dialog).getByRole('button', { name: /reset key/i }));
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /show/i }));
    await waitFor(() => expect(screen.getByTestId('api-key-value').textContent).toBe('new-key-456'));
  });

  it('declining the Reset key confirm changes nothing', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: true, has_key: true });
    render(<ExternalApiCard />);
    await userEvent.click(await screen.findByRole('button', { name: /reset key/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(m.regenerateTtsApiKey).not.toHaveBeenCalled();
  });

  it('copy with no key says it failed instead of copying nothing', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: true, has_key: false });
    m.fetchTtsApiKey.mockResolvedValue('');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const notify = vi.fn();
    render(<ExternalApiCard onShowNotification={notify} />);
    await userEvent.click(await screen.findByRole('button', { name: /copy key/i }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Couldn't copy the key."));
    expect(writeText).not.toHaveBeenCalled();
  });

  describe('Try it row', () => {
    it('reads Off · 403 in a grey capsule while the switch is off, with no curl line', async () => {
      m.fetchTtsApiStatus.mockResolvedValue({ enabled: false, has_key: false });
      render(<ExternalApiCard />);
      const capsule = await screen.findByTestId('api-try-it-status');
      await waitFor(() => expect(capsule.textContent).toBe('Off \u00b7 403'));
      expect(capsule.dataset.tone).toBe('neutral');
      expect(screen.getByText('Status')).toBeInTheDocument();
      expect(screen.getByText('What a caller with no key gets from GET /api/v1/tts/engines')).toBeInTheDocument();
      expect(screen.queryByTestId('api-try-it-curl')).toBeNull();
      expect(m.probeTtsApi).toHaveBeenCalledWith();
    });

    it('shows the live answer when on, and the curl line never holds the key', async () => {
      m.fetchTtsApiStatus.mockResolvedValue({ enabled: true, has_key: true });
      m.probeTtsApi.mockResolvedValue(401);
      render(<ExternalApiCard />);
      const capsule = await screen.findByTestId('api-try-it-status');
      await waitFor(() => expect(capsule.textContent).toBe('On \u00b7 key needed'));
      expect(capsule.dataset.tone).toBe('success');
      await userEvent.click(await screen.findByRole('button', { name: /show/i }));
      const curl = screen.getByTestId('api-try-it-curl').textContent ?? '';
      expect(curl).toContain('Authorization: Bearer <key>');
      expect(curl).not.toContain('secret-key-123');
    });

    it('asks the server again after the switch flips', async () => {
      m.fetchTtsApiStatus.mockResolvedValue({ enabled: false, has_key: false });
      m.setTtsApiEnabled.mockResolvedValue(undefined);
      render(<ExternalApiCard />);
      const capsule = await screen.findByTestId('api-try-it-status');
      await waitFor(() => expect(capsule.textContent).toBe('Off \u00b7 403'));
      m.probeTtsApi.mockResolvedValue(401);
      const sw = screen.getByRole('switch');
      await waitFor(() => expect(sw).not.toBeDisabled());
      await userEvent.click(sw);
      await waitFor(() => expect(screen.getByTestId('api-try-it-status').textContent).toBe('On \u00b7 key needed'));
    });

    it('a late answer from before a switch flip never overwrites the newer one', async () => {
      m.fetchTtsApiStatus.mockResolvedValue({ enabled: false, has_key: false });
      m.setTtsApiEnabled.mockResolvedValue(undefined);
      let answerFirst: (status: number) => void = () => undefined;
      m.probeTtsApi
        .mockImplementationOnce(() => new Promise<number>((resolve) => { answerFirst = resolve; }))
        .mockResolvedValueOnce(401);
      render(<ExternalApiCard />);
      const sw = await screen.findByRole('switch');
      await waitFor(() => expect(sw).not.toBeDisabled());
      await userEvent.click(sw);
      await waitFor(() => expect(screen.getByTestId('api-try-it-status').textContent).toBe('On \u00b7 key needed'));
      await act(async () => { answerFirst(403); });
      expect(screen.getByTestId('api-try-it-status').textContent).toBe('On \u00b7 key needed');
    });

    it('says No answer when the server cannot be reached', async () => {
      m.fetchTtsApiStatus.mockResolvedValue({ enabled: false, has_key: false });
      m.probeTtsApi.mockRejectedValue(new TypeError('Failed to fetch'));
      render(<ExternalApiCard />);
      await waitFor(() => expect(screen.getByTestId('api-try-it-status').textContent).toBe('No answer'));
      expect(screen.getByTestId('api-try-it-status').dataset.tone).toBe('error');
    });

    it('flags a keyless success as an error, since there is no open mode', () => {
      expect(describeProbe(200)).toEqual({ label: 'Open \u00b7 200', tone: 'error' });
    });

    it('the probe request carries no Authorization header and no cookies', async () => {
      const { api: realApi } = await vi.importActual<typeof import('@/api')>('@/api');
      const fetchMock = vi.fn(async () => new Response('{}', { status: 403 }));
      vi.stubGlobal('fetch', fetchMock);
      try {
        expect(await realApi.probeTtsApi()).toBe(403);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('/api/v1/tts/engines');
        expect(init.credentials).toBe('omit');
        // Only the marker that names this check in the recent requests list.
        expect(init.headers).toEqual({ 'X-Studio-Status-Check': '1' });
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
