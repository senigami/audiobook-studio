import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RecentRequestsCard } from '@/pages/Integrations/components/RecentRequestsCard';
import { api } from '@/api';
import type { OutsideAppRequest } from '@/types';

vi.mock('@/api', () => ({ api: { fetchTtsApiRecentRequests: vi.fn() } }));

const request = (over: Partial<OutsideAppRequest>): OutsideAppRequest => ({
  at: 1766500000, app: 'reader-app/2.1', client: '192.168.1.20', method: 'POST', path: '/api/v1/tts/synthesize',
  status: 200, result: 'ok', duration_ms: 1840, ...over,
});

describe('RecentRequestsCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists each request with the app, the route, the time taken and the answer', async () => {
    vi.mocked(api.fetchTtsApiRecentRequests).mockResolvedValue([
      request({}),
      request({ app: 'curl/8.4', method: 'GET', path: '/api/v1/tts/engines', status: 401, result: 'wrong_key', duration_ms: 3 }),
    ]);
    render(<RecentRequestsCard />);

    const group = screen.getByRole('region', { name: 'Recent requests' });
    expect(await within(group).findByText('reader-app/2.1')).toBeTruthy();
    expect(within(group).getByText(/POST \/api\/v1\/tts\/synthesize · 1,840 ms · .* · 192\.168\.1\.20/)).toBeTruthy();
    expect(within(group).getByText('Answered · 200')).toBeTruthy();
    expect(within(group).getByText('curl/8.4')).toBeTruthy();
    expect(within(group).getByText('Wrong key · 401')).toBeTruthy();
    expect(within(group).getByText(/text sent and the key are never kept/i)).toBeTruthy();
  });

  it('says so when nothing has called yet', async () => {
    vi.mocked(api.fetchTtsApiRecentRequests).mockResolvedValue([]);
    render(<RecentRequestsCard />);

    expect(await screen.findByText('No requests yet')).toBeTruthy();
  });

  it('Refresh reads the list again', async () => {
    vi.mocked(api.fetchTtsApiRecentRequests).mockResolvedValueOnce([]).mockResolvedValueOnce([request({ app: 'late-app/1' })]);
    render(<RecentRequestsCard />);
    await screen.findByText('No requests yet');

    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('late-app/1')).toBeTruthy();
  });

  it('a failed read is reported, and Refresh recovers', async () => {
    vi.mocked(api.fetchTtsApiRecentRequests).mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([]);
    render(<RecentRequestsCard />);

    expect(await screen.findByText("Couldn't read the requests")).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('No requests yet')).toBeTruthy();
  });
});
