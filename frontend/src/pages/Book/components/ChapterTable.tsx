import { useRef, useState } from 'react';
import { Reorder } from 'framer-motion';
import { ChevronRight, Download, Pause, Pencil, Play, RefreshCw, Trash2, Video, MoreHorizontal } from 'lucide-react';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { StatusOrb } from '@/components/ui/StatusOrb';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { PredictiveProgressBar } from '@/components/progress/PredictiveProgressBar/PredictiveProgressBar';
import { isRenderComplete } from '@/components/progress/PredictiveProgressBar/predictiveProgressBarHelpers';
import { usePlayerBus, loadAndPlay, play, pause } from '@/store/playerBus';
import { REBUILD_CONFIRM } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/renderAction';
import { deriveChapterLifecycle, type ChapterLifecycle } from '@/pages/Book/lib/chapterLifecycle';
import { buildChapterAudioUrl } from '@/pages/Book/lib/chapterAudioUrl';
import { pickRelevantJob, isChapterScopedJob, isMainQueueSegmentItem } from '@/utils/jobSelection';
import { isPendingJobStatus } from '@/utils/jobStatus';
import { AcxStatusCapsule } from '@/pages/Book/components/AcxStatusCapsule';
import { useDevMode } from '@/utils/devMode';
import type { Chapter, Job } from '@/types';

const LARGE_CHAPTER_CHAR_THRESHOLD = 50_000;

interface ChapterTableProps {
  chapters: Chapter[];
  jobs: Record<string, Job>;
  selectedChapterId?: string | null;
  onSelectChapter: (chapterId: string) => void;
  onReorder: (chapters: Chapter[]) => void;
  onRenameChapter: (chapterId: string, title: string) => void | Promise<void>;
  onQueueChapter: (chapter: Chapter, options?: { rebuild: boolean }) => void;
  onResetAudio: (chapterId: string) => void;
  onDeleteChapter: (chapterId: string) => void;
  onExportSample: (chapter: Chapter) => void;
  anyEnginesEnabled?: boolean;
  /** When provided, clicking a chapter row opens the Chapter Workspace. */
  onOpenChapter?: (chapterId: string) => void;
}

function pickChapterJob(chapter: Chapter, jobs: Record<string, Job>): Job | undefined {
  return pickRelevantJob(
    Object.values(jobs).filter((job) =>
      job.project_id === chapter.project_id &&
      (job.chapter_id === chapter.id || job.chapter_file?.includes(chapter.id)),
    ),
  );
}

/** A finished render the row's chapter data does not show yet. */
interface Watched {
  jobId: string;
  /** The chapter as it read when the job finished; null while the job runs. */
  staleAs: string | null;
}

const audioStateOf = (chapter: Chapter) =>
  [chapter.audio_status, chapter.audio_generated_at, chapter.audio_file_path, chapter.has_wav, chapter.text_last_modified].join('|');

/**
 * Chapters whose render just finished but whose refreshed data has not arrived.
 * Without this the row reads "Not rendered" for a moment in between.
 */
function useJustRendered(chapters: Chapter[], jobs: Record<string, Job>): Set<string> {
  const [watched, setWatched] = useState<Record<string, Watched>>({});
  const next: Record<string, Watched> = {};
  const justRendered = new Set<string>();
  let changed = false;
  for (const chapter of chapters) {
    const active = pickChapterJob(chapter, jobs);
    const before = watched[chapter.id];
    let now: Watched | undefined;
    if (active) {
      // A line render leaves the chapter itself unrendered.
      if (isChapterScopedJob(active)) now = before?.jobId === active.id ? before : { jobId: active.id, staleAs: null };
    } else if (before && jobs[before.jobId]?.status === 'done') {
      const reads = audioStateOf(chapter);
      if (before.staleAs === null) now = { jobId: before.jobId, staleAs: reads };
      else if (before.staleAs === reads) now = before;
      if (now) justRendered.add(chapter.id);
    }
    if (now) next[chapter.id] = now;
    if (now?.jobId !== before?.jobId || now?.staleAs !== before?.staleAs) changed = true;
  }
  // Adjusted while rendering, so no frame shows the gap.
  if (changed) setWatched(next);
  return justRendered;
}

/** The words in a row's status capsule; anything else reads as plain "Not rendered". */
const CAPSULES: Partial<Record<ChapterLifecycle, { label: string; tone: string }>> = {
  Rendered: { label: 'Rendered', tone: 'done' },
  Stale: { label: 'Changed', tone: 'changed' },
  Error: { label: 'Error', tone: 'error' },
};

/** The queue row's words for a job in progress. */
const BAR_LABELS: Record<string, string> = {
  running: 'Processing...',
  preparing: 'Preparing...',
  finalizing: 'Finalizing...',
};

function formatLength(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) return `${hours} hr ${minutes} min`;
  return minutes ? `${minutes} min ${total % 60} sec` : `${total} sec`;
}

function subtitleOf(chapter: Chapter): string {
  const words = chapter.word_count ?? 0;
  const parts = [`${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`];
  if (chapter.audio_length_seconds && chapter.audio_length_seconds > 0) parts.push(formatLength(chapter.audio_length_seconds));
  return parts.join(' · ');
}

/** The row's name box. Enter or leaving it saves; Escape cancels. */
function RenameField({ title, onDone }: { title: string; onDone: (next: string | null, fromKeyboard: boolean) => void }) {
  const [value, setValue] = useState(title);
  // Closing the box can also blur it; only the first answer counts.
  const answered = useRef(false);
  const answer = (next: string | null, fromKeyboard: boolean) => {
    if (answered.current) return;
    answered.current = true;
    onDone(next, fromKeyboard);
  };
  return (
    <input
      className="chapter-table__rename"
      aria-label="Chapter name"
      autoFocus
      value={value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); answer(value, true); }
        if (event.key === 'Escape') { event.preventDefault(); answer(null, true); }
      }}
      onBlur={() => answer(value, false)}
    />
  );
}

// ---------------------------------------------------------------------------
// Confirm-state shape: each destructive action has its own pending payload.
// ---------------------------------------------------------------------------
type ConfirmState =
  | { kind: 'none' }
  | { kind: 'rebuild'; chapter: Chapter }
  | { kind: 'large'; chapter: Chapter }
  | { kind: 'reset'; chapterId: string }
  | { kind: 'delete'; chapterId: string };

export function ChapterTable({
  chapters,
  jobs,
  selectedChapterId,
  onSelectChapter,
  onReorder,
  onRenameChapter,
  onQueueChapter,
  onResetAudio,
  onDeleteChapter,
  onExportSample,
  anyEnginesEnabled = true,
  onOpenChapter,
}: ChapterTableProps) {
  const playerBus = usePlayerBus();
  const devMode = useDevMode();
  const [confirmState, setConfirmState] = useState<ConfirmState>({ kind: 'none' });
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const menuRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const justRendered = useJustRendered(chapters, jobs);
  // Reordering ends with a click on the dragged row, which must not open it.
  const draggedRef = useRef(false);

  const finishRename = (chapter: Chapter, next: string | null, fromKeyboard: boolean) => {
    setRenamingId(null);
    const title = next?.trim();
    if (title && title !== chapter.title) void onRenameChapter(chapter.id, title);
    // Leaving by the mouse keeps the focus where the user put it.
    if (fromKeyboard) menuRefs.current[chapter.id]?.querySelector('button')?.focus();
  };

  // RST-4: guard queue action before invoking the prop.
  const handleQueueWithGuard = (chapter: Chapter) => {
    const isFullyRendered = !!(chapter.has_wav || chapter.has_mp3 || chapter.has_m4a);
    if (isFullyRendered) {
      setConfirmState({ kind: 'rebuild', chapter });
      return;
    }
    if ((chapter.char_count ?? 0) > LARGE_CHAPTER_CHAR_THRESHOLD) {
      setConfirmState({ kind: 'large', chapter });
      return;
    }
    onQueueChapter(chapter);
  };

  const handleSort = () => {
    onReorder([...chapters].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })));
  };

  const confirmOpen = confirmState.kind !== 'none';

  return (
    <section className="chapter-table" aria-label="Manuscript chapters">
      <div className="chapter-table__toolbar">
        <h2>Chapters</h2>
        <button type="button" className="btn-ghost" onClick={handleSort} aria-label="Sort A-Z">
          Sort A-Z
        </button>
      </div>

      <Reorder.Group
        axis="y"
        values={chapters}
        onReorder={onReorder}
        className="chapter-table__body"
      >
        {chapters.map((chapter, index) => {
          const activeJob = pickChapterJob(chapter, jobs);
          const lifecycle = deriveChapterLifecycle(chapter);
          // Only stands in for "Not rendered"; data that says more wins.
          const standIn = !CAPSULES[lifecycle] && justRendered.has(chapter.id);
          const capsule = standIn ? CAPSULES.Rendered : CAPSULES[lifecycle];
          // The ring reads "All segments rendered. Ready to stitch final audio." in this state.
          const linesReady = !capsule && chapter.audio_status !== 'processing' && !chapter.has_m4a
            && (chapter.total_segments_count ?? 0) > 0
            && (chapter.done_segments_count ?? 0) >= (chapter.total_segments_count ?? 0);
          const plainStatus = linesReady ? 'Ready to stitch' : 'Not rendered';
          const subtitleId = `chapter-subtitle-${chapter.id}`;
          // A row that opens its chapter leaves nothing selected behind.
          const selected = !onOpenChapter && selectedChapterId === chapter.id;
          const hasChapterAudio = !!(chapter.has_wav || chapter.has_mp3 || chapter.has_m4a);

          // RST-1: progress bar state derived from active job (mirrors ChapterList.tsx:108–131).
          const displayStatus = isPendingJobStatus(activeJob?.status) ? 'queued' : activeJob?.status;
          const liveRenderBlockIsActive = !!activeJob && (
            !!activeJob.active_segment_id ||
            !!activeJob.active_render_batch_id ||
            typeof activeJob.active_render_batch_progress === 'number'
          );
          const renderGroupCount = activeJob?.render_group_count ?? 0;
          const completedRenderGroups = activeJob?.completed_render_groups ?? 0;
          const activeRenderGroupIndex = activeJob?.active_render_group_index ?? 0;
          const totalRenderWeight = activeJob?.total_render_weight ?? 0;
          const completedRenderWeight = activeJob?.completed_render_weight ?? 0;
          const activeRenderGroupWeight = activeJob?.active_render_group_weight ?? 0;
          const activeGroupProgress = activeRenderGroupIndex > completedRenderGroups
            ? Math.max(0, Math.min(activeJob?.active_segment_progress ?? 0, 1))
            : 0;
          const isGroupedChapterJob = !!activeJob && renderGroupCount > 0 && !isMainQueueSegmentItem(activeJob);
          const weightedGroupedProgress = totalRenderWeight > 0
            ? (((completedRenderWeight + (activeRenderGroupWeight * activeGroupProgress)) / totalRenderWeight) * 0.9)
            : 0;
          const backendGroupedProgress = activeJob?.grouped_progress ?? 0;
          const progressValue = displayStatus === 'finalizing'
            ? 1
            : activeJob
              ? Math.max(activeJob.progress ?? 0, backendGroupedProgress, weightedGroupedProgress)
              : 0;

          // RST-2: player-bus wiring for play/pause affordance.
          const audioPath = chapter.audio_file_path;
          const audioUrl = buildChapterAudioUrl(chapter);
          const isCurrentChapterAudio = audioUrl != null && playerBus.scope === 'chapter' && playerBus.audioUrl === audioUrl;
          const isChapterPlaying = isCurrentChapterAudio && playerBus.playing;

          return (
            <Reorder.Item
              key={chapter.id}
              value={chapter}
              className={selected ? 'chapter-table__row chapter-table__row--selected' : 'chapter-table__row'}
              data-testid={`chapter-table-row-${chapter.id}`}
              onPointerDown={() => { draggedRef.current = false; }}
              onDragStart={() => { draggedRef.current = true; }}
              onClick={() => { if (!draggedRef.current) (onOpenChapter ?? onSelectChapter)(chapter.id); }}
            >
              <span className="chapter-table__number" aria-hidden="true">{index + 1}</span>
              <span className="chapter-table__orb">
                <StatusOrb
                  chap={standIn ? { ...chapter, audio_status: 'done', has_wav: true } : chapter}
                  activeJob={activeJob}
                  queuePending={!activeJob && !standIn && chapter.audio_status === 'processing'}
                  doneSegments={standIn ? chapter.total_segments_count : chapter.done_segments_count}
                  totalSegments={chapter.total_segments_count}
                />
              </span>

              <div className="chapter-table__title">
                {renamingId === chapter.id ? (
                  <div onClick={(e) => e.stopPropagation()}>
                    <RenameField title={chapter.title} onDone={(next, fromKeyboard) => finishRename(chapter, next, fromKeyboard)} />
                  </div>
                ) : (
                  // The keyboard's way to open the row. The pointer goes through it to the
                  // row, because a drag cannot start on a button.
                  <button
                    type="button"
                    className="chapter-table__open"
                    onClick={(e) => { e.stopPropagation(); (onOpenChapter ?? onSelectChapter)(chapter.id); }}
                    aria-label={onOpenChapter ? `Open ${chapter.title}` : `Select ${chapter.title}`}
                    aria-describedby={subtitleId}
                  >
                    {chapter.title}
                  </button>
                )}
                <span id={subtitleId} className="chapter-table__subtitle">
                  {subtitleOf(chapter)}
                  {/* Phone width hides the capsule, so the subtitle says it instead. */}
                  {!activeJob && (
                    <span className={`chapter-table__subtitle-status${capsule ? ` chapter-table__subtitle-status--${capsule.tone}` : ''}`}>
                      {` · ${capsule?.label ?? plainStatus}`}
                    </span>
                  )}
                </span>
              </div>

              {/* RST-1: the progress bar takes the capsule and Play place while a job is active. */}
              {activeJob ? (
                <div className="chapter-table__status" onClick={(e) => e.stopPropagation()}>
                  <div className="chapter-table__progress-bar" data-testid="chapter-table-progress-bar">
                    <PredictiveProgressBar
                      dataTestId={`chapter-list-progress-bar-${chapter.id}`}
                      progress={progressValue}
                      startedAt={activeJob.started_at}
                      etaSeconds={activeJob.eta_seconds}
                      etaBasis={activeJob.eta_basis ?? (activeJob.eta_seconds != null ? 'remaining_from_update' : undefined)}
                      // A queue frame dates only its estimate (#807).
                      updatedAt={Math.max(activeJob.updated_at ?? 0, activeJob.eta_updated_at ?? 0) || undefined}
                      persistenceKey={activeJob.id}
                      status={displayStatus}
                      state={
                        displayStatus === 'preparing'
                          ? 'preparing'
                          : displayStatus === 'finalizing'
                            ? 'finalizing'
                            : displayStatus === 'running'
                              ? (liveRenderBlockIsActive ? 'running' : 'processing')
                              : (displayStatus === 'error' ? 'failed' : displayStatus as any)
                      }
                      label={BAR_LABELS[displayStatus ?? ''] ?? displayStatus}
                      // The bar's own right-hand text already says Queued; a second word is noise.
                      showLabel={!isPendingJobStatus(activeJob.status)}
                      predictive={true}
                      renderComplete={isRenderComplete(activeJob)}
                      allowBackwardProgress={!isGroupedChapterJob}
                      checkpointMode={
                        isGroupedChapterJob
                          ? 'queue'
                          : isMainQueueSegmentItem(activeJob)
                            ? 'segment'
                            : 'default'
                      }
                      transitionTickCount={
                        isGroupedChapterJob ? 12 : isMainQueueSegmentItem(activeJob) ? 3 : 8
                      }
                      backwardTransitionTickCount={2}
                      tickMs={250}
                    />
                  </div>
                </div>
              ) : (
                <>
                  {capsule ? (
                    <span className={`chapter-table__capsule chapter-table__capsule--${capsule.tone}`}>{capsule.label}</span>
                  ) : (
                    <span className="chapter-table__capsule">{plainStatus}</span>
                  )}
                  {/* Shown in dev mode only until the Contents design is reviewed. */}
                  {devMode && hasChapterAudio && <AcxStatusCapsule chapter={chapter} />}
                    {/* RST-2: play/pause affordance — only when audio exists and no job running. */}
                    {hasChapterAudio && audioUrl ? (
                      <button
                        type="button"
                        className="chapter-table__play-btn"
                        data-testid={`chapter-table-play-btn-${chapter.id}`}
                        aria-label={`${isChapterPlaying ? 'Pause' : 'Play'} chapter audio${chapter.title ? `: ${chapter.title}` : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isCurrentChapterAudio) {
                            if (isChapterPlaying) { pause(); } else { play(); }
                          } else {
                            loadAndPlay({
                              scope: 'chapter',
                              title: chapter.title || 'Chapter Audio',
                              subtitle: `Chapter ${index + 1}`,
                              audioUrl,
                            });
                          }
                        }}
                      >
                        {isChapterPlaying
                          ? <Pause size={16} fill="currentColor" aria-hidden="true" />
                          : <Play size={16} fill="currentColor" aria-hidden="true" />}
                      </button>
                    ) : null}
                </>
              )}

              <div
                className="chapter-table__menu"
                ref={(el) => { menuRefs.current[chapter.id] = el; }}
                onClick={(e) => e.stopPropagation()}
              >
                    <ActionMenu
                      entityLabel={chapter.title}
                      trigger={<span className="chapter-table__menu-icon"><MoreHorizontal size={18} aria-hidden="true" /></span>}
                      // While a job is active only Rename is safe to offer.
                      items={[
                        { label: 'Rename', icon: Pencil, onClick: () => setRenamingId(chapter.id) },
                        ...(activeJob ? [] : [
                        // Text changed since the render: only the changed lines need audio.
                        ...(lifecycle === 'Stale' && (chapter.done_segments_count ?? 0) > 0 ? [{
                          label: 'Render changes',
                          icon: Play,
                          disabled: !anyEnginesEnabled,
                          onClick: () => onQueueChapter(chapter),
                        }] : []),
                        {
                          label: 'Render chapter',
                          icon: RefreshCw,
                          disabled: !anyEnginesEnabled,
                          onClick: () => handleQueueWithGuard(chapter),
                        },
                        {
                          label: 'Export Video Sample',
                          icon: Video,
                          disabled: chapter.audio_status !== 'done',
                          onClick: () => onExportSample(chapter),
                        },
                        // RST-3: download audio menu item when chapter has audio.
                        ...(hasChapterAudio && audioPath
                          ? [{
                            label: 'Download Audio',
                            icon: Download,
                            onClick: () => {
                              const ext = audioPath.substring(audioPath.lastIndexOf('.'));
                              const link = document.createElement('a');
                              link.href = `/api/projects/${chapter.project_id}/chapters/${chapter.id}/assets/audio?filename=${audioPath}`;
                              link.download = `${chapter.title}${ext}`;
                              link.click();
                            },
                          }]
                          : []),
                        { isDivider: true },
                        {
                          label: 'Reset Audio',
                          icon: RefreshCw,
                          // RST-4: confirm before resetting audio.
                          onClick: () => setConfirmState({ kind: 'reset', chapterId: chapter.id }),
                        },
                        {
                          label: 'Delete Chapter',
                          icon: Trash2,
                          isDestructive: true,
                          // RST-4: confirm before deleting.
                          onClick: () => setConfirmState({ kind: 'delete', chapterId: chapter.id }),
                        },
                        ]),
                      ]}
                    />
              </div>
              <ChevronRight size={18} aria-hidden="true" className="chapter-table__chevron" />
            </Reorder.Item>
          );
        })}
      </Reorder.Group>

      {/* RST-4: destructive-action confirm modals */}
      <ConfirmModal
        isOpen={confirmOpen && confirmState.kind === 'rebuild'}
        title={REBUILD_CONFIRM.title}
        message={REBUILD_CONFIRM.message}
        confirmText={REBUILD_CONFIRM.confirmText}
        onConfirm={() => {
          if (confirmState.kind === 'rebuild') onQueueChapter(confirmState.chapter, { rebuild: true });
          setConfirmState({ kind: 'none' });
        }}
        onCancel={() => setConfirmState({ kind: 'none' })}
        isDestructive={true}
      />

      <ConfirmModal
        isOpen={confirmOpen && confirmState.kind === 'large'}
        title="Large Chapter"
        message={`This chapter has more than ${LARGE_CHAPTER_CHAR_THRESHOLD.toLocaleString()} characters and may take a long time to render. Continue?`}
        confirmText="Queue Anyway"
        onConfirm={() => {
          if (confirmState.kind === 'large') onQueueChapter(confirmState.chapter);
          setConfirmState({ kind: 'none' });
        }}
        onCancel={() => setConfirmState({ kind: 'none' })}
        isDestructive={false}
      />

      <ConfirmModal
        isOpen={confirmOpen && confirmState.kind === 'reset'}
        title="Reset Chapter Audio?"
        message="This will delete the rendered audio for this chapter. This action cannot be undone."
        confirmText="Reset Audio"
        onConfirm={() => {
          if (confirmState.kind === 'reset') onResetAudio(confirmState.chapterId);
          setConfirmState({ kind: 'none' });
        }}
        onCancel={() => setConfirmState({ kind: 'none' })}
        isDestructive={true}
      />

      <ConfirmModal
        isOpen={confirmOpen && confirmState.kind === 'delete'}
        title="Delete Chapter?"
        message="This will delete the chapter and all its rendered audio. You can undo for a few seconds."
        confirmText="Delete"
        onConfirm={() => {
          if (confirmState.kind === 'delete') onDeleteChapter(confirmState.chapterId);
          setConfirmState({ kind: 'none' });
        }}
        onCancel={() => setConfirmState({ kind: 'none' })}
        isDestructive={true}
      />
    </section>
  );
}
