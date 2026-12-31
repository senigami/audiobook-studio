import { afterEach, describe, expect, it } from 'vitest';
import {
  BOOK_STAGES,
  TOOLBAR_STAGES,
  getBookStageStorageKey,
  getLastStage,
  isBookStage,
  resolveLegacyStage,
} from '@/pages/Book/lib/stages';

describe('book stages', () => {
  afterEach(() => localStorage.clear());

  it('names Pronunciation in the toolbar and keeps Backups routable but out of it', () => {
    expect(TOOLBAR_STAGES).toEqual(['book', 'contents', 'cast', 'pronunciation', 'publish']);
    expect(BOOK_STAGES).toContain('backups');
    expect(isBookStage('lexicon')).toBe(false);
  });

  it('maps the old Lexicon stage to Pronunciation', () => {
    expect(resolveLegacyStage('lexicon')).toBe('pronunciation');
    expect(resolveLegacyStage('nope')).toBeUndefined();
  });

  it('returns a stored Lexicon choice as Pronunciation', () => {
    localStorage.setItem(getBookStageStorageKey('b1'), 'lexicon');
    expect(getLastStage('b1')).toBe('pronunciation');

    localStorage.setItem(getBookStageStorageKey('b1'), 'garbage');
    expect(getLastStage('b1')).toBe('book');
  });
});
