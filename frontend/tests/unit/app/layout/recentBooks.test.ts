import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RECENT_BOOKS_LIMIT,
  RECENT_BOOKS_STORAGE_KEY,
  getRecentBooks,
  recordRecentBook,
  removeRecentBook,
  resetRecentBooksCacheForTests,
} from '@/app/layout/recentBooks';

const book = (id: string) => ({ id, title: `Book ${id}`, coverUrl: null });

describe('recentBooks', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRecentBooksCacheForTests();
  });

  afterEach(() => {
    localStorage.clear();
    resetRecentBooksCacheForTests();
  });

  it('keeps the newest first, without duplicates, capped at the limit', () => {
    for (let i = 0; i < RECENT_BOOKS_LIMIT + 2; i += 1) recordRecentBook(book(String(i)));
    recordRecentBook(book('3'));

    const ids = getRecentBooks().map((entry) => entry.id);
    expect(ids[0]).toBe('3');
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(RECENT_BOOKS_LIMIT);
  });

  it('persists across reloads and drops a removed book', () => {
    recordRecentBook(book('a'));
    recordRecentBook(book('b'));
    resetRecentBooksCacheForTests();

    expect(getRecentBooks().map((entry) => entry.id)).toEqual(['b', 'a']);

    removeRecentBook('b');
    resetRecentBooksCacheForTests();
    expect(getRecentBooks().map((entry) => entry.id)).toEqual(['a']);
  });

  it('updates a renamed book in place', () => {
    recordRecentBook(book('a'));
    recordRecentBook({ id: 'a', title: 'New title', coverUrl: '/c.png' });

    expect(getRecentBooks()).toEqual([{ id: 'a', title: 'New title', coverUrl: '/c.png' }]);
  });

  it('ignores corrupt storage', () => {
    localStorage.setItem(RECENT_BOOKS_STORAGE_KEY, '{not json');
    expect(getRecentBooks()).toEqual([]);

    resetRecentBooksCacheForTests();
    localStorage.setItem(RECENT_BOOKS_STORAGE_KEY, JSON.stringify([{ id: 1 }, book('ok')]));
    expect(getRecentBooks()).toEqual([book('ok')]);
  });
});
