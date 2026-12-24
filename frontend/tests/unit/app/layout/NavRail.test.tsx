import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NavRail } from '@/app/layout/NavRail';
import { recordRecentBook, resetRecentBooksCacheForTests } from '@/app/layout/recentBooks';
import { closeQueuePopover } from '@/app/layout/queuePopoverStore';
import { STORAGE_KEY as RAIL_STORAGE_KEY } from '@/utils/railState';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

describe('NavRail', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRecentBooksCacheForTests();
    closeQueuePopover();
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('adds the Developer group when dev mode is enabled', () => {
    localStorage.setItem('studio-dev-mode', 'true');

    render(
      <MemoryRouter initialEntries={['/']}>
        <NavRail />
      </MemoryRouter>,
    );

    expect(screen.getByRole('group', { name: 'Developer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Progress test' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Event stream' })).toBeTruthy();
  });

  it('lists the settings panes in a Settings group', () => {
    render(
      <MemoryRouter initialEntries={['/engines']}>
        <NavRail />
      </MemoryRouter>,
    );

    const settings = screen.getByRole('group', { name: 'Settings' });
    const names = Array.from(settings.querySelectorAll('button')).map((button) => button.getAttribute('aria-label') ?? button.textContent);
    expect(names).toEqual(['General', 'Engines', 'Outside apps', 'About']);
  });

  it('navigates to Voices when clicked', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <LocationProbe />
        <NavRail />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Voices' }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/voices');
  });

  it('collapses through the chevron and persists the collapse flag', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <NavRail />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Collapse rail' }));

    expect(localStorage.getItem(RAIL_STORAGE_KEY)).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Primary' })).toHaveClass('nav-rail--collapsed');
    expect(screen.getByRole('button', { name: 'Expand rail' })).toBeTruthy();
  });

  it('resizes the rail from the drag handle and persists the width', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <NavRail />
      </MemoryRouter>,
    );

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const handle = screen.getByRole('separator', { name: 'Resize sidebar' });

    fireEvent.pointerDown(handle, { clientX: 190 });
    fireEvent.pointerMove(window, { clientX: 250 });
    fireEvent.pointerUp(window);

    expect(localStorage.getItem('studio-rail-width')).toBe('250');
    expect(nav.getAttribute('style')).toContain('--nav-rail-expanded-width: 250px');
  });

  it('shows and hides the Queue count badge based on queueCount', () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/']}>
        <NavRail queueCount={3} />
      </MemoryRouter>,
    );

    const queueButton = screen.getByRole('button', { name: 'Queue, 3 active' });
    expect(within(queueButton).getByText('3')).toBeTruthy();

    rerender(
      <MemoryRouter initialEntries={['/']}>
        <NavRail queueCount={0} />
      </MemoryRouter>,
    );

    const queueWithoutBadge = screen.getByRole('button', { name: 'Queue' });
    expect(queueWithoutBadge.querySelector('.nav-rail__badge')).toBeNull();
  });

  it('opens the Queue popover from the Queue item instead of navigating', async () => {
    render(
      <MemoryRouter initialEntries={['/library']}>
        <LocationProbe />
        <NavRail queue={[]} />
      </MemoryRouter>,
    );

    const queueButton = screen.getByRole('button', { name: 'Queue' });
    expect(queueButton).toHaveAttribute('aria-haspopup', 'dialog');
    expect(queueButton).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(queueButton);

    expect(await screen.findByRole('dialog', { name: 'Queue' })).toBeTruthy();
    expect(queueButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('pathname')).toHaveTextContent('/library');

    fireEvent.click(queueButton);
    expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull();
  });

  it('closes the Queue popover from the hover overlay\'s own Queue item', async () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem(RAIL_STORAGE_KEY, 'true');
      render(
        <MemoryRouter initialEntries={['/library']}>
          <NavRail queue={[]} />
        </MemoryRouter>,
      );

      fireEvent.mouseEnter(screen.getByRole('navigation', { name: 'Primary' }));
      act(() => {
        vi.advanceTimersByTime(220);
      });
      vi.useRealTimers();
      const overlay = document.querySelector('.nav-rail__overlay') as HTMLElement;
      const overlayQueue = within(overlay).getByRole('button', { name: 'Queue' });

      // A real click is mousedown then click: the outside-click handler sees
      // the mousedown first, so the trigger must not count as "outside".
      fireEvent.mouseDown(overlayQueue);
      fireEvent.click(overlayQueue);
      expect(await screen.findByRole('dialog', { name: 'Queue' })).toBeTruthy();

      fireEvent.mouseDown(overlayQueue);
      fireEvent.click(overlayQueue);
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the Queue popover when the page changes', async () => {
    render(
      <MemoryRouter initialEntries={['/library']}>
        <NavRail queue={[]} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Queue' }));
    expect(await screen.findByRole('dialog', { name: 'Queue' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Voices' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull();
    });
  });

  it('lists recent books, marks the open one and opens a book from it', async () => {
    recordRecentBook({ id: 'b2', title: 'Second Book', coverUrl: null });
    recordRecentBook({ id: 'b1', title: 'First Book', coverUrl: null });

    render(
      <MemoryRouter initialEntries={['/book/b1/contents']}>
        <LocationProbe />
        <NavRail />
      </MemoryRouter>,
    );

    const group = screen.getByRole('group', { name: 'Recent books' });
    const rows = within(group).getAllByRole('button');
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['First Book', 'Second Book']);
    expect(rows[0]).toHaveAttribute('aria-current', 'page');
    // Library is not also marked while a book is open.
    expect(screen.getByRole('button', { name: 'Library' })).not.toHaveAttribute('aria-current');

    fireEvent.click(rows[1]);
    expect(await screen.findByTestId('pathname')).toHaveTextContent('/book/b2');
  });

  it('shows no Recent books group before any book was opened', () => {
    render(
      <MemoryRouter initialEntries={['/library']}>
        <NavRail />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('group', { name: 'Recent books' })).toBeNull();
  });

  it('has no theme toggle: theme lives in Settings > General', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <NavRail />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: /dark mode|light mode/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Collapse rail' })).toBeTruthy();
  });

  it('renders the hover overlay after a dwell delay, without changing the persisted collapse flag', () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem(RAIL_STORAGE_KEY, 'true');

      render(
        <MemoryRouter initialEntries={['/']}>
          <NavRail />
        </MemoryRouter>,
      );

      const nav = screen.getByRole('navigation', { name: 'Primary' });
      expect(document.querySelector('.nav-rail__overlay')).toBeNull();

      fireEvent.mouseEnter(nav);

      // A quick pass-through shouldn't trigger it — nothing mounts immediately.
      expect(document.querySelector('.nav-rail__overlay')).toBeNull();

      act(() => {
        vi.advanceTimersByTime(220);
      });

      expect(document.querySelector('.nav-rail__overlay')).toBeTruthy();
      expect(localStorage.getItem(RAIL_STORAGE_KEY)).toBe('true');
      expect(screen.getByText('Studio', { selector: '.nav-rail__group-label' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not expand on a quick mouse pass-through (enter then leave before the dwell delay)', () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem(RAIL_STORAGE_KEY, 'true');

      render(
        <MemoryRouter initialEntries={['/']}>
          <NavRail />
        </MemoryRouter>,
      );

      const nav = screen.getByRole('navigation', { name: 'Primary' });

      fireEvent.mouseEnter(nav);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      fireEvent.mouseLeave(nav);
      act(() => {
        vi.advanceTimersByTime(500);
      });

      expect(document.querySelector('.nav-rail__overlay')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the overlay open briefly after the pointer leaves (exit delay)', () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem(RAIL_STORAGE_KEY, 'true');

      render(
        <MemoryRouter initialEntries={['/']}>
          <NavRail />
        </MemoryRouter>,
      );

      const nav = screen.getByRole('navigation', { name: 'Primary' });

      fireEvent.mouseEnter(nav);
      act(() => {
        vi.advanceTimersByTime(220);
      });
      expect(document.querySelector('.nav-rail__overlay')).toBeTruthy();

      fireEvent.mouseLeave(nav);
      // Still present immediately after leaving — exit is debounced, not instant.
      expect(document.querySelector('.nav-rail__overlay')).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(document.querySelector('.nav-rail__overlay')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
