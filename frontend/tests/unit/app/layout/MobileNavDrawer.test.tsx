import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileNavDrawer } from '@/app/layout/MobileNavDrawer';
import { recordRecentBook, resetRecentBooksCacheForTests } from '@/app/layout/recentBooks';
import { setDevModeEnabled } from '@/utils/devMode';
import { closeQueueDrawer, getQueueDrawerOpen } from '@/app/queueDrawerStore';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

describe('MobileNavDrawer', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRecentBooksCacheForTests();
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('announces itself as a modal dialog to assistive tech', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    const nav = screen.getByRole('dialog', { name: 'Mobile navigation' });
    expect(nav).toHaveAttribute('aria-modal', 'true');
  });

  it('puts Help last in Settings, marked, and opens the topic for the screen you are on', async () => {
    render(
      <MemoryRouter initialEntries={['/help']}>
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    const rows = within(screen.getByRole('group', { name: 'Settings' })).getAllByRole('button');
    expect(rows[rows.length - 1]).toHaveAccessibleName('Help');
    expect(rows[rows.length - 1]).toHaveAttribute('aria-current', 'page');
  });

  it('opens Help from Voices on the voice topic', async () => {
    render(
      <MemoryRouter initialEntries={['/voices']}>
        <LocationProbe />
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Help' }));

    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe('/help/user-guide/voice-lab'));
  });

  it('navigates and closes when a nav item is clicked', async () => {
    const onClose = vi.fn();

    render(
      <MemoryRouter initialEntries={['/']}>
        <LocationProbe />
        <MobileNavDrawer open={true} onClose={onClose} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Voices' }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/voices');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the queue slide-out from Queue on a phone and stays on the page', async () => {
    closeQueueDrawer();
    const onClose = vi.fn();

    render(
      <MemoryRouter initialEntries={['/library']}>
        <LocationProbe />
        <MobileNavDrawer open={true} onClose={onClose} queueCount={2} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Queue, 2 active' }));

    expect(getQueueDrawerOpen()).toBe(true);
    expect(await screen.findByTestId('pathname')).toHaveTextContent('/library');
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => closeQueueDrawer());
  });

  it('lists recent books like the sidebar', async () => {
    recordRecentBook({ id: 'b1', title: 'First Book', coverUrl: null });

    render(
      <MemoryRouter initialEntries={['/library']}>
        <LocationProbe />
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    fireEvent.click(within(screen.getByRole('group', { name: 'Recent books' })).getByRole('button', { name: 'First Book' }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/book/b1');
  });

  it('closes from the backdrop', () => {
    const onClose = vi.fn();

    render(
      <MemoryRouter>
        <MobileNavDrawer open={true} onClose={onClose} />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('.mobile-nav-backdrop')!);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('gates the developer group with dev mode', () => {
    const { rerender } = render(
      <MemoryRouter>
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('group', { name: 'Developer' })).toBeNull();

    act(() => {
      setDevModeEnabled(true);
    });
    rerender(
      <MemoryRouter>
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('group', { name: 'Developer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Progress test' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Event stream' })).toBeTruthy();
  });

  it('has no theme toggle: theme lives in Settings > General', () => {
    render(
      <MemoryRouter>
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: /switch to (dark|light) mode/i })).toBeNull();
    expect(screen.getByRole('group', { name: 'Settings' })).toBeTruthy();
  });

  it('traps focus inside the drawer, wrapping Tab from the last item back to the first', () => {
    render(
      <MemoryRouter>
        <MobileNavDrawer open={true} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    const nav = screen.getByRole('dialog', { name: 'Mobile navigation' });
    const buttons = within(nav).getAllByRole('button');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];

    expect(document.activeElement).toBe(first);

    last.focus();
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: 'Tab', bubbles: true });

    expect(document.activeElement).toBe(first);
  });

  it('calls onClose when Escape is pressed', () => {
    const onClose = vi.fn();

    render(
      <MemoryRouter>
        <MobileNavDrawer open={true} onClose={onClose} />
      </MemoryRouter>,
    );

    const nav = screen.getByRole('dialog', { name: 'Mobile navigation' });
    fireEvent.keyDown(nav, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
