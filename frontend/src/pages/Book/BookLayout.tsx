import { api } from '@/api';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { RouteRedirect } from '@/app/RouteTransition';
import { useEffect, useMemo, useState } from 'react';
import { setBookIdentity } from '@/app/layout/bookIdentityStore';
import { recordRecentBook } from '@/app/layout/recentBooks';
import { BOOK_STAGE_PANEL_ID } from '@/app/layout/bookToolbarModel';
import type { Job, SegmentProgress, Settings, Speaker, SpeakerProfile, TtsEngine } from '@/types';
import { BookDataProvider, useBookDataContext } from '@/pages/Book/BookDataContext';
import { BookStage as BookInfoStage } from '@/pages/Book/stages/BookStage';
import { CastingStage } from '@/pages/Book/stages/CastingStage';
import { ContentsStage } from '@/pages/Book/stages/ContentsStage';
import { LexiconStage } from '@/pages/Book/stages/LexiconStage';
import { PublishStage } from '@/pages/Book/stages/PublishStage';
import { BackupsStage } from '@/pages/Book/stages/BackupsStage';
import { ChapterWorkspaceHeader } from '@/pages/Book/components/ChapterWorkspaceHeader';
import { LexiconPanel } from '@/pages/Book/components/LexiconPanel';
import { DirectorsConsole } from '@/pages/ChapterEditor/components/DirectorsConsole';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { pickRelevantJob } from '@/utils/jobSelection';
import { ACTIVE_STATUSES } from '@/utils/jobStatus';
import { failureReasons } from '@/pages/ChapterEditor/components/DirectorsConsole/failureRecovery';
import {
  BOOK_STAGE_LABELS,
  getLastStage,
  isBookStage,
  isToolbarStage,
  resolveLegacyStage,
  setLastChapter,
  setLastStage,
  type BookStage,
} from '@/pages/Book/lib/stages';
import { getLastChapterTab, setLastChapterTab } from '@/pages/Book/lib/chapterTab';
import { directorsConsoleTools } from '@/pages/ChapterEditor/components/DirectorsConsole/registry';
import { hostRenderBlockedReason, hostRenderState, isLargeChapter, isRenderUpToDate, largeChapterConfirm, REBUILD_CONFIRM } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/renderAction';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';
import { firstStartEngine, voiceFirstStartEngine } from '@/utils/firstStart';

const CHAPTER_TAB_IDS = directorsConsoleTools.map((tool) => tool.id);

interface BookLayoutProps {
  jobs?: Record<string, Job>;
  segmentProgress?: Record<string, SegmentProgress>;
  speakerProfiles?: SpeakerProfile[];
  speakers?: Speaker[];
  settings?: Partial<Settings>;
  engines?: TtsEngine[];
  refreshTrigger?: number;
  segmentUpdate?: { chapterId: string; tick: number };
  chapterUpdate?: { chapterId: string; tick: number };
  onOpenQueue?: () => void;
}

export function BookIndexRedirect() {
  const { bookId } = useParams<{ bookId: string }>();

  if (!bookId) {
    return <RouteRedirect to="/library" replace />;
  }

  return <RouteRedirect to={`/book/${bookId}/${getLastStage(bookId)}`} replace />;
}

function StageContent({ stage }: { stage: BookStage }) {
  if (stage === 'book') {
    return <BookInfoStage />;
  }
  if (stage === 'contents') {
    return <ContentsStage />;
  }
  if (stage === 'cast') {
    return <CastingStage />;
  }
  if (stage === 'pronunciation') {
    return <LexiconStage />;
  }
  if (stage === 'publish') {
    return <PublishStage />;
  }
  if (stage === 'backups') {
    return <BackupsStage />;
  }
  return null;
}

function BookIdentityPublisher() {
  const {
    actions,
    chapters,
    jobs,
    project,
    totalRuntime,
    totalPredicted,
    projectVoiceStatus,
  } = useBookDataContext();

  useEffect(() => {
    if (!project) {
      setBookIdentity(null);
      return;
    }

    setBookIdentity({
      id: project.id,
      title: project.name,
      author: project.author,
      series: project.series,
      coverUrl: project.cover_image_path,
      runtimeSeconds: totalRuntime,
      predictedSeconds: totalPredicted,
      chapters,
      jobs,
      anyEnginesEnabled: projectVoiceStatus.enabled,
      actions: {
        onQueueChapter: (chapter) => void actions.handleQueueChapter(chapter.id),
        onResetAudio: (chapterId) => void actions.handleResetChapterAudio(chapterId),
        onDeleteChapter: (chapterId) => void actions.handleDeleteChapter(chapterId, chapters.find((c) => c.id === chapterId)?.title),
      },
    });

    return () => setBookIdentity(null);
  }, [actions, chapters, jobs, project, totalRuntime, totalPredicted, projectVoiceStatus.enabled]);

  // The sidebar's "Recent books" list: record the visit once the book loads.
  const projectId = project?.id;
  const projectName = project?.name;
  const projectCover = project?.cover_image_path ?? null;
  useEffect(() => {
    if (!projectId || !projectName) return;
    recordRecentBook({ id: projectId, title: projectName, coverUrl: projectCover });
  }, [projectId, projectName, projectCover]);

  return null;
}

/** Chapter Workspace — renders when a chapter is opened from Contents. */
function ChapterWorkspace({ bookId, chapterId }: { bookId: string; chapterId: string }) {
  const { actions, chapters, jobs, reload, project, engines, projectVoiceStatus, speakerProfiles, segmentUpdate, chapterUpdate } = useBookDataContext();
  const navigate = useNavigate();

  const chapter = chapters.find((c) => c.id === chapterId);
  // Empty until the book data has it: a new chapter's id is not a title.
  const chapterTitle = chapter?.title ?? '';

  // Persist the last-opened chapter so Contents can restore it.
  useEffect(() => {
    setLastChapter(bookId, chapterId);
  }, [bookId, chapterId]);

  const chapterJob = useMemo(
    () => pickRelevantJob(
      Object.values(jobs).filter((job) =>
        job.project_id === bookId &&
        (job.chapter_id === chapterId || job.chapter_file?.includes(chapterId)),
      ),
    ),
    [bookId, chapterId, jobs],
  );

  const chapterJobs = Object.values(jobs).filter((job) =>
    job.project_id === bookId &&
    (job.chapter_id === chapterId || job.chapter_file?.includes(chapterId)));
  // The failed bar reads the chapter's lines again when a render or a line changes.
  const failedRefreshKey = [
    ...chapterJobs.map((job) => `${job.id}:${job.status}`),
    segmentUpdate?.chapterId === chapterId ? segmentUpdate.tick : 0,
    chapterUpdate?.chapterId === chapterId ? chapterUpdate.tick : 0,
  ].join('|');
  const failedReasons = failureReasons(chapterJobs);

  // Why Render chapter cannot run, for modes that do not work it out
  // themselves (Cast checks the chapter's own voice).
  const renderBlockedReason = useMemo(
    () => hostRenderBlockedReason({ engines, speakerProfiles, projectVoiceStatus, chapterVoice: chapter?.speaker_profile_name }),
    [engines, speakerProfiles, projectVoiceStatus, chapter?.speaker_profile_name],
  );

  const blockedEngine = voiceFirstStartEngine(
    chapter?.speaker_profile_name
      ? resolveVoiceEngineStatus(chapter.speaker_profile_name, engines, speakerProfiles)
      : projectVoiceStatus,
    engines,
  ) ?? (engines?.some((e) => e.enabled && e.status === 'ready') ? null : firstStartEngine(engines));

  // Render chapter for modes that report no render of their own (Write,
  // Revise, Listen): the same label as Cast, and a chapter that already has
  // its final render rebuilds after a confirm instead of queueing a no-op (#608).
  const hostRender = hostRenderState(chapter);
  // Held per chapter: a confirm left open across a chapter change never
  // rebuilds the chapter the user moved to.
  const [confirmRebuildFor, setConfirmRebuildFor] = useState<string | null>(null);
  // A chapter over the large-chapter size asks first, as Cast does (#619);
  // a rebuild asks its own question instead, as in Cast.
  const [confirmLargeFor, setConfirmLargeFor] = useState<string | null>(null);
  const handleRenderChapter = () => {
    if (hostRender.rebuild) setConfirmRebuildFor(chapterId);
    else if (isLargeChapter(chapter?.char_count)) setConfirmLargeFor(chapterId);
    else void actions.handleQueueChapter(chapterId);
  };
  const largeConfirm = largeChapterConfirm(chapter?.char_count ?? 0);

  const chapterAudioUrl = chapter?.audio_file_path
    ? `/api/projects/${bookId}/chapters/${chapterId}/assets/audio?filename=${encodeURIComponent(chapter.audio_file_path)}`
    : null;

  return (
    <section className="chapter-workspace" aria-label={`Chapter workspace: ${chapterTitle}`}>
      <DirectorsConsole
        key={chapterId}
        initialToolId={getLastChapterTab(chapterId, CHAPTER_TAB_IDS)}
        onToolChange={(toolId) => setLastChapterTab(chapterId, toolId)}
        leading={({ onRename }) => (
          <ChapterWorkspaceHeader
            bookId={bookId}
            bookTitle={project?.name}
            chapters={chapters}
            activeChapterId={chapterId}
            jobs={jobs}
            onRename={onRename}
          />
        )}
        lexicon={<LexiconPanel projectId={bookId} series={project?.series} />}
        chapterTitle={chapterTitle}
        chapterId={chapterId}
        onRenameChapter={async (title) => {
          await api.updateChapter(chapterId, { title });
          await reload();
        }}
        wordCount={chapter?.word_count}
        chapterJob={chapterJob}
        failedReasons={failedReasons}
        failedRefreshKey={failedRefreshKey}
        renderActive={chapterJobs.some((job) => ACTIVE_STATUSES.has(job.status))}
        onOpenEngineSettings={() => navigate('/engines')}
        chapterAudioUrl={chapterAudioUrl}
        // Until the chapter loads its size and audio are unknown, so a click would skip both confirms.
        onRenderChapter={chapter ? handleRenderChapter : undefined}
        renderLabel={hostRender.label}
        renderUpToDate={isRenderUpToDate(chapter)}
        renderBlockedReason={renderBlockedReason}
        blockedEngine={blockedEngine}
        engines={engines}
        onOpenFullReader={() => navigate(`/book/${bookId}/chapter/${chapterId}/reader`)}
      />
      <ConfirmModal
        isOpen={confirmRebuildFor === chapterId}
        title={REBUILD_CONFIRM.title}
        message={REBUILD_CONFIRM.message}
        confirmText={REBUILD_CONFIRM.confirmText}
        isDestructive
        onCancel={() => setConfirmRebuildFor(null)}
        onConfirm={() => {
          const target = confirmRebuildFor;
          setConfirmRebuildFor(null);
          if (target === chapterId) void actions.handleQueueChapter(target, undefined, true);
        }}
      />
      <ConfirmModal
        isOpen={confirmLargeFor === chapterId}
        title={largeConfirm.title}
        message={largeConfirm.message}
        confirmText={largeConfirm.confirmText}
        onCancel={() => setConfirmLargeFor(null)}
        onConfirm={() => {
          const target = confirmLargeFor;
          setConfirmLargeFor(null);
          if (target === chapterId) void actions.handleQueueChapter(target);
        }}
      />
    </section>
  );
}

export function BookLayout({
  jobs = {},
  segmentProgress = {},
  speakerProfiles = [],
  speakers = [],
  settings,
  engines = [],
  refreshTrigger = 0,
  segmentUpdate,
  chapterUpdate,
  onOpenQueue,
}: BookLayoutProps) {
  const { bookId, stage, chapterId } = useParams<{ bookId: string; stage: string; chapterId?: string }>();
  const location = useLocation();
  const validStage = isBookStage(stage) ? stage : null;

  // The route is authoritative for the stage; remember it so /book/:id returns here.
  useEffect(() => {
    if (bookId && validStage) {
      setLastStage(bookId, validStage);
    }
  }, [bookId, validStage]);

  if (!bookId) {
    return <RouteRedirect to="/library" replace />;
  }

  // Chapter workspace route: /book/:bookId/chapter/:chapterId
  const isChapterWorkspace = Boolean(chapterId);

  if (!isChapterWorkspace && !validStage) {
    // Renamed stages keep their old links working (`lexicon` -> `pronunciation`).
    const renamed = resolveLegacyStage(stage);
    if (renamed) {
      return <RouteRedirect to={{ pathname: `/book/${bookId}/${renamed}`, search: location.search }} replace />;
    }
    return <RouteRedirect to={`/book/${bookId}`} replace />;
  }

  return (
    <BookDataProvider
      jobs={jobs}
      segmentProgress={segmentProgress}
      speakerProfiles={speakerProfiles}
      speakers={speakers}
      settings={settings}
      engines={engines}
      refreshTrigger={refreshTrigger}
      segmentUpdate={segmentUpdate}
      chapterUpdate={chapterUpdate}
      onOpenQueue={onOpenQueue}
    >
      <BookIdentityPublisher />
      <section className="book-layout" aria-label="Book">
        {/* The stages are switched from the window toolbar (BookToolbar). */}
        {isChapterWorkspace ? (
          <>
            <h1 className="sr-only">Chapter editor</h1>
            <ChapterWorkspace bookId={bookId} chapterId={chapterId!} />
          </>
        ) : (
          <div
            id={BOOK_STAGE_PANEL_ID}
            role={isToolbarStage(validStage!) ? 'tabpanel' : undefined}
            aria-label={isToolbarStage(validStage!) ? BOOK_STAGE_LABELS[validStage!] : undefined}
          >
            <h1 className="sr-only">{BOOK_STAGE_LABELS[validStage!]}</h1>
            <StageContent stage={validStage!} />
          </div>
        )}
      </section>
    </BookDataProvider>
  );
}
