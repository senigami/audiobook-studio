import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProcessingQueueItem } from '@/types';
import { api } from '@/api';
import { AppShell } from '@/app/layout/AppShell';
import { closeQueueDrawer, openQueueDrawer } from '@/app/queueDrawerStore';
import { resetRecentBooksCacheForTests } from '@/app/layout/recentBooks';
import { setPendingQueueRemovals } from '@/store/queueRemovals';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

const queue = [
  { id: 'job1', status: 'running', chapter_id: 'c1', chapter_title: 'Chapter 1', project_name: 'Book A', progress: 0.4, started_at: 100 },
  { id: 'job2', status: 'queued', chapter_id: 'c2', chapter_title: 'Chapter 2', project_name: 'Book A' },
] as ProcessingQueueItem[];

function renderShell(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <AppShell queue={queue} queueCount={2}><div>page</div></AppShell>
    </MemoryRouter>,
  );
}

// The queue slide-out (#589): the shell's Queue button opens the full live
// queue over any page, with the same rows, bars and cancel controls as the
// Queue page, so a render can be stopped without leaving the book.
describe('Queue slide-out', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRecentBooksCacheForTests();
    closeQueueDrawer();
    window.scrollTo = vi.fn();
    vi.spyOn(api, 'removeProcessingQueue').mockResolvedValue({} as never);
    vi.spyOn(api, 'cancelChapterGeneration').mockResolvedValue({} as never);
  });

  afterEach(() => {
    act(() => {
      closeQueueDrawer();
      setPendingQueueRemovals(new Set());
    });
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it.each(['/library', '/book/b1', '/book/b1/chapter/c1'])(
    'opens from the sidebar Queue item on %s with each job in full',
    async (path) => {
      renderShell(path);
      const queueButton = screen.getByRole('button', { name: 'Queue, 2 active' });
      expect(queueButton).toHaveAttribute('aria-haspopup', 'dialog');
      expect(queueButton).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(queueButton);

      const drawer = await screen.findByRole('dialog', { name: 'Queue' });
      expect(queueButton).toHaveAttribute('aria-expanded', 'true');
      expect(within(drawer).getByText('Chapter 1')).toBeTruthy();
      expect(within(drawer).getByText('Chapter 2')).toBeTruthy();
      // The whole-chapter bar from the Queue page, not a summary.
      expect(within(drawer).getByTestId('queue-item-progress-bar')).toBeTruthy();
      expect(within(drawer).getAllByRole('button', { name: /Cancel Job/i }).length).toBeGreaterThan(0);
      // It sits over the page: the address does not change.
      expect(screen.getByTestId('pathname')).toHaveTextContent(path);
    },
  );

  it('closes on Escape and gives focus back to the Queue button', async () => {
    renderShell('/library');
    const queueButton = screen.getByRole('button', { name: 'Queue, 2 active' });
    queueButton.focus();
    fireEvent.click(queueButton);
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });

    fireEvent.keyDown(drawer, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull());
    expect(document.activeElement).toBe(queueButton);
  });

  it('asks before stopping a running render and stops it at once', async () => {
    renderShell('/book/b1');
    fireEvent.click(screen.getByRole('button', { name: 'Queue, 2 active' }));
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });

    // The running job is listed first, under Processing Now.
    fireEvent.click(within(drawer).getAllByRole('button', { name: /Cancel Job/i })[0]);

    expect(await screen.findByText('Stop Rendering?')).toBeTruthy();
    expect(api.removeProcessingQueue).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop Rendering' }));
    });

    await waitFor(() => expect(api.removeProcessingQueue).toHaveBeenCalledWith('job1'));
    expect(api.cancelChapterGeneration).toHaveBeenCalledWith('c1');
  });

  it('Escape on the stop confirmation closes only the confirmation', async () => {
    renderShell('/library');
    fireEvent.click(screen.getByRole('button', { name: 'Queue, 2 active' }));
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });
    fireEvent.click(within(drawer).getAllByRole('button', { name: /Cancel Job/i })[0]);
    expect(await screen.findByText('Stop Rendering?')).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Keep Rendering' }), { key: 'Escape' });

    await waitFor(() => expect(screen.queryByText('Stop Rendering?')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Queue' })).toBeTruthy();
    expect(api.removeProcessingQueue).not.toHaveBeenCalled();
  });

  it('opens when a page asks for it (Queue remaining)', async () => {
    renderShell('/book/b1');
    act(() => openQueueDrawer());
    expect(await screen.findByRole('dialog', { name: 'Queue' })).toBeTruthy();
  });

  it('Show all goes to the Queue page and closes the slide-out', async () => {
    renderShell('/book/b1');
    fireEvent.click(screen.getByRole('button', { name: 'Queue, 2 active' }));
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });

    fireEvent.click(within(drawer).getByRole('button', { name: 'Show all' }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/queue');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull());
  });
});
