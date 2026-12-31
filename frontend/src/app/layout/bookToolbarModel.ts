import type { Chapter, Job } from '@/types';
import { deriveChapterLifecycle } from '@/pages/Book/lib/chapterLifecycle';
import type { BookStage } from '@/pages/Book/lib/stages';

/** The id of the book's stage content region, which the stage tabs control. */
export const BOOK_STAGE_PANEL_ID = 'book-stage-panel';

export const bookStageTabId = (stage: BookStage): string => `book-stage-tab-${stage}`;

/** The one rule for "N of M chapters rendered": the chapter has its own finished audio, and nothing changed since. */
export const isChapterRendered = (chapter: Chapter): boolean =>
  chapter.audio_status === 'done' && deriveChapterLifecycle(chapter) === 'Rendered';

export const countRenderedChapters = (chapters: Chapter[]): number => chapters.filter(isChapterRendered).length;

/**
 * "N of M chapters rendered" for the toolbar subtitle: the glance the old
 * sidebar book block gave, moved next to the title.
 */
export function summarizeChapterProgress(
  chapters: Chapter[] | undefined,
  jobs: Record<string, Job> | undefined,
): string | null {
  if (!chapters) return null;
  if (chapters.length === 0) return 'No chapters yet';
  const done = countRenderedChapters(chapters);
  let rendering = 0;
  for (const chapter of chapters) {
    if (isChapterRendered(chapter)) continue;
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
