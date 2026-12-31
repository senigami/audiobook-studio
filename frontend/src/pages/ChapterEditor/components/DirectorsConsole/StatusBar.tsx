import React from 'react';
import { Check, CircleAlert, LoaderCircle, Pencil } from 'lucide-react';
import type { WorkspaceSaveState } from './WorkspaceContext';

interface StatusBarProps {
  words?: number;
  lines?: number;
  /** Lines with no character, which the Narrator reads. */
  byNarrator?: number;
  /** Null hides it. */
  saveState?: WorkspaceSaveState | null;
  onAir?: React.ReactNode;
  onRender?: () => void;
  renderLabel?: string;
  renderDisabled?: boolean;
  /** Nothing has changed since the last render, so the button is not the primary one. */
  renderQuiet?: boolean;
  /** Another button on screen is the recommended step. */
  renderSecondary?: boolean;
}

const SAVE_LABEL: Record<WorkspaceSaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  unsaved: 'Unsaved changes',
  error: 'Save failed',
};

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

/**
 * Bottom bar of the chapter workspace: counts on the left, save state and the
 * On Air indicator on the right, then the one primary action, Render chapter.
 */
export const StatusBar: React.FC<StatusBarProps> = ({
  words,
  lines,
  byNarrator,
  saveState = 'saved',
  onAir,
  onRender,
  renderLabel = 'Render chapter',
  renderDisabled,
  renderQuiet,
  renderSecondary,
}) => {
  const counts: string[] = [];
  if (typeof words === 'number') counts.push(plural(words, 'word', 'words'));
  if (typeof lines === 'number') counts.push(plural(lines, 'line', 'lines'));
  if (typeof byNarrator === 'number') counts.push(`${byNarrator.toLocaleString()} by Narrator`);

  const SaveIcon = saveState === 'saving' ? LoaderCircle : saveState === 'unsaved' ? Pencil : saveState === 'error' ? CircleAlert : Check;

  return (
    <footer className="workspace-status" data-testid="status-bar">
      <span className="workspace-status__counts">{counts.join(' · ')}</span>
      <span className="workspace-status__spacer" />
      {onAir}
      {saveState && (
        <span className={`workspace-status__save workspace-status__save--${saveState}`} role="status">
          <SaveIcon size={13} aria-hidden="true" className={saveState === 'saving' ? 'animate-spin' : undefined} />
          {SAVE_LABEL[saveState]}
        </span>
      )}
      <button
        type="button"
        className={`${renderSecondary ? 'btn-glass' : renderQuiet ? 'btn-ghost' : 'btn-primary'} workspace-status__render`}
        onClick={onRender}
        disabled={!onRender || renderDisabled}
        data-testid="render-chapter"
      >
        {renderLabel}
      </button>
    </footer>
  );
};
