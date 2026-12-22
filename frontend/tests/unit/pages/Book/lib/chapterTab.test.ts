import { beforeEach, describe, expect, it } from 'vitest';
import { getLastChapterTab, setLastChapterTab } from '@/pages/Book/lib/chapterTab';

describe('chapterTab', () => {
  beforeEach(() => window.localStorage.clear());

  it('defaults to Write when nothing is remembered', () => {
    expect(getLastChapterTab('ch-1')).toBe('write');
  });

  it('remembers the last tab per chapter', () => {
    setLastChapterTab('ch-1', 'booth');
    setLastChapterTab('ch-2', 'cast');
    expect(getLastChapterTab('ch-1')).toBe('booth');
    expect(getLastChapterTab('ch-2')).toBe('cast');
    expect(getLastChapterTab('ch-3')).toBe('write');
  });

  it('falls back to Write when the stored tab is not a known tab', () => {
    setLastChapterTab('ch-1', 'retired-mode');
    expect(getLastChapterTab('ch-1', ['cast', 'write'])).toBe('write');
    setLastChapterTab('ch-1', 'cast');
    expect(getLastChapterTab('ch-1', ['cast', 'write'])).toBe('cast');
  });
});
