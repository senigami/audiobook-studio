import React, { useEffect, useState } from 'react';
import { Ellipsis, Pause, PanelRight, PencilLine, Play } from 'lucide-react';
import { TextWidthControl } from './TextWidthControl';
import { ToolbarMenu, type ToolbarMenuEntry } from './ToolbarMenu';

export interface ModeTab {
  id: string;
  label: string;
  shortcut?: string;
}

/** What the toolbar hands its leading content: a way to start renaming. */
export interface ToolbarLeadingContext {
  onRename?: () => void;
}

export type ToolbarLeading = React.ReactNode | ((context: ToolbarLeadingContext) => React.ReactNode);

interface WorkspaceToolbarProps {
  /** Chapter wayfinding: back and the title with its chapter menu. */
  leading?: ToolbarLeading;
  chapterTitle: string;
  chapterId?: string;
  onRenameChapter?: (title: string) => Promise<void>;
  modes: ModeTab[];
  activeModeId: string;
  onSelectMode: (id: string) => void;
  showModeSwitch?: boolean;
  canPlay: boolean;
  isPlaying: boolean;
  onTogglePlay: () => void;
  overflowEntries: ToolbarMenuEntry[];
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  showDesktopControls?: boolean;
  /** The canvas whose text the Text width slider sizes. */
  canvas?: HTMLElement | null;
}

/**
 * The chapter workspace's single toolbar row (M3): the title with its
 * chapter menu on the left, the Cast / Listen / Revise / Write switch in the
 * middle, then Play, Text width, one More menu and the inspector toggle on the right.
 * Rename replaces the title with a field until it is saved or cancelled.
 */
export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  leading,
  chapterTitle,
  chapterId,
  onRenameChapter,
  modes,
  activeModeId,
  onSelectMode,
  showModeSwitch = true,
  canPlay,
  isPlaying,
  onTogglePlay,
  overflowEntries,
  inspectorOpen,
  onToggleInspector,
  showDesktopControls = true,
  canvas = null,
}) => {
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(chapterTitle);
  const [savingTitle, setSavingTitle] = useState(false);
  const [renameError, setRenameError] = useState('');
  useEffect(() => { setRenaming(false); setRenameError(''); }, [chapterId, chapterTitle]);
  const saveTitle = async () => {
    const title = titleDraft.trim();
    if (!title || savingTitle || !onRenameChapter) return;
    setSavingTitle(true);
    setRenameError('');
    try {
      await onRenameChapter(title);
      setRenaming(false);
    } catch {
      setRenameError('Could not rename chapter. Try again.');
    } finally {
      setSavingTitle(false);
    }
  };
  const startRename = onRenameChapter ? () => {
    setTitleDraft(chapterTitle);
    setRenameError('');
    setRenaming(true);
  } : undefined;
  // With no wayfinding from the host (a tool tested on its own), the title
  // and a Rename button stand in for the chapter menu.
  const leadingContent = typeof leading === 'function'
    ? leading({ onRename: startRename })
    : leading ?? (
      <>
        <span className="workspace-toolbar__title">{chapterTitle}</span>
        {startRename && (
          <button type="button" className="workspace-toolbar__icon-btn" onClick={startRename} aria-label="Rename chapter" title="Rename chapter">
            <PencilLine size={15} aria-hidden="true" />
          </button>
        )}
      </>
    );

  return (
    <div className="workspace-toolbar" role="toolbar" aria-label="Chapter workspace" data-testid="workspace-toolbar">
      <div className="workspace-toolbar__leading">
        {renaming && onRenameChapter ? (
          <form className="workspace-toolbar__rename" onSubmit={(event) => { event.preventDefault(); void saveTitle(); }}>
            <input autoFocus className="workspace-toolbar__rename-input" aria-label="Chapter title" value={titleDraft} disabled={savingTitle}
              onChange={(event) => setTitleDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenaming(false); }
              }} />
            <button type="submit" className="btn-primary workspace-toolbar__rename-btn" disabled={savingTitle || !titleDraft.trim()}>Save</button>
            <button type="button" className="btn-ghost workspace-toolbar__rename-btn" disabled={savingTitle} onClick={() => setRenaming(false)}>Cancel</button>
            {renameError && <span role="alert">{renameError}</span>}
          </form>
        ) : leadingContent}
      </div>

      <div className="workspace-toolbar__center">
        {showModeSwitch && (
          <div className="workspace-segmented" role="tablist" aria-label="Chapter editor modes" data-testid="mode-switch">
            {modes.map((mode) => {
              const selected = mode.id === activeModeId;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-keyshortcuts={mode.shortcut}
                  title={mode.shortcut ? `${mode.label} (${mode.shortcut})` : mode.label}
                  className={`workspace-segmented__item${selected ? ' workspace-segmented__item--selected' : ''}`}
                  onClick={() => onSelectMode(mode.id)}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="workspace-toolbar__trailing">
        <button
          type="button"
          className="workspace-toolbar__icon-btn"
          onClick={onTogglePlay}
          disabled={!canPlay}
          aria-label={isPlaying ? 'Pause chapter' : 'Play chapter'}
          title={canPlay ? (isPlaying ? 'Pause chapter' : 'Play chapter') : 'No rendered audio yet'}
        >
          {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </button>
        {showDesktopControls && <TextWidthControl canvas={canvas} />}
        <ToolbarMenu label="More" trigger={<Ellipsis size={16} aria-hidden="true" />} entries={overflowEntries} />
        {showDesktopControls && (
          <button
            type="button"
            className="workspace-toolbar__icon-btn"
            onClick={onToggleInspector}
            aria-pressed={inspectorOpen}
            aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
            title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
            data-testid="inspector-toggle"
          >
            <PanelRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
