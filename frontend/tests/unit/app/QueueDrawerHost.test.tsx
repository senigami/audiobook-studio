import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProcessingQueueItem } from '@/types';
import { api } from '@/api';
import { AppShell } from '@/app/layout/AppShell';
import { closeQueueDrawer, openQueueDrawer, setQueueDrawerReturnFocus } from '@/app/queueDrawerStore';
import { resetRecentBooksCacheForTests } from '@/app/layout/recentBooks';
import { getPendingQueueRemovals, setPendingQueueRemovals } from '@/store/queueRemovals';
import { APP_TOAST_EVENT } from '@/utils/toast';
import { STORAGE_KEY as RAIL_STORAGE_KEY } from '@/utils/railState';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

const queue = [
  { id: 'job1', status: 'running', chapter_id: 'c1', chapter_title: 'Chapter 1', project_name: 'Book A', progress: 0.4, started_at: 100 },
  { id: 'job2', status: 'queued', chapter_id: 'c2', chapter_title: 'Chapter 2', project_name: 'Book A' },
] as ProcessingQueueItem[];

function GoToVoices() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/voices')}>Go to Voices</button>;
}

function renderShell(path: string, page: React.ReactNode = <div>page</div>) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <AppShell queue={queue} queueCount={2}>{page}</AppShell>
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

  // #610: Queue Remaining is disabled while it queues, so focus is on <body>
  // when the slide-out opens; closing it must still give focus back.
  it('gives focus back to a page opener that lost focus before the slide-out opened', async () => {
    renderShell('/book/b1', <button type="button">Queue Remaining</button>);
    const opener = screen.getByRole('button', { name: 'Queue Remaining' });
    act(() => {
      setQueueDrawerReturnFocus(opener);
      (document.activeElement as HTMLElement | null)?.blur();
      openQueueDrawer();
    });
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });

    fireEvent.keyDown(drawer, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull());
    expect(document.activeElement).toBe(opener);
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

  it('closes when the page changes under it', async () => {
    renderShell('/library', <GoToVoices />);
    act(() => openQueueDrawer());
    expect(await screen.findByRole('dialog', { name: 'Queue' })).toBeTruthy();

    // Back, or a link: anything but Show all, which closes it itself.
    fireEvent.click(screen.getByRole('button', { name: 'Go to Voices', hidden: true }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/voices');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull());
  });

  it('opens from the phone menu and gives focus back to the menu button on Escape', async () => {
    renderShell('/book/b1');
    const burger = screen.getByRole('button', { name: 'Open navigation' });
    burger.focus();
    fireEvent.click(burger);
    const menu = await screen.findByRole('dialog', { name: 'Mobile navigation' });
    fireEvent.click(within(menu).getByRole('button', { name: 'Queue, 2 active' }));

    const drawer = await screen.findByRole('dialog', { name: 'Queue' });
    expect(screen.queryByRole('dialog', { name: 'Mobile navigation' })).toBeNull();
    fireEvent.keyDown(drawer, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull());
    expect(document.activeElement).toBe(burger);
  });

  it('gives focus back to the sidebar Queue item when opened from the collapsed rail\'s hover overlay', async () => {
    localStorage.setItem(RAIL_STORAGE_KEY, 'true');
    vi.useFakeTimers();
    try {
      renderShell('/library');
      const nav = screen.getByRole('navigation', { name: 'Primary' });
      fireEvent.mouseEnter(nav);
      act(() => { vi.advanceTimersByTime(220); });
      const overlay = document.querySelector('.nav-rail__overlay') as HTMLElement;
      const overlayQueue = within(overlay).getByRole('button', { name: 'Queue, 2 active' });
      overlayQueue.focus();
      fireEvent.click(overlayQueue);
      // The pointer moves onto the backdrop: the overlay collapses.
      fireEvent.mouseLeave(nav);
      act(() => { vi.advanceTimersByTime(250); });
    } finally {
      vi.useRealTimers();
    }
    expect(document.querySelector('.nav-rail__overlay')).toBeNull();
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });

    fireEvent.keyDown(drawer, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull());
    const panelQueue = document.querySelector('.nav-rail__panel:not(.nav-rail__panel--overlay) [aria-haspopup="dialog"]');
    expect(panelQueue).not.toBeNull();
    expect(document.activeElement).toBe(panelQueue);
  });

  it('keeps the 10 second Undo for a waiting row after the slide-out closes', async () => {
    const toasts: CustomEvent[] = [];
    const onToast = (event: Event) => toasts.push(event as CustomEvent);
    window.addEventListener(APP_TOAST_EVENT, onToast);
    try {
      renderShell('/book/b1');
      fireEvent.click(screen.getByRole('button', { name: 'Queue, 2 active' }));
      const drawer = await screen.findByRole('dialog', { name: 'Queue' });
      fireEvent.click(within(drawer).getByRole('button', { name: /^Remove .+ from queue$/ }));
      expect(await screen.findByRole('button', { name: 'Queue, 1 active' })).toBeTruthy();

      // Closing the slide-out is not leaving: the remove still waits for the undo window.
      fireEvent.keyDown(drawer, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull());
      expect(api.removeProcessingQueue).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Queue, 1 active' })).toBeTruthy();

      const undo = toasts.find((t) => t.detail.action?.label === 'Undo');
      act(() => undo?.detail.action.onClick());

      expect(getPendingQueueRemovals().has('job2')).toBe(false);
      expect(await screen.findByRole('button', { name: 'Queue, 2 active' })).toBeTruthy();
      expect(toasts.some((t) => t.detail.message === 'Too late to undo')).toBe(false);
      expect(api.removeProcessingQueue).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(APP_TOAST_EVENT, onToast);
    }
  });

  it('opening it on the Queue page keeps the rows the page is removing hidden', async () => {
    renderShell('/queue');
    // The Queue page removed job2 and is inside its undo window.
    act(() => setPendingQueueRemovals(new Set(['job2'])));
    expect(screen.getByRole('button', { name: 'Queue, 1 active' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Queue, 1 active' }));
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });

    expect(getPendingQueueRemovals().has('job2')).toBe(true);
    expect(screen.getByRole('button', { name: 'Queue, 1 active', hidden: true })).toBeTruthy();
    expect(within(drawer).queryByText('Chapter 2')).toBeNull();
  });
});
