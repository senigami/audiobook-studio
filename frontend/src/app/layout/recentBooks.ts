/**
 * Recently opened books for the sidebar's "Recent books" group.
 *
 * Kept in localStorage (newest first, at most RECENT_BOOKS_LIMIT). The book
 * page records a visit once its project loads; deleting a book removes it.
 * This is a convenience list, never canonical data: a stale entry only links
 * to a book route, which handles a missing book itself.
 */

export interface RecentBook {
  id: string;
  title: string;
  coverUrl: string | null;
}

export const RECENT_BOOKS_STORAGE_KEY = 'studio.recentBooks.v1';
export const RECENT_BOOKS_LIMIT = 5;

const listeners = new Set<() => void>();
const EMPTY: RecentBook[] = [];
let cache: RecentBook[] | null = null;

function isRecentBook(value: unknown): value is RecentBook {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    entry.id.length > 0 &&
    typeof entry.title === 'string' &&
    (entry.coverUrl === null || typeof entry.coverUrl === 'string')
  );
}

function read(): RecentBook[] {
  if (typeof window === 'undefined') return EMPTY;
  try {
    const raw = window.localStorage.getItem(RECENT_BOOKS_STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    return parsed.filter(isRecentBook).slice(0, RECENT_BOOKS_LIMIT);
  } catch {
    return EMPTY;
  }
}

function write(next: RecentBook[]): void {
  cache = next;
  try {
    window.localStorage.setItem(RECENT_BOOKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the in-memory list still updates this session.
  }
  listeners.forEach((listener) => listener());
}

export function getRecentBooks(): RecentBook[] {
  if (cache === null) cache = read();
  return cache;
}

export function subscribeRecentBooks(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Move a book to the top of the list (adding it if new). No-op when nothing changes. */
export function recordRecentBook(book: RecentBook): void {
  const current = getRecentBooks();
  const head = current[0];
  if (head && head.id === book.id && head.title === book.title && head.coverUrl === book.coverUrl) {
    return;
  }
  const next = [book, ...current.filter((entry) => entry.id !== book.id)].slice(0, RECENT_BOOKS_LIMIT);
  write(next);
}

export function removeRecentBook(id: string): void {
  const current = getRecentBooks();
  if (!current.some((entry) => entry.id === id)) return;
  write(current.filter((entry) => entry.id !== id));
}

/** Test hook: forget the in-memory copy so the next read comes from storage. */
export function resetRecentBooksCacheForTests(): void {
  cache = null;
}
