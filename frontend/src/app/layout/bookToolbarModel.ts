import type { Chapter, Job } from '@/types';
import type { BookStage } from '@/pages/Book/lib/stages';

/** The id of the book's stage content region, which the stage tabs control. */
export const BOOK_STAGE_PANEL_ID = 'book-stage-panel';

export const bookStageTabId = (stage: BookStage): string => `book-stage-tab-${stage}`;

/**
 * "N of M chapters rendered" for the toolbar subtitle: the glance the old
 * sidebar book block gave, moved next to the title. Counts a chapter as
 * rendered on the same rule as the chapter workspace header.
 */
export function summarizeChapterProgress(
  chapters: Chapter[] | undefined,
  jobs: Record<string, Job> | undefined,
): string | null {
  if (!chapters) return null;
  if (chapters.length === 0) return 'No chapters yet';
  let done = 0;
  let rendering = 0;
  for (const chapter of chapters) {
    const total = chapter.total_segments_count;
    const doneSegments = chapter.done_segments_count;
    const fullyRendered =
      chapter.audio_status === 'done' ||
      (typeof total === 'number' && typeof doneSegments === 'number' && total > 0 && doneSegments >= total);
    if (fullyRendered) {
      done += 1;
      continue;
    }
    // Only a job that has started counts as rendering; a paused queue leaves
    // everything waiting, and "1 rendering" would be untrue.
    const started = jobs
      ? Object.values(jobs).some(
          (job) =>
            job.project_id === chapter.project_id &&
            (job.chapter_id === chapter.id || job.chapter_file?.includes(chapter.id)) &&
            (job.status === 'preparing' || job.status === 'running' || job.status === 'finalizing'),
        )
      : false;
    if (started) rendering += 1;
  }
  const base = `${done} of ${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} rendered`;
  return rendering > 0 ? `${base}, ${rendering} rendering` : base;
}
