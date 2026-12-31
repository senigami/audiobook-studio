import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Bookmark, ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import { api } from '@/api';
import { countRenderedChapters } from '@/app/layout/bookToolbarModel';
import { ChapterImportBar } from '@/pages/Book/components/ChapterImportBar';
import { NewChapterDraft } from '@/pages/Book/components/NewChapterDraft';
import { holdDraft } from '@/pages/Book/lib/newChapterDraft';
import { AddChapterModal } from '@/pages/Book/components/AddChapterModal';
import { ChapterTable } from '@/pages/Book/components/ChapterTable';
import { BookmarkList } from '@/components/BookmarkList';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { FirstStartNote } from '@/components/FirstStartNote';
import { firstStartReason, voiceFirstStartEngine } from '@/utils/firstStart';
import { setLastChapter } from '@/pages/Book/lib/stages';
import { setLastChapterTab } from '@/pages/Book/lib/chapterTab';
import { setQueueDrawerReturnFocus } from '@/app/queueDrawerStore';
import { emitToast } from '@/utils/toast';
import { downloadBlob } from '@/utils/chapterEditorHelpers';
import { getChapterImportError, getChapterImportFileTitle, isSupportedChapterImportFile } from '@/pages/Book/lib/chapterImport';
import { removeBookmark, useBookBookmarks } from '@/store/bookmarks';
import type { Chapter } from '@/types';

/**
 * Book-scoped bookmarks panel — every bookmark across every chapter in THIS
 * book (never other books). Reuses the shared BookmarkList presentational component
 * and store/bookmarks.ts as the single data source.
 */
function ContentsBookmarksPanel({
  bookId,
  onOpenChapter,
}: {
  bookId: string;
  onOpenChapter: (chapterId: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const bookmarks = useBookBookmarks(bookId);

  return (
    <div className="bookmarks-panel">
      <button
        type="button"
        className="bookmarks-panel__toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <Bookmark size={12} aria-hidden="true" />
        <span className="bookmarks-panel__toggle-label">
          Bookmarks <span className="bookmarks-panel__count">({bookmarks.length})</span>
        </span>
        {open ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
      </button>

      {open && (
        <BookmarkList
          entries={bookmarks.map((bm) => ({ id: bm.id, label: bm.label }))}
          onNavigate={(id) => {
            const bm = bookmarks.find((b) => b.id === id);
            if (bm) onOpenChapter(bm.chapterId);
          }}
          onRemove={removeBookmark}
          emptyMessage="No bookmarks yet — use the Bookmark button in the chapter workspace to tag a scene."
        />
      )}
    </div>
  );
}

function usePublishReadiness(chapters: Chapter[]) {
  return useMemo(() => {
    const total = chapters.length;
    const rendered = countRenderedChapters(chapters);
    const allReady = total > 0 && rendered === total;
    return { total, rendered, allReady };
  }, [chapters]);
}

export function ContentsStage() {
  const {
    actions,
    chapters,
    jobs,
    projectVoiceStatus,
    effectiveProjectVoice,
    reload,
    engines,
  } = useBookDataContext();
  const { bookId } = useParams<{ bookId: string }>();
  const navigate = useNavigate();
  const { total, rendered, allReady } = usePublishReadiness(chapters);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(chapters[0]?.id ?? null);
  const [showAddChapterModal, setShowAddChapterModal] = useState(false);
  const queueRemainingRef = useRef<HTMLButtonElement>(null);

  const effectiveSelectedChapterId = useMemo(() => {
    if (selectedChapterId && chapters.some((chapter) => chapter.id === selectedChapterId)) {
      return selectedChapterId;
    }
    return chapters[0]?.id ?? null;
  }, [chapters, selectedChapterId]);

  const handleRenameChapter = async (chapterId: string, title: string) => {
    await api.updateChapter(chapterId, { title });
    await reload();
  };

  const handleExportSample = async (chapter: Chapter) => {
    try {
      const blob = await api.exportChapterVideo(chapter.id, { projectId: chapter.project_id });
      downloadBlob(blob, `${chapter.title || 'chapter'}-sample.mp4`);
    } catch (e) {
      console.error("Failed to export sample video", e);
      emitToast(e instanceof Error ? e.message : "Couldn't export the video. Please try again.");
    }
  };

  const handleCreateChapter = async (title: string, text: string, file: File | null) => {
    // Failure already surfaces a toast from useProjectActions.handleCreateChapter itself.
    const created = await actions.handleCreateChapter(title, text, file, chapters.length);
    if (created) {
      setShowAddChapterModal(false);
    }
  };

  // A blank chapter being added: its text box shows before the server answers.
  const [newDraft, setNewDraft] = useState<{ title: string; failed: boolean } | null>(null);
  const draftRef = useRef<HTMLTextAreaElement | null>(null);
  const typedRef = useRef('');
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  /** A blank chapter opens straight into Write. */
  const handleStartBlank = async (title: string) => {
    setShowAddChapterModal(false);
    setNewDraft({ title, failed: false });
    let createdId: string | null = null;
    const created = await actions.handleCreateChapter(title, '', null, chapters.length, (chapter) => {
      createdId = chapter.id;
    });
    if (!created) {
      setNewDraft({ title, failed: true });
      return;
    }
    // Still in the box when the person stayed; the editor picks it up by id.
    if (createdId) holdDraft(createdId, typedRef.current);
    typedRef.current = '';
    if (!mountedRef.current) return;
    setNewDraft(null);
    if (createdId && bookId) {
      setLastChapterTab(createdId, 'write');
      setLastChapter(bookId, createdId);
      navigate(`/book/${bookId}/chapter/${createdId}`);
    }
  };

  /** Imports each supported file as a chapter, in order; resolves to the files that failed to import. */
  const handleImportFiles = async (files: FileList | File[] | null | undefined): Promise<File[]> => {
    const fileList = files ? Array.from(files) : [];
    if (fileList.length === 0) return [];
    const failed: File[] = [];
    const validFiles = fileList.filter(isSupportedChapterImportFile);
    const invalidFiles = fileList.filter((file) => !isSupportedChapterImportFile(file));
    invalidFiles.forEach((file) => emitToast(getChapterImportError(file)));
    for (const [index, file] of validFiles.entries()) {
      const created = await actions.handleCreateChapter(getChapterImportFileTitle(file), '', file, chapters.length + index);
      if (!created) {
        failed.push(file);
        emitToast(`Couldn't import "${file.name}". Please try again.`);
      }
    }
    return failed;
  };

  /** Open the Chapter Workspace for the given chapter. */
  const handleOpenChapter = (chapterId: string) => {
    if (!bookId) return;
    setLastChapter(bookId, chapterId);
    navigate(`/book/${bookId}/chapter/${chapterId}`);
  };

  if (newDraft) {
    return (
      <NewChapterDraft
        title={newDraft.title}
        textareaRef={draftRef}
        failed={newDraft.failed}
        onType={(text) => { typedRef.current = text; }}
        onRetry={() => { draftRef.current?.focus(); void handleStartBlank(newDraft.title); }}
        onDiscard={() => { typedRef.current = ''; setNewDraft(null); }}
      />
    );
  }

  const waitingEngine = voiceFirstStartEngine(projectVoiceStatus, engines);

  return (
    <section className="manuscript-stage" aria-label="Contents">
      {waitingEngine ? <FirstStartNote engine={waitingEngine} engines={engines} /> : !projectVoiceStatus.enabled && projectVoiceStatus.message && (
        <div className="manuscript-stage__engine-warning" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Project Default Voice Engine Unavailable</strong>
            <span>{projectVoiceStatus.message}</span>
          </div>
        </div>
      )}

      <div className="manuscript-stage__actions">
        {allReady && (
          <button
            type="button"
            className="manuscript-stage__publish-link"
            onClick={() => navigate(`/book/${bookId}/publish`)}
            aria-label="Book ready. Open Publish"
          >
            Book ready
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
        <ChapterImportBar onImportFiles={handleImportFiles} submitting={actions.submitting} compact />
        <button
          ref={queueRemainingRef}
          type="button"
          className="btn-ghost"
          onClick={async () => {
            // The button is disabled while it queues, so the slide-out is told where focus returns (#610).
            setQueueDrawerReturnFocus(queueRemainingRef.current);
            const result = await actions.handleQueueAllUnprocessed(chapters, jobs, effectiveProjectVoice);
            if (!result?.success) setQueueDrawerReturnFocus(null);
          }}
          disabled={actions.submitting || !projectVoiceStatus.enabled}
          title={!projectVoiceStatus.enabled ? firstStartReason(waitingEngine) ?? 'All TTS engines are turned off on the Engines page' : 'Queue all unprocessed chapters'}
        >
          Queue Remaining
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setShowAddChapterModal(true)}
          disabled={actions.submitting}
        >
          + New chapter
        </button>
      </div>

      {!allReady && total > 0 && (
        <p className="manuscript-stage__render-progress">
          {rendered} of {total} chapter{total !== 1 ? 's' : ''} rendered
        </p>
      )}

      <div className="manuscript-stage__table-column">
        <ChapterTable
          chapters={chapters}
          jobs={jobs}
          selectedChapterId={effectiveSelectedChapterId}
          onSelectChapter={setSelectedChapterId}
          onReorder={actions.handleReorderChapters}
          onRenameChapter={handleRenameChapter}
          onQueueChapter={(chapter, options) => void actions.handleQueueChapter(chapter.id, undefined, options?.rebuild)}
          onResetAudio={(chapterId) => void actions.handleResetChapterAudio(chapterId)}
          onDeleteChapter={(chapterId) => void actions.handleDeleteChapter(chapterId, chapters.find((c) => c.id === chapterId)?.title)}
          onExportSample={handleExportSample}
          anyEnginesEnabled={projectVoiceStatus.enabled}
          onOpenChapter={handleOpenChapter}
        />
      </div>

      {bookId && <ContentsBookmarksPanel bookId={bookId} onOpenChapter={handleOpenChapter} />}

      <AddChapterModal
        isOpen={showAddChapterModal}
        onClose={() => setShowAddChapterModal(false)}
        onSubmit={(title, text, file) => void handleCreateChapter(title, text, file)}
        onStartBlank={(title) => void handleStartBlank(title)}
        onImportFiles={async (files) => {
          const failed = await handleImportFiles(files);
          if (failed.length === 0) setShowAddChapterModal(false);
          return failed;
        }}
        submitting={actions.submitting}
        defaultTitle={`Chapter ${chapters.length + 1}`}
      />
    </section>
  );
}
