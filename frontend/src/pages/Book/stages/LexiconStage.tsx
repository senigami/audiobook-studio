/**
 * LexiconStage — Per-book pronunciation lexicon panel.
 *
 * Surfaces at /book/:bookId/pronunciation (the Pronunciation stage; /lexicon redirects).
 * The lexicon UI lives in LexiconPanel (shared with the Chapter Workspace dockable panel).
 */
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { LexiconPanel } from '@/pages/Book/components/LexiconPanel';

export function LexiconStage() {
  const { bookId, project } = useBookDataContext();
  return <LexiconPanel projectId={bookId} series={project?.series} />;
}
