import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Focus } from 'lucide-react';
import { useParams } from 'react-router-dom';
import type { DirectorsTool } from '../types';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { ChapterTextPanel } from '@/pages/Book/components/ChapterTextPanel';
import { heldDraft } from '@/pages/Book/lib/newChapterDraft';
import type { Chapter } from '@/types';
import { useDirtyGuard } from '../DirtyGuardContext';
import { CanvasHudContent, InspectorContent, useWorkspaceBridge, useWorkspaceStatus, type WorkspaceStatusReport } from '../WorkspaceContext';
import { WriteLinePlay } from './WriteLinePlay';

/**
 * Write mode: the canvas becomes the plain-text chapter editor.
 *
 * The text is editable as soon as the mode opens. Draft and Ready chapters
 * autosave; changes to a Cast or Rendered chapter are committed through the
 * resync preview. A Play button follows the paragraph holding the caret.
 *
 * Focus hides the inspector and collapses the app rail; the workspace
 * restores both when Focus is turned off or the user leaves Write.
 */
const WriteToolBody: React.FC = () => {
  const { chapters, loading, reload, jobs, chapterUpdate } = useBookDataContext();
  const { setDirty } = useDirtyGuard();
  const bridge = useWorkspaceBridge();
  const [localFocus, setLocalFocus] = useState(false);
  const focusMode = bridge ? bridge.focusMode : localFocus;
  const setFocusMode = bridge ? bridge.setFocusMode : setLocalFocus;
  // The chapter route is the one source (#583): the workspace mounts each
  // tool per chapter, so there is no ?chapter= read and no first-chapter fallback.
  const { chapterId: routeChapterId } = useParams<{ chapterId?: string }>();
  const resolvedChapterId = routeChapterId || null;
  const { bookId } = useParams<{ bookId?: string }>();
  // A chapter just added is known to be blank, so its box shows before the
  // chapter list has it: letters typed in that gap would otherwise be lost.
  const [justAdded] = useState(() => Boolean(resolvedChapterId) && heldDraft(resolvedChapterId!) !== undefined);
  const selectedChapter = chapters.find((chapter) => chapter.id === resolvedChapterId)
    || (justAdded && resolvedChapterId && bookId
      ? { id: resolvedChapterId, project_id: bookId, title: '', text_content: '', char_count: 0, audio_status: 'unprocessed' } as Chapter
      : null);

  const rendering = Object.values(jobs ?? {}).some((job) =>
    job.chapter_id === resolvedChapterId
    && !job.segment_ids?.length
    && ['queued', 'preparing', 'running', 'finalizing', 'waiting_for_resources'].includes(job.status));

  const handleDirtyChange = useCallback((dirty: boolean) => {
    setDirty(dirty, dirty ? 'Uncommitted chapter text edit' : undefined);
  }, [setDirty]);

  // Leaving Write by any route (chapter change, unmount) ends Focus.
  useEffect(() => () => setFocusMode(false), [setFocusMode]);

  const [saveState, setSaveState] = useState<WorkspaceStatusReport['saveState']>();
  useWorkspaceStatus({ saveState });

  const toggleFocus = () => setFocusMode(!focusMode);

  return (
    <div className="write-tool" data-testid="write-tool">
      <ChapterTextPanel
        chapter={selectedChapter}
        onSaved={reload}
        onDirtyChange={handleDirtyChange}
        onSaveStateChange={setSaveState}
        variant="immediate"
        showTitle={false}
        chapterLoading={loading}
        rendering={rendering}
        updateTick={chapterUpdate?.chapterId === resolvedChapterId ? chapterUpdate?.tick : 0}
        EditorAside={WriteLinePlay}
      />

      {focusMode ? (
        <CanvasHudContent>
          <button
            type="button"
            className="painting-hud write-tool__focus-exit"
            onClick={toggleFocus}
            aria-pressed="true"
            data-testid="focus-toggle"
          >
            <Focus size={13} aria-hidden="true" />
            Exit Focus
          </button>
        </CanvasHudContent>
      ) : (
        <InspectorContent>
          <p className="workspace-inspector__caption">
            The whole chapter as plain text. Paragraph breaks become lines.
          </p>
          <button
            type="button"
            className="btn-ghost write-tool__focus-toggle"
            onClick={toggleFocus}
            aria-pressed="false"
            data-testid="focus-toggle"
          >
            <Focus size={14} aria-hidden="true" />
            Focus
          </button>
        </InspectorContent>
      )}
    </div>
  );
};

export const WriteTool: DirectorsTool = {
  id: 'write',
  label: 'Write',
  description: 'Write: edit the whole chapter as plain text',
  icon: FileText,
  component: WriteToolBody,
  demoPlaceholder: false
};
