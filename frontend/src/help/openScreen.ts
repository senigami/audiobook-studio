import { getRecentBooks } from '@/app/layout/recentBooks';
import { getLastChapter } from '@/pages/Book/lib/stages';

/** A page's `screen` value as a path: book screens open the most recent book. */
export const screenPath = (screen: string): string => {
  if (screen.startsWith('/')) return screen;
  const book = getRecentBooks()[0];
  if (!book) return '/library';
  const base = `/book/${encodeURIComponent(book.id)}`;
  if (screen === 'book') return base;
  if (screen !== 'chapter') return `${base}/${screen.slice('book/'.length)}`;
  const chapter = getLastChapter(book.id);
  return chapter ? `${base}/chapter/${encodeURIComponent(chapter)}` : `${base}/contents`;
};
