import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TopBar } from '@/app/layout/TopBar';
import { createStudioShellState } from '@/app/layout/StudioShell';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

const shell = (connected: boolean, isReconnecting: boolean) =>
  createStudioShellState({ pathname: '/voices', loading: false, connected, isReconnecting });

function setPhone(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 768px)' ? matches : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('TopBar', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('has no Queue button: the queue moved to the sidebar', () => {
    render(
      <MemoryRouter initialEntries={['/voices']}>
        <TopBar />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: /queue/i })).toBeNull();
  });

  it('names the connection state in words only when it is not fine', () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/voices']}>
        <TopBar shellState={shell(true, false)} />
      </MemoryRouter>,
    );

    const ready = screen.getByRole('status');
    expect(ready).toHaveAttribute('data-state', 'success');
    // Fine: screen readers hear it, nothing is drawn.
    expect(ready).toHaveTextContent('Connected');
    expect(ready.querySelector('.top-bar__connection-dot')).toBeNull();

    rerender(
      <MemoryRouter initialEntries={['/voices']}>
        <TopBar shellState={shell(false, true)} />
      </MemoryRouter>,
    );

    const reconnecting = screen.getByRole('status');
    expect(reconnecting).toHaveAttribute('data-state', 'warning');
    expect(reconnecting).toHaveTextContent('Reconnecting');
    expect(reconnecting.querySelector('.top-bar__connection-dot')).not.toBeNull();
  });

  it.each([
    ['/library', 'Library'],
    ['/voices', 'Voices'],
    ['/queue', 'Queue'],
    ['/settings/general', 'General'],
    ['/engines', 'Engines'],
    ['/integrations', 'Outside apps'],
    ['/help/user-guide/voice-lab', 'Help'],
    ['/settings/insights', 'Insights'],
    ['/settings/about', 'About'],
  ])('titles %s as %s, with no breadcrumb', (path, title) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <TopBar />
      </MemoryRouter>,
    );

    expect(screen.getByText(title, { selector: '.top-bar__title' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
  });

  it('shows no title on the Welcome splash', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <TopBar />
      </MemoryRouter>,
    );

    expect(container.querySelector('.top-bar__title')).toBeNull();
  });

  it('becomes the book toolbar inside a book, with no breadcrumb', () => {
    render(
      <MemoryRouter initialEntries={['/book/abc/contents']}>
        <TopBar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('book-toolbar')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    expect(screen.getByRole('tablist', { name: 'Book stages' })).toBeTruthy();
  });

  it('leaves the brand to the sidebar on desktop', () => {
    setPhone(false);
    render(
      <MemoryRouter initialEntries={['/voices']}>
        <TopBar />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: 'Audiobook Studio home' })).toBeNull();
  });

  it('navigates home when the phone brand button is clicked', async () => {
    setPhone(true);
    render(
      <MemoryRouter initialEntries={['/voices']}>
        <LocationProbe />
        <TopBar />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Audiobook Studio home' }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/');
  });

  it('hands a page its trailing toolbar slot outside a book, and none inside one', () => {
    setPhone(false);
    const actionsRef = vi.fn();
    const { unmount } = render(
      <MemoryRouter initialEntries={['/library']}>
        <TopBar actionsRef={actionsRef} />
      </MemoryRouter>,
    );

    const slot = actionsRef.mock.calls.find(([node]) => node !== null)?.[0] as HTMLElement;
    expect(slot).toHaveClass('top-bar__actions');
    expect(screen.getByText('Library')).toBeInTheDocument();
    unmount();

    const bookRef = vi.fn();
    render(
      <MemoryRouter initialEntries={['/book/abc/contents']}>
        <TopBar actionsRef={bookRef} />
      </MemoryRouter>,
    );
    expect(bookRef.mock.calls.some(([node]) => node !== null)).toBe(false);
  });

  it('gives the chapter editor the whole window toolbar as its slot, with no page title', () => {
    const slot = vi.fn();
    render(
      <MemoryRouter initialEntries={['/book/b1/chapter/c1']}>
        <TopBar title="Chapter editor" actionsRef={slot} />
      </MemoryRouter>,
    );
    const chapterSlot = screen.getByTestId('chapter-toolbar-slot');
    expect(slot).toHaveBeenCalledWith(chapterSlot);
    expect(screen.queryByText('Chapter editor')).toBeNull();
    expect(chapterSlot.closest('header')).toHaveClass('top-bar--chapter');
  });

  it('keeps the title and the trailing slot on other pages', () => {
    render(
      <MemoryRouter initialEntries={['/voices']}>
        <TopBar title="Voices" actionsRef={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('chapter-toolbar-slot')).toBeNull();
    expect(screen.getByText('Voices')).toBeInTheDocument();
  });
});
