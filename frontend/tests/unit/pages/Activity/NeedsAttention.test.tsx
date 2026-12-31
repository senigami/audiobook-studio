import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { NeedsAttention } from '@/pages/Activity/components/NeedsAttention';
import type { Project } from '@/types';

vi.mock('@/api', () => ({ api: { fetchProjects: vi.fn() } }));

const chapter = (n: number, failed_lines: number) => ({ chapter_id: `c${n}`, title: `Chapter ${n}`, failed_lines, total_lines: 3, failed_at: n });

describe('NeedsAttention', () => {
  it('shows the three newest as links, then the rest in place with focus on the first', async () => {
    vi.mocked(api.fetchProjects).mockResolvedValue([
      { id: 'b', name: 'Vale', needs_attention: [chapter(1, 0), chapter(2, 1), chapter(3, 1), chapter(4, 2)] } as Project,
    ]);
    render(<MemoryRouter><NeedsAttention queue={[]} /></MemoryRouter>);

    const links = await screen.findAllByRole('link');
    expect(links.map((l) => l.querySelector('strong')?.textContent)).toEqual(['Chapter 4', 'Chapter 3', 'Chapter 2']);
    expect(links[0]).toHaveAttribute('href', '/book/b/chapter/c4');
    expect(links[0]).toHaveTextContent('Vale · 2 of 3 lines failed');

    fireEvent.click(screen.getByRole('button', { name: 'Show all 4' }));
    await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(4));
    const all = screen.getAllByRole('link');
    expect(all[3]).toHaveFocus();
    expect(all[3]).toHaveTextContent('The render did not finish');
  });

  it('is not there when nothing is failed', () => {
    vi.mocked(api.fetchProjects).mockResolvedValue([{ id: 'b', name: 'Vale', needs_attention: [] } as unknown as Project]);
    const { container } = render(<MemoryRouter><NeedsAttention queue={[]} /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
  });
});
