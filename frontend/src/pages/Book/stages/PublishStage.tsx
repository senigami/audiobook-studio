import { useEffect, useMemo, useRef, useState } from 'react';
import { AssemblyChapterPicker } from '@/pages/Book/components/AssemblyChapterPicker';
import { AssemblyOutputOptions } from '@/pages/Book/components/AssemblyOutputOptions';
import { BookIdentityStrip } from '@/pages/Book/components/BookIdentityStrip';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { AssemblyPanel } from '@/pages/ProjectDetail/components/AssemblyPanel';
import { AssemblyProgress } from '@/pages/ProjectDetail/components/AssemblyProgress';
import { deriveChapterLifecycle, hasChangedAudio } from '@/pages/Book/lib/chapterLifecycle';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import type { StaleChapter } from '@/api';
import { formatFileSize, formatLength, formatRelativeTime } from '@/utils/format';
import { pickRelevantJob } from '@/utils/jobSelection';

function changedChaptersPrompt(chapters: StaleChapter[]) {
  if (chapters.length === 1) {
    return {
      title: `“${chapters[0].title}” changed after it was rendered.`,
      message: 'The audiobook would use its old audio.',
    };
  }
  const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(chapters.map((chapter) => `“${chapter.title}”`));
  return {
    title: `${chapters.length} chapters changed after they were rendered.`,
    message: `The audiobook would use the old audio for ${names}.`,
  };
}

export function PublishStage() {
  const {
    actions,
    availableAudiobooks,
    chapters,
    jobs,
    project,
  } = useBookDataContext();
  const [isAssemblyMode, setIsAssemblyMode] = useState(false);
  const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(new Set());
  // Changed chapters the person ticked knowing they use the old audio. One that
  // changes after it was ticked is not here, so the server asks about it.
  const [acceptedStaleIds, setAcceptedStaleIds] = useState<Set<string>>(new Set());
  const [refusedChapters, setRefusedChapters] = useState<StaleChapter[]>([]);
  // What the open dialog is about: a retry sends this, not a later selection.
  const submittedIds = useRef<string[]>([]);
  // Leaving the picker makes a late answer to an earlier attempt irrelevant.
  const attempt = useRef(0);
  // When the picker closes, focus goes back to Assemble Project (#610).
  const assembleButtonRef = useRef<HTMLButtonElement>(null);
  const wasAssemblyMode = useRef(false);
  useEffect(() => {
    if (wasAssemblyMode.current && !isAssemblyMode) assembleButtonRef.current?.focus();
    wasAssemblyMode.current = isAssemblyMode;
  }, [isAssemblyMode]);

  const assemblyJobs = useMemo(
    // #337: the book assembly is found by kind; engine names the engine only.
    () => Object.values(jobs).filter((job) => job.kind === 'assembly' && job.project_id === project?.id),
    [jobs, project?.id],
  );
  const activeAssemblyJob = useMemo(
    () => pickRelevantJob(assemblyJobs, false),
    [assemblyJobs],
  );
  // The latest one, whatever its result: an older success must not hide a newer failure.
  const finishedAssemblyJob = useMemo(
    () => assemblyJobs
      .filter((job) => ['done', 'failed', 'error', 'cancelled'].includes(job.status))
      .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))[0],
    [assemblyJobs],
  );

  const renderedChapterIds = useMemo(
    () => chapters
      .filter((chapter) => deriveChapterLifecycle(chapter) === 'Rendered')
      .map((chapter) => chapter.id),
    [chapters],
  );

  const changedChapterIds = useMemo(
    () => chapters.filter(hasChangedAudio).map((chapter) => chapter.id),
    [chapters],
  );

  const startAssemblySelection = () => {
    setSelectedChapterIds(new Set(renderedChapterIds));
    setAcceptedStaleIds(new Set());
    setIsAssemblyMode(true);
  };

  const toggleChapter = (chapterId: string) => {
    const isChanged = changedChapterIds.includes(chapterId);
    const isSelected = selectedChapterIds.has(chapterId);
    if (!isSelected && !isChanged && !renderedChapterIds.includes(chapterId)) return;
    const accepting = isChanged && !isSelected;
    setAcceptedStaleIds((current) => {
      const next = new Set(current);
      if (accepting) next.add(chapterId);
      else next.delete(chapterId);
      return next;
    });
    setSelectedChapterIds((current) => {
      const next = new Set(current);
      if (next.has(chapterId)) {
        next.delete(chapterId);
      } else {
        next.add(chapterId);
      }
      return next;
    });
  };

  const toggleAllRendered = () => {
    setSelectedChapterIds((current) => {
      const next = new Set(current);
      const allSelected = renderedChapterIds.every((id) => next.has(id));
      renderedChapterIds.forEach((id) => (allSelected ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const cancelSelection = () => {
    attempt.current += 1;
    setIsAssemblyMode(false);
  };

  const assemble = async (chapterIds: string[], acceptedIds: Set<string>) => {
    const thisAttempt = ++attempt.current;
    submittedIds.current = chapterIds;
    const result = await actions.handleAssembleProject(chapterIds, chapterIds.filter((id) => acceptedIds.has(id)));
    if (thisAttempt !== attempt.current) return;
    if (result.ok) setIsAssemblyMode(false);
    else if (result.staleChapters) setRefusedChapters(result.staleChapters);
  };

  const acceptOldAudio = () => {
    const accepted = new Set([...acceptedStaleIds, ...refusedChapters.map((chapter) => chapter.id)]);
    setAcceptedStaleIds(accepted);
    setRefusedChapters([]);
    void assemble(submittedIds.current, accepted);
  };

  // A ticked chapter that was deleted is off the list, so it cannot be unticked there.
  const confirmSelection = () => {
    const chapterIds = chapters.map((chapter) => chapter.id).filter((id) => selectedChapterIds.has(id));
    void assemble(chapterIds, acceptedStaleIds);
  };

  if (!project) {
    return (
      <section className="publish-stage" aria-label="Publish">
        <div className="chapter-text-panel__empty">Book information is loading.</div>
      </section>
    );
  }

  return (
    <section className="publish-stage" aria-label="Publish">
      <div className="publish-stage__primary">
        <AssemblyProgress
          project={project}
          activeAssemblyJob={activeAssemblyJob}
          finishedAssemblyJob={finishedAssemblyJob}
        />

        {isAssemblyMode ? (
          <AssemblyChapterPicker
            chapters={chapters}
            selectedChapterIds={selectedChapterIds}
            submitting={actions.submitting}
            onToggleChapter={toggleChapter}
            onSelectAllRendered={toggleAllRendered}
            onCancel={cancelSelection}
            onConfirm={confirmSelection}
          >
            <AssemblyOutputOptions projectId={project.id} />
          </AssemblyChapterPicker>
        ) : (
          <AssemblyPanel
            availableAudiobooks={availableAudiobooks}
            onStartAssembly={startAssemblySelection}
            assembleButtonRef={assembleButtonRef}
            onDeleteAudiobook={actions.handleDeleteAudiobook}
            onUpdateMetadata={actions.handleUpdateAudiobookMetadata}
            formatLength={formatLength}
            formatFileSize={formatFileSize}
            formatRelativeTime={formatRelativeTime}
          />
        )}
      </div>

      <section className="publish-stage__sidebar" aria-label="Book summary">
        <BookIdentityStrip project={project} />
      </section>

      <ConfirmModal
        isOpen={refusedChapters.length > 0}
        {...changedChaptersPrompt(refusedChapters)}
        confirmText="Use Old Audio"
        isDestructive={false}
        onConfirm={acceptOldAudio}
        onCancel={() => setRefusedChapters([])}
      />
    </section>
  );
}
