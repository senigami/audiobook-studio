import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { NeedsAttention } from '@/pages/Activity/components/NeedsAttention';

vi.mock('@/api', () => ({ api: { fetchProjects: vi.fn().mockResolvedValue([]) } }));

describe('Needs attention while a render runs', () => {
  it('looks again only when a job changes status', async () => {
    const panel = (status: string, progress: number) => (
      <MemoryRouter><NeedsAttention queue={[{ id: 'j1', status, progress } as never]} /></MemoryRouter>
    );
    const { rerender } = render(panel('running', 0.1));
    rerender(panel('running', 0.2));
    rerender(panel('running', 0.3));
    expect(api.fetchProjects).toHaveBeenCalledTimes(1);
    rerender(panel('done', 1));
    await waitFor(() => expect(api.fetchProjects).toHaveBeenCalledTimes(2));
  });
});
