import React, { useEffect, useState } from 'react';
import { Ellipsis, Pause, PanelRight, Play, SlidersHorizontal } from 'lucide-react';
import { ToolbarMenu, type ToolbarMenuEntry } from './ToolbarMenu';
import type { WorkspaceView } from './WorkspaceContext';

export interface ModeTab {
  id: string;
  label: string;
  shortcut?: string;
}

interface WorkspaceToolbarProps {
  /** Chapter wayfinding: back, title with chapter menu, prev/next. */
  leading?: React.ReactNode;
  chapterTitle: string;
  chapterId?: string;
  onRenameChapter?: (title: string) => Promise<void>;
  modes: ModeTab[];
  activeModeId: string;
  onSelectMode: (id: string) => void;
  showModeSwitch?: boolean;
  view: WorkspaceView;
  canPlay: boolean;
  isPlaying: boolean;
  onTogglePlay: () => void;
  overflowEntries: ToolbarMenuEntry[];
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  showDesktopControls?: boolean;
}

/**
 * The chapter workspace's single toolbar row: wayfinding on the left, the
 * Cast / Listen / Revise / Write switch in the middle, then View, Play, the
 * overflow menu and the inspector toggle on the right.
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
  view,
  canPlay,
  isPlaying,
  onTogglePlay,
  overflowEntries,
  inspectorOpen,
  onToggleInspector,
  showDesktopControls = true,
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
  const viewEntries: ToolbarMenuEntry[] = [
    { kind: 'heading', id: 'view-heading', label: 'View' },
    { kind: 'check', id: 'view-book', role: 'menuitemradio', label: 'Book', checked: view.viewMode === 'book', onSelect: () => view.setViewMode('book') },
    { kind: 'check', id: 'view-script', role: 'menuitemradio', label: 'Screenplay', checked: view.viewMode === 'script', onSelect: () => view.setViewMode('script') },
    // No stage layout exists in the product yet; listed so the menu matches
    // the approved design, and disabled rather than faked.
    { kind: 'check', id: 'view-stage', role: 'menuitemradio', label: 'Stage', checked: false, disabled: true, onSelect: () => undefined },
    { kind: 'separator', id: 'view-sep' },
    { kind: 'check', id: 'view-safe', label: 'Safe text', checked: view.showSafeText, onSelect: () => view.setShowSafeText(!view.showSafeText) },
    { kind: 'check', id: 'view-numbers', label: 'Section numbers', checked: view.showNumbers, onSelect: () => view.setShowNumbers(!view.showNumbers) },
  ];

  return (
    <div className="workspace-toolbar" role="toolbar" aria-label="Chapter workspace" data-testid="workspace-toolbar">
      <div className="workspace-toolbar__leading">
        {leading}
        {onRenameChapter && (renaming ? (
          <form className="workspace-toolbar__rename" onSubmit={(event) => { event.preventDefault(); void saveTitle(); }}>
            <input autoFocus className="workspace-toolbar__rename-input" aria-label="Chapter title" value={titleDraft} disabled={savingTitle}
              onChange={(event) => setTitleDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenaming(false); }
              }} />
            <button type="submit" disabled={savingTitle || !titleDraft.trim()}>Save</button>
            <button type="button" disabled={savingTitle} onClick={() => setRenaming(false)}>Cancel</button>
            {renameError && <span role="alert">{renameError}</span>}
          </form>
        ) : (
          <ToolbarMenu label="Chapter actions" trigger={<Ellipsis size={16} aria-hidden="true" />} align="start"
            entries={[{ kind: 'item', id: 'rename-chapter', label: 'Rename chapter', onSelect: () => {
              setTitleDraft(chapterTitle); setRenameError(''); setRenaming(true);
            } }]} />
        ))}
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
        {showDesktopControls && (
          <ToolbarMenu label="View options" trigger={<SlidersHorizontal size={16} aria-hidden="true" />} entries={viewEntries} />
        )}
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
