import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExternalApiCard } from '@/pages/Integrations/components/ExternalApiCard';
import { api } from '@/api';

vi.mock('@/api', () => ({
  api: {
    fetchTtsApiStatus: vi.fn(),
    setTtsApiEnabled: vi.fn(),
    fetchTtsApiKey: vi.fn(),
    regenerateTtsApiKey: vi.fn(),
  },
}));

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

describe('ExternalApiCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.fetchTtsApiKey.mockResolvedValue('secret-key-123');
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

  it('regenerate asks first, then replaces the key', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: true, has_key: true });
    m.regenerateTtsApiKey.mockResolvedValue('new-key-456');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ExternalApiCard />);
    await userEvent.click(await screen.findByRole('button', { name: /regenerate key/i }));
    expect(confirm).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /show/i }));
    await waitFor(() => expect(screen.getByTestId('api-key-value').textContent).toBe('new-key-456'));
  });

  it('declining the regenerate confirm changes nothing', async () => {
    m.fetchTtsApiStatus.mockResolvedValue({ enabled: true, has_key: true });
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ExternalApiCard />);
    await userEvent.click(await screen.findByRole('button', { name: /regenerate key/i }));
    expect(m.regenerateTtsApiKey).not.toHaveBeenCalled();
  });
});
