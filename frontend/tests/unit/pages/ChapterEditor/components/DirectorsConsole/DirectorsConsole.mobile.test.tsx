import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { DirectorsConsole } from '@/pages/ChapterEditor/components/DirectorsConsole';
import { setDevModeEnabled } from '@/utils/devMode';

// The real tool bodies need Router and BookDataProvider context this suite
// does not set up; the stand-ins report through the real workspace channels.
vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/CastTool', async () => {
  const { InspectorContent, useWorkspaceActions } = await import('@/pages/ChapterEditor/components/DirectorsConsole/WorkspaceContext');
  const { useCompactInspector } = await import('@/pages/ChapterEditor/components/DirectorsConsole/WorkspaceContext');
  function CastBody() {
    const compact = useCompactInspector();
    useWorkspaceActions({ onRender: castRender, renderLabel: castActions.complete ? 'Complete render' : 'Render chapter', onComplete: castActions.complete ? castRender : undefined });
    return (
      <div data-testid="cast-tool-mock">
        Cast tool body
        <InspectorContent>
          <div data-testid="cast-inspector" data-compact={String(compact)}>Voices</div>
        </InspectorContent>
      </div>
    );
  }
  return {
    CastTool: {
      id: 'cast',
      label: 'Cast',
      icon: (props: any) => <svg data-testid="cast-icon-mock" {...props} />,
      component: CastBody,
      shortcut: 'V',
      demoPlaceholder: false,
    },
  };
});

vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/BoothTool', () => ({
  BoothTool: {
    id: 'booth',
    label: 'Listen',
    icon: (props: any) => <svg data-testid="booth-icon-mock" {...props} />,
    component: () => <div data-testid="booth-tool-mock">Booth tool body</div>,
    demoPlaceholder: false,
  },
}));

vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/ReviseTool', () => ({
  ReviseTool: { id: 'revise', label: 'Revise', icon: () => null, component: () => <div data-testid="revise-tool-mock">Revise body</div> },
}));

vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/WriteTool', () => ({
  WriteTool: { id: 'write', label: 'Write', icon: () => null, component: () => <div data-testid="write-tool-mock">Write body</div> },
}));

const castRender = vi.fn();
const castActions: { complete?: boolean } = {};

// Controls the mocked media query result per-test.
const matchMedia = vi.fn();
vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: (query: string) => matchMedia(query),
}));

const renderConsole = () => render(<MemoryRouter><DirectorsConsole /></MemoryRouter>);
const bottomBar = () => screen.getByRole('tablist', { name: /mode/i });

describe('DirectorsConsole on a phone (M3)', () => {
  beforeEach(() => {
    matchMedia.mockReset();
    castRender.mockReset();
    castActions.complete = false;
    localStorage.clear();
  });

  it('offers every mode in the bottom bar and keeps Cast as the opening mode', () => {
    matchMedia.mockReturnValue(true);
    renderConsole();

    const bar = bottomBar();
    ['Cast', 'Listen', 'Revise', 'Write'].forEach((label) => {
      expect(within(bar).getByRole('tab', { name: label })).toBeInTheDocument();
    });
    expect(within(bar).getByRole('tab', { name: 'Cast' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('cast-tool-mock')).toBeInTheDocument();
    expect(screen.queryByTestId('mode-switch')).not.toBeInTheDocument();
    ['Casting Call', 'Script Supervisor', 'Plugin'].forEach((label) => {
      expect(screen.queryByRole('tab', { name: label })).not.toBeInTheDocument();
    });
  });

  it('switches modes from the bottom bar', async () => {
    matchMedia.mockReturnValue(true);
    const user = userEvent.setup();
    renderConsole();
    await user.click(within(bottomBar()).getByRole('tab', { name: 'Revise' }));
    expect(screen.getByTestId('revise-tool-mock')).toBeInTheDocument();
    await user.click(within(bottomBar()).getByRole('tab', { name: 'Write' }));
    expect(screen.getByTestId('write-tool-mock')).toBeInTheDocument();
  });

  it('shows the inspector as a sheet that starts compact and expands from its grabber', async () => {
    matchMedia.mockReturnValue(true);
    const user = userEvent.setup();
    renderConsole();
    const inspector = screen.getByTestId('inspector');
    expect(inspector).toHaveClass('workspace-inspector--sheet');
    expect(screen.getByTestId('cast-inspector')).toHaveAttribute('data-compact', 'true');

    const grabber = screen.getByTestId('inspector-grabber');
    expect(grabber).toHaveAttribute('aria-expanded', 'false');
    await user.click(grabber);
    expect(grabber).toHaveAttribute('aria-expanded', 'true');
    expect(inspector).toHaveClass('workspace-inspector--expanded');
    expect(screen.getByTestId('cast-inspector')).toHaveAttribute('data-compact', 'false');
  });

  it('moves Render chapter into More and drops the status bar and inspector toggle', async () => {
    matchMedia.mockReturnValue(true);
    const user = userEvent.setup();
    renderConsole();
    expect(screen.queryByTestId('status-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('inspector-toggle')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(within(screen.getByRole('menu', { name: 'More' })).getByRole('menuitem', { name: 'Render chapter' }));
    expect(castRender).toHaveBeenCalledTimes(1);
  });

  it('lists Complete render once in More when the render action is Complete render', async () => {
    matchMedia.mockReturnValue(true);
    castActions.complete = true;
    const user = userEvent.setup();
    renderConsole();
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(within(screen.getByRole('menu', { name: 'More' })).getAllByRole('menuitem', { name: 'Complete render' })).toHaveLength(1);
  });

  it('collapses the sheet from its grabber while Pronunciation is open, closing the panel', async () => {
    matchMedia.mockReturnValue(true);
    const user = userEvent.setup();
    render(<MemoryRouter><DirectorsConsole lexicon={<div data-testid="lexicon-stub">Entries</div>} /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(within(screen.getByRole('menu', { name: 'More' })).getByRole('menuitemcheckbox', { name: 'Pronunciation' }));
    const grabber = screen.getByTestId('inspector-grabber');
    expect(grabber).toHaveAttribute('aria-expanded', 'true');
    await user.click(grabber);
    expect(screen.getByTestId('inspector-grabber')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('lexicon-stub')).not.toBeInTheDocument();
  });

  it('falls back to Cast when a placeholder tool is open and the window narrows to a phone', async () => {
    setDevModeEnabled(true);
    matchMedia.mockReturnValue(false);
    const user = userEvent.setup();
    const { rerender } = renderConsole();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(within(screen.getByRole('menu', { name: 'More' })).getByRole('menuitem', { name: 'Script Supervisor' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Coming soon');

    matchMedia.mockReturnValue(true);
    rerender(<MemoryRouter><DirectorsConsole /></MemoryRouter>);
    expect(screen.getByTestId('cast-tool-mock')).toBeInTheDocument();
    expect(within(bottomBar()).getByRole('tab', { name: 'Cast' })).toHaveAttribute('aria-selected', 'true');
    setDevModeEnabled(false);
  });

  it('renders the full mode switch and status bar at desktop width', () => {
    matchMedia.mockReturnValue(false);
    renderConsole();

    const modeSwitch = screen.getByTestId('mode-switch');
    ['Cast', 'Listen', 'Revise', 'Write'].forEach((label) => {
      expect(within(modeSwitch).getByRole('tab', { name: label })).toBeInTheDocument();
    });
    expect(screen.getByTestId('status-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('inspector-grabber')).not.toBeInTheDocument();
  });

  it('keeps the active mode across a resize from desktop to phone', async () => {
    matchMedia.mockReturnValue(false);
    const user = userEvent.setup();
    const { rerender } = renderConsole();
    await user.click(within(screen.getByTestId('mode-switch')).getByRole('tab', { name: 'Revise' }));

    matchMedia.mockReturnValue(true);
    rerender(<MemoryRouter><DirectorsConsole /></MemoryRouter>);

    expect(within(bottomBar()).getByRole('tab', { name: 'Revise' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('revise-tool-mock')).toBeInTheDocument();
  });
});
