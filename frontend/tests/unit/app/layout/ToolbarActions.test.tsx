import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ToolbarActions, ToolbarSlotProvider, TOOLBAR_INLINE_QUERY } from '@/app/layout/ToolbarActions';

function setNarrow(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === TOOLBAR_INLINE_QUERY ? matches : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** A stand-in for AppShell: a toolbar slot plus the page content. */
function Shell({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <>
      <header data-testid="toolbar">
        <div ref={setSlot} data-testid="slot" />
      </header>
      <main data-testid="page">
        <ToolbarSlotProvider value={slot}>{children}</ToolbarSlotProvider>
      </main>
    </>
  );
}

describe('ToolbarActions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('puts the controls in the window toolbar slot on a wide window', async () => {
    setNarrow(false);
    render(
      <Shell>
        <ToolbarActions label="Library controls">
          <button type="button">New book</button>
        </ToolbarActions>
      </Shell>,
    );

    const group = await screen.findByRole('group', { name: 'Library controls' });
    expect(screen.getByTestId('slot')).toContainElement(group);
    expect(screen.getByTestId('page')).not.toContainElement(group);
  });

  it('uses a 1024 px breakpoint, so a narrow window with the sidebar keeps every control', () => {
    expect(TOOLBAR_INLINE_QUERY).toBe('(max-width: 1024px)');
  });

  it('renders the controls in the page at 1024 px and below', () => {
    setNarrow(true);
    render(
      <Shell>
        <ToolbarActions label="Library controls">
          <button type="button">New book</button>
        </ToolbarActions>
      </Shell>,
    );

    const group = screen.getByRole('group', { name: 'Library controls' });
    expect(screen.getByTestId('page')).toContainElement(group);
    expect(screen.getByTestId('slot')).toBeEmptyDOMElement();
  });

  it('renders in place when there is no shell', () => {
    setNarrow(false);
    render(
      <ToolbarActions label="Library controls">
        <button type="button">New book</button>
      </ToolbarActions>,
    );

    expect(screen.getByRole('button', { name: 'New book' })).toBeInTheDocument();
  });

  it('renders nothing while the shell slot is absent, so the controls never show twice', () => {
    setNarrow(false);
    render(
      <ToolbarSlotProvider value={null}>
        <ToolbarActions label="Library controls">
          <button type="button">New book</button>
        </ToolbarActions>
      </ToolbarSlotProvider>,
    );

    expect(screen.queryByRole('button', { name: 'New book' })).toBeNull();
  });
});
