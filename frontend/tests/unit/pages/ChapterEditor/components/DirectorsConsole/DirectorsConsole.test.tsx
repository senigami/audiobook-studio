import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { LexiconPrefillContext } from '@/pages/Book/components/lexiconPrefill';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { DirectorsConsole } from '@/pages/ChapterEditor/components/DirectorsConsole';
import { useDirtyGuard } from '@/pages/ChapterEditor/components/DirectorsConsole/DirtyGuardContext';
import {
  InspectorContent,
  useModeExit,
  useWorkspaceActions,
  useWorkspaceBridge,
  useWorkspaceStatus,
  useWorkspaceView,
} from '@/pages/ChapterEditor/components/DirectorsConsole/WorkspaceContext';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { isRailCollapsed, setRailCollapsed } from '@/utils/railState';
import type { Job } from '@/types';
import { setDevModeEnabled } from '@/utils/devMode';

// ConfirmModal animates its exit; a synchronous stub keeps the guard tests
// deterministic.
vi.mock('@/components/overlays/ConfirmModal', () => ({
  ConfirmModal: ({ isOpen, title, message, onConfirm, onCancel, confirmText, cancelText = 'Cancel' }: any) => {
    if (!isOpen) return null;
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
        <h3 id="confirm-modal-title">{title}</h3>
        <p>{message}</p>
        <button type="button" onClick={onCancel}>{cancelText}</button>
        <button type="button" onClick={onConfirm}>{confirmText}</button>
      </div>
    );
  },
}));

// The real Cast body pulls the whole studio data chain; this stand-in uses
// the real workspace channels the way Cast does, so the shell is what is
// under test.
const castExit = vi.fn();
const castExport = vi.fn();
const castSaveNext = vi.fn();
const castComplete = vi.fn();
const castRender = vi.fn();
const castChanges: { run?: () => void } = {};
const castBlock: { reason?: string } = {};

function CastToolMockBody() {
  const { setDirty } = useDirtyGuard();
  const view = useWorkspaceView();
  const bridge = useWorkspaceBridge();
  useModeExit(castExit);
  useWorkspaceStatus({ lines: 9, byNarrator: 1, saveState: 'saved' });
  useWorkspaceActions({
    onExport: castExport,
    onSaveAndNext: castSaveNext,
    onComplete: castComplete,
    onRenderChanges: castChanges.run,
    onRender: castRender,
    renderLabel: 'Render chapter',
    renderDisabled: Boolean(castBlock.reason),
    renderBlockedReason: castBlock.reason,
  });
  return (
    <div data-testid="cast-tool-mock" data-view={view.viewMode} data-safe={String(view.showSafeText)} data-numbers={String(view.showNumbers)}>
      Cast body
      <button type="button" onClick={() => setDirty(true, 'Unsaved cast change')}>Make dirty</button>
      <button type="button" onClick={() => bridge?.switchMode?.('write')}>Open Write from the tool</button>
      <InspectorContent>
        <div data-testid="cast-inspector">Cast list</div>
      </InspectorContent>
    </div>
  );
}

vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/CastTool', () => ({
  CastTool: { id: 'cast', label: 'Cast', icon: () => null, component: CastToolMockBody },
}));

vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/BoothTool', () => ({
  BoothTool: { id: 'booth', label: 'Booth', icon: () => null, component: () => <div data-testid="booth-tool-mock">Booth body</div> },
}));

vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/ReviseTool', () => ({
  ReviseTool: { id: 'revise', label: 'Revise', icon: () => null, component: () => <div data-testid="revise-tool-mock">Revise body</div> },
}));

// Write is real (its Focus toggle is under test); its editor and data are stubbed.
vi.mock('@/pages/Book/BookDataContext', () => ({ useBookDataContext: vi.fn() }));
vi.mock('@/pages/Book/components/ChapterTextPanel', () => ({
  ChapterTextPanel: (props: any) => (
    <section aria-label="Chapter text" data-variant={props.variant}>
      <button type="button" onClick={() => props.onDirtyChange?.(true)}>Change the text</button>
    </section>
  ),
}));

function renderConsole(props: Partial<React.ComponentProps<typeof DirectorsConsole>> = {}) {
  return render(
    <MemoryRouter initialEntries={['/book/b1/chapter/c1?chapter=c1']}>
      <DirectorsConsole
        leading={<span>Chapter nav</span>}
        lexicon={<div data-testid="lexicon-stub">Lexicon entries</div>}
        wordCount={412}
        chapterTitle={props.chapterTitle}
        onRenameChapter={props.onRenameChapter}
        onOpenFullReader={props.onOpenFullReader ?? vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );
}

const modeTab = (name: string) => within(screen.getByTestId('mode-switch')).getByRole('tab', { name });

async function openMenu(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('button', { name: label }));
  return screen.getByRole('menu', { name: label });
}

describe('DirectorsConsole workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    castBlock.reason = undefined;
    vi.mocked(useBookDataContext).mockReturnValue({ chapters: [{ id: 'c1', title: 'One' }], reload: vi.fn() } as any);
  });

  it('shows one toolbar with the title, the four modes, Play, Text width, More and the inspector toggle, and nothing else', () => {
    renderConsole();
    const toolbar = screen.getByTestId('workspace-toolbar');
    expect(within(toolbar).getByText('Chapter nav')).toBeInTheDocument();
    expect(within(screen.getByTestId('mode-switch')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Cast', 'Listen', 'Revise', 'Write']);
    expect(within(toolbar).getByRole('button', { name: 'Play chapter' })).toBeDisabled();
    expect(within(toolbar).getByRole('button', { name: 'Text width' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.getByTestId('inspector-toggle')).toBeInTheDocument();
    // View options and the chapter-actions menu moved into More and the title menu.
    expect(within(toolbar).queryByRole('button', { name: 'View options' })).not.toBeInTheDocument();
    expect(within(toolbar).queryByRole('button', { name: /^Chapter actions/ })).not.toBeInTheDocument();
    expect(within(toolbar).getAllByRole('button')).toHaveLength(4);
    expect(screen.queryByRole('tablist', { name: "Director's Console tools" })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Casting Call' })).not.toBeInTheDocument();
  });

  it('opens on the requested mode and reports each mode the user switches to', () => {
    const onToolChange = vi.fn();
    renderConsole({ initialToolId: 'booth', onToolChange });
    expect(modeTab('Listen')).toHaveAttribute('aria-selected', 'true');
    expect(onToolChange).not.toHaveBeenCalled();

    fireEvent.click(modeTab('Write'));
    expect(onToolChange).toHaveBeenCalledWith('write');
    expect(modeTab('Write')).toHaveAttribute('aria-selected', 'true');
  });

  it('puts the active mode inspector content in the right-hand inspector and hides it with the toggle', async () => {
    const user = userEvent.setup();
    renderConsole();
    const inspector = screen.getByTestId('inspector');
    expect(within(inspector).getByTestId('cast-inspector')).toBeInTheDocument();
    expect(inspector).toBeVisible();
    await user.click(screen.getByTestId('inspector-toggle'));
    expect(inspector).not.toBeVisible();
    await user.click(screen.getByTestId('inspector-toggle'));
    expect(inspector).toBeVisible();
  });

  it('shows words, lines, Narrator lines, save state and one Render chapter button in the status bar', async () => {
    const user = userEvent.setup();
    renderConsole();
    const bar = screen.getByTestId('status-bar');
    expect(bar).toHaveTextContent('412 words · 9 lines · 1 by Narrator');
    expect(bar).toHaveTextContent('Saved');
    expect(within(bar).getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByTestId('render-chapter'));
    expect(castRender).toHaveBeenCalledTimes(1);
  });

  it('keeps the save state visible in Listen', async () => {
    const user = userEvent.setup();
    renderConsole();
    await user.click(modeTab('Listen'));
    expect(screen.getByTestId('status-bar')).toHaveTextContent('Saved');
  });

  it('says Unsaved changes in Write while the draft differs from the saved text', async () => {
    const user = userEvent.setup();
    renderConsole();
    await user.click(modeTab('Write'));
    expect(screen.getByTestId('status-bar')).toHaveTextContent('Saved');
    await user.click(screen.getByRole('button', { name: 'Change the text' }));
    expect(screen.getByTestId('status-bar')).toHaveTextContent('Unsaved changes');
  });

  it('renames a chapter with Enter and cancels with Escape', async () => {
    const user = userEvent.setup();
    const rename = vi.fn().mockResolvedValue(undefined);
    renderConsole({ chapterTitle: 'Old chapter', onRenameChapter: rename, leading: undefined });
    await user.click(screen.getByRole('button', { name: 'Rename chapter' }));
    const input = screen.getByRole('textbox', { name: 'Chapter title' });
    expect(input).toHaveValue('Old chapter');
    await user.clear(input);
    await user.type(input, 'New chapter{Enter}');
    expect(rename).toHaveBeenCalledWith('New chapter');
    await user.click(screen.getByRole('button', { name: 'Rename chapter' }));
    await user.type(screen.getByRole('textbox', { name: 'Chapter title' }), ' ignored{Escape}');
    expect(rename).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox', { name: 'Chapter title' })).not.toBeInTheDocument();
  });

  it('keeps the rename field and shows an error when saving fails', async () => {
    const user = userEvent.setup();
    const rename = vi.fn().mockRejectedValue(new Error('network'));
    renderConsole({ chapterTitle: 'Old chapter', onRenameChapter: rename, leading: undefined });
    await user.click(screen.getByRole('button', { name: 'Rename chapter' }));
    await user.type(screen.getByRole('textbox', { name: 'Chapter title' }), ' revised{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not rename chapter');
    expect(screen.getByRole('textbox', { name: 'Chapter title' })).toHaveValue('Old chapter revised');
  });

  it('hands a leading render function the rename action, so the title menu can start a rename', async () => {
    const user = userEvent.setup();
    const rename = vi.fn().mockResolvedValue(undefined);
    renderConsole({
      chapterTitle: 'Old chapter',
      onRenameChapter: rename,
      leading: ({ onRename }) => <button type="button" onClick={onRename}>Menu rename</button>,
    });
    await user.click(screen.getByRole('button', { name: 'Menu rename' }));
    const input = screen.getByRole('textbox', { name: 'Chapter title' });
    await user.clear(input);
    await user.type(input, 'Renamed{Enter}');
    expect(rename).toHaveBeenCalledWith('Renamed');
  });

  describe('every old header and rail function is reachable from the toolbar menus', () => {
    it('the View section of More switches Book, Screenplay and Stage and toggles safe text and section numbers', async () => {
      const user = userEvent.setup();
      renderConsole();
      let menu = await openMenu(user, 'More');
      expect(within(menu).getByRole('menuitemradio', { name: 'Book' })).toHaveAttribute('aria-checked', 'true');
      const stageItem = within(menu).getByRole('menuitemradio', { name: 'Stage' });
      expect(stageItem).not.toHaveAttribute('aria-disabled', 'true');
      await user.click(within(menu).getByRole('menuitemradio', { name: 'Screenplay' }));
      expect(screen.getByTestId('cast-tool-mock')).toHaveAttribute('data-view', 'script');

      menu = await openMenu(user, 'More');
      await user.click(within(menu).getByRole('menuitemradio', { name: 'Stage' }));
      expect(screen.getByTestId('cast-tool-mock')).toHaveAttribute('data-view', 'stage');
      menu = await openMenu(user, 'More');
      expect(within(menu).getByRole('menuitemradio', { name: 'Stage' })).toHaveAttribute('aria-checked', 'true');
      await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'Safe text' }));
      menu = await openMenu(user, 'More');
      await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'Section numbers' }));
      expect(screen.getByTestId('cast-tool-mock')).toHaveAttribute('data-safe', 'true');
      expect(screen.getByTestId('cast-tool-mock')).toHaveAttribute('data-numbers', 'true');
    });

    it('More menu offers export, save and next, complete, full reader and Pronunciation, and no placeholder tools', async () => {
      const onOpenFullReader = vi.fn();
      const user = userEvent.setup();
      renderConsole({ onOpenFullReader });
      let menu = await openMenu(user, 'More');
      for (const label of ['Export WAV', 'Export MP3', 'Save and next', 'Complete render', 'Open full reader']) {
        expect(within(menu).getByRole('menuitem', { name: label })).toBeInTheDocument();
      }
      expect(within(menu).getByRole('menuitemcheckbox', { name: 'Pronunciation' })).toBeInTheDocument();
      expect(within(menu).getByRole('menuitem', { name: 'Casting Call' })).toBeInTheDocument();
      for (const label of ['Script Supervisor', 'Plugin']) {
        expect(within(menu).queryByRole('menuitem', { name: label })).not.toBeInTheDocument();
      }

      await user.click(within(menu).getByRole('menuitem', { name: 'Export MP3' }));
      expect(castExport).toHaveBeenCalledWith('mp3');
      menu = await openMenu(user, 'More');
      await user.click(within(menu).getByRole('menuitem', { name: 'Save and next' }));
      expect(castSaveNext).toHaveBeenCalledTimes(1);
      menu = await openMenu(user, 'More');
      await user.click(within(menu).getByRole('menuitem', { name: 'Complete render' }));
      expect(castComplete).toHaveBeenCalledTimes(1);
      menu = await openMenu(user, 'More');
      await user.click(within(menu).getByRole('menuitem', { name: 'Open full reader' }));
      expect(onOpenFullReader).toHaveBeenCalledTimes(1);

      menu = await openMenu(user, 'More');
      await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'Pronunciation' }));
      expect(within(screen.getByTestId('inspector')).getByTestId('lexicon-stub')).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Close Pronunciation panel' }));
      expect(screen.queryByTestId('lexicon-stub')).not.toBeInTheDocument();
    });

    it('offers Fix pronunciation for a word selected in the chapter text and hands it to the panel', async () => {
      const user = userEvent.setup();
      const Probe = () => {
        const prefill = React.useContext(LexiconPrefillContext);
        return <div data-testid="prefill">{prefill ? `${prefill.word}#${prefill.nonce}` : 'none'}</div>;
      };
      renderConsole({ lexicon: <Probe /> });
      let menu = await openMenu(user, 'More');
      expect(within(menu).queryByRole('menuitem', { name: /Fix pronunciation/ })).toBeNull();
      await user.keyboard('{Escape}');

      const select = (parent: HTMLElement, text: string) => {
        const holder = document.createElement('span');
        holder.textContent = text;
        parent.appendChild(holder);
        act(() => {
          document.getSelection()?.selectAllChildren(holder);
          document.dispatchEvent(new Event('selectionchange'));
        });
      };
      const canvas = screen.getByRole('tabpanel');
      select(canvas, '  Cthulhu ');
      // A selection outside the text, such as in the menu, keeps the last word.
      select(document.body, 'More words');

      menu = await openMenu(user, 'More');
      await user.click(within(menu).getByRole('menuitem', { name: 'Fix pronunciation of "Cthulhu"' }));
      expect(within(screen.getByTestId('inspector')).getByTestId('prefill')).toHaveTextContent('Cthulhu#1');

      select(canvas, 'A whole sentence is far too long to be a pronunciation fix.');
      menu = await openMenu(user, 'More');
      expect(within(menu).queryByRole('menuitem', { name: /Fix pronunciation/ })).toBeNull();
    });

    it('offers Render changes only when the mode reports changed lines to render', async () => {
      const user = userEvent.setup();
      const first = renderConsole();
      const menu = await openMenu(user, 'More');
      expect(within(menu).queryByRole('menuitem', { name: 'Render changes' })).toBeNull();
      first.unmount();

      castChanges.run = vi.fn();
      try {
        renderConsole();
        await user.click(within(await openMenu(user, 'More')).getByRole('menuitem', { name: 'Render changes' }));
        expect(castChanges.run).toHaveBeenCalledTimes(1);
        expect(castRender).not.toHaveBeenCalled();
      } finally {
        castChanges.run = undefined;
      }
    });

    it('offers the View section only in Cast, the mode that reads it', async () => {
      const user = userEvent.setup();
      renderConsole();
      let menu = await openMenu(user, 'More');
      expect(within(menu).getByRole('menuitemradio', { name: 'Screenplay' })).toBeInTheDocument();
      await user.keyboard('{Escape}');
      await user.click(modeTab('Listen'));
      menu = await openMenu(user, 'More');
      expect(within(menu).queryByRole('menuitemradio', { name: 'Screenplay' })).not.toBeInTheDocument();
      expect(within(menu).getByRole('menuitemcheckbox', { name: 'Pronunciation' })).toBeInTheDocument();
    });

    it('lists the placeholder tools in More only in developer mode', async () => {
      setDevModeEnabled(true);
      const user = userEvent.setup();
      renderConsole();
      const menu = await openMenu(user, 'More');
      for (const label of ['Script Supervisor', 'Plugin']) {
        expect(within(menu).getByRole('menuitem', { name: label })).toBeInTheDocument();
      }
      await user.click(within(menu).getByRole('menuitem', { name: 'Script Supervisor' }));
      expect(screen.getByRole('tabpanel')).toHaveTextContent('Coming soon');
      setDevModeEnabled(false);
    });
  });

  describe('keyboard shortcuts and the unsaved-changes guard', () => {
    it('V, R, E and W switch modes and Esc returns to Cast', () => {
      renderConsole();
      fireEvent.keyDown(window, { key: 'r' });
      expect(modeTab('Listen')).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('booth-tool-mock')).toBeInTheDocument();
      fireEvent.keyDown(window, { key: 'E' });
      expect(modeTab('Revise')).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(window, { key: 'w' });
      expect(modeTab('Write')).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(modeTab('Cast')).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(window, { key: 'e' });
      fireEvent.keyDown(window, { key: 'v' });
      expect(modeTab('Cast')).toHaveAttribute('aria-selected', 'true');
    });

    it('ignores shortcuts typed into a text field', () => {
      renderConsole();
      const input = document.createElement('textarea');
      document.body.appendChild(input);
      fireEvent.keyDown(input, { key: 'r' });
      expect(modeTab('Cast')).toHaveAttribute('aria-selected', 'true');
      input.remove();
    });

    it('asks before a shortcut or a click leaves a mode with unsaved changes', async () => {
      const user = userEvent.setup();
      renderConsole();
      await user.click(screen.getByRole('button', { name: 'Make dirty' }));
      fireEvent.keyDown(window, { key: 'r' });
      expect(await screen.findByRole('dialog')).toHaveTextContent(/unsaved changes in cast/i);
      expect(modeTab('Cast')).toHaveAttribute('aria-selected', 'true');
      await user.click(screen.getByRole('button', { name: 'Stay' }));
      expect(modeTab('Cast')).toHaveAttribute('aria-selected', 'true');

      await user.click(modeTab('Revise'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Switch anyway' }));
      expect(modeTab('Revise')).toHaveAttribute('aria-selected', 'true');

      // The flag resets after a confirmed switch.
      await user.click(modeTab('Write'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(modeTab('Write')).toHaveAttribute('aria-selected', 'true');
    });
  });

  // #618: a tool (the long-sentence link in Cast) can open another mode.
  describe('switching mode from inside a tool', () => {
    it('opens the requested mode and records it, as the mode switch does', async () => {
      const user = userEvent.setup();
      const onToolChange = vi.fn();
      renderConsole({ onToolChange });
      await user.click(screen.getByRole('button', { name: 'Open Write from the tool' }));
      expect(modeTab('Write')).toHaveAttribute('aria-selected', 'true');
      expect(onToolChange).toHaveBeenCalledWith('write');
      expect(castExit).toHaveBeenCalledTimes(1);
    });

    it('asks first when the mode has unsaved changes', async () => {
      const user = userEvent.setup();
      renderConsole();
      await user.click(screen.getByRole('button', { name: 'Make dirty' }));
      await user.click(screen.getByRole('button', { name: 'Open Write from the tool' }));
      expect(await screen.findByRole('dialog')).toHaveTextContent(/unsaved changes in cast/i);
      expect(modeTab('Cast')).toHaveAttribute('aria-selected', 'true');
    });
  });

  describe('blocked render', () => {
    it('keeps the Render chapter label, disables it and shows the reason with an Open Engines fix', async () => {
      castBlock.reason = 'All voice engines are turned off.';
      const onOpenEngineSettings = vi.fn();
      const user = userEvent.setup();
      renderConsole({ onOpenEngineSettings });
      expect(screen.getByTestId('render-chapter')).toHaveTextContent('Render chapter');
      expect(screen.getByTestId('render-chapter')).toBeDisabled();
      const banner = screen.getByTestId('render-blocked-banner');
      expect(banner).toHaveTextContent('All voice engines are turned off.');
      await user.click(within(banner).getByRole('button', { name: 'Open Engines' }));
      expect(onOpenEngineSettings).toHaveBeenCalledTimes(1);
    });

    it('shows no banner when the mode can render, even with a host reason', () => {
      renderConsole({ renderBlockedReason: 'The chapter voice is unavailable.' });
      // The Cast stand-in reports onRender and no reason: the mode's word wins.
      expect(screen.queryByTestId('render-blocked-banner')).not.toBeInTheDocument();
      expect(screen.getByTestId('render-chapter')).not.toBeDisabled();
    });

    it('shows the host reason in a mode that reports no render action', async () => {
      const user = userEvent.setup();
      renderConsole({ renderBlockedReason: 'The chapter voice is unavailable.' });
      await user.click(modeTab('Listen'));
      expect(screen.getByTestId('render-blocked-banner')).toHaveTextContent('The chapter voice is unavailable.');
    });
  });

  describe('render on leaving Cast', () => {
    it('runs the Cast exit hook once when leaving Cast, and not between other modes', async () => {
      const user = userEvent.setup();
      renderConsole();
      await user.click(modeTab('Listen'));
      expect(castExit).toHaveBeenCalledTimes(1);
      await user.click(modeTab('Revise'));
      await user.click(modeTab('Write'));
      expect(castExit).toHaveBeenCalledTimes(1);
    });

    it('also runs it when the user confirms "switch anyway" over unsaved changes', async () => {
      const user = userEvent.setup();
      renderConsole();
      await user.click(screen.getByRole('button', { name: 'Make dirty' }));
      await user.click(modeTab('Listen'));
      expect(castExit).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Switch anyway' }));
      expect(castExit).toHaveBeenCalledTimes(1);
    });
  });

  describe('On Air', () => {
    const job = (status: Job['status'], progress?: number) => ({ id: 'j1', status, progress } as unknown as Job);

    it('shows while this chapter renders and in every mode', async () => {
      const user = userEvent.setup();
      const { rerender } = renderConsole({ chapterJob: job('running', 0.47) });
      expect(screen.getByTestId('on-air')).toHaveTextContent('On AirRendering 47%');
      await user.click(modeTab('Listen'));
      expect(screen.getByTestId('on-air')).toBeInTheDocument();
      rerender(
        <MemoryRouter>
          <DirectorsConsole chapterJob={job('done', 1)} />
        </MemoryRouter>,
      );
      expect(screen.queryByTestId('on-air')).not.toBeInTheDocument();
    });

    it('reads Queued before the render starts and is absent with no job', () => {
      const { unmount } = renderConsole({ chapterJob: job('queued') });
      expect(screen.getByTestId('on-air')).toHaveTextContent('Queued');
      unmount();
      renderConsole();
      expect(screen.queryByTestId('on-air')).not.toBeInTheDocument();
    });
  });

  describe('Write', () => {
    it('opens the editor ready to type in', async () => {
      const user = userEvent.setup();
      renderConsole();
      await user.click(modeTab('Write'));
      expect(screen.getByRole('region', { name: 'Chapter text' })).toHaveAttribute('data-variant', 'immediate');
    });

    it('Focus hides the inspector and collapses the app rail, and turning it off restores both', async () => {
      const user = userEvent.setup();
      setRailCollapsed(false);
      renderConsole();
      await user.click(modeTab('Write'));
      const inspector = screen.getByTestId('inspector');
      expect(inspector).toBeVisible();

      await user.click(within(inspector).getByTestId('focus-toggle'));
      expect(inspector).not.toBeVisible();
      expect(isRailCollapsed()).toBe(true);

      await user.click(screen.getByTestId('focus-toggle'));
      expect(inspector).toBeVisible();
      expect(isRailCollapsed()).toBe(false);
    });

    it('leaving Write ends Focus and restores the rail', async () => {
      const user = userEvent.setup();
      setRailCollapsed(false);
      renderConsole();
      await user.click(modeTab('Write'));
      await user.click(within(screen.getByTestId('inspector')).getByTestId('focus-toggle'));
      expect(isRailCollapsed()).toBe(true);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(modeTab('Cast')).toHaveAttribute('aria-selected', 'true');
      expect(isRailCollapsed()).toBe(false);
      expect(screen.getByTestId('inspector')).toBeVisible();
    });
  });
});
