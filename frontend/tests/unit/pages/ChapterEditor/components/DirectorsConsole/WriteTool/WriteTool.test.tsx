import React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { WriteTool } from '@/pages/ChapterEditor/components/DirectorsConsole/WriteTool';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import type { Chapter } from '@/types';

vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: vi.fn(),
}));

vi.mock('@/pages/Book/components/ChapterTextPanel', () => ({
  ChapterTextPanel: (props: any) => (
    <section aria-label="Chapter text panel">
      <span data-testid="resolved-chapter-id">{props.chapter?.id ?? 'none'}</span>
      <span data-testid="chapter-loading">{String(props.chapterLoading)}</span>
      <span data-testid="variant">{props.variant}</span>
      <button type="button" onClick={() => props.onSaved?.()}>Save</button>
      <button type="button" onClick={() => props.onDirtyChange?.(true)}>Simulate dirty</button>
      <button type="button" onClick={() => props.onDirtyChange?.(false)}>Simulate clean</button>
    </section>
  ),
}));

const mockSetDirty = vi.fn();

vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/DirtyGuardContext', () => ({
  useDirtyGuard: () => ({ setDirty: mockSetDirty }),
}));

function makeChapter(id: string): Chapter {
  return {
    id,
    project_id: 'book-1',
    title: `Chapter ${id}`,
    text_content: 'text',
    speaker_profile_name: null,
    sort_order: 0,
    audio_status: 'unprocessed',
    audio_file_path: null,
    text_last_modified: null,
    audio_generated_at: null,
    char_count: 20,
    word_count: 4,
    sent_count: 1,
    predicted_audio_length: 3,
    audio_length_seconds: 0,
    total_segments_count: 1,
    done_segments_count: 0,
  } as Chapter;
}

function renderInRouter(initialEntry: string) {
  const WriteToolBody = WriteTool.component;
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<WriteToolBody />} /></Routes>
    </MemoryRouter>,
  );
}

describe('WriteTool', () => {
  const reload = vi.fn();

  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(useBookDataContext).mockReturnValue({
      chapters: [makeChapter('ch-1'), makeChapter('ch-2')],
      reload,
    } as any);
  });

  it('says the chapter is loading while the book is not in yet', () => {
    vi.mocked(useBookDataContext).mockReturnValue({ chapters: [], loading: true, reload } as any);
    renderInRouter('/book/book-1/chapter/ch-1');
    expect(screen.getByTestId('chapter-loading')).toHaveTextContent('true');
  });

  // #583: the chapter route is the one source for the chapter.
  it('resolves the chapter from the route, ignoring a ?chapter= that names another one', () => {
    renderInRouter('/book/book-1/chapter/ch-2?chapter=ch-1');

    expect(screen.getByTestId('resolved-chapter-id')).toHaveTextContent('ch-2');
  });

  it('never falls back to the first chapter when the route chapter is unknown', () => {
    renderInRouter('/book/book-1/chapter/ch-9');

    expect(screen.getByTestId('resolved-chapter-id')).toHaveTextContent('none');
  });

  it('passes the context reload callback through as onSaved', async () => {
    renderInRouter('/book/book-1/chapter/ch-1');

    screen.getByRole('button', { name: 'Save' }).click();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('forwards ChapterTextPanel\'s dirty signal to the console via useDirtyGuard', () => {
    renderInRouter('/book/book-1/chapter/ch-1');

    screen.getByRole('button', { name: 'Simulate dirty' }).click();
    expect(mockSetDirty).toHaveBeenLastCalledWith(true, 'Uncommitted chapter text edit');

    screen.getByRole('button', { name: 'Simulate clean' }).click();
    expect(mockSetDirty).toHaveBeenLastCalledWith(false, undefined);
  });

  it('opens the text editable, with no click-through', () => {
    renderInRouter('/book/book-1/chapter/ch-1');
    expect(screen.getByTestId('variant')).toHaveTextContent('immediate');
  });

  it('offers a Focus toggle that flips to Exit Focus', () => {
    renderInRouter('/book/book-1/chapter/ch-1');
    const toggle = screen.getByTestId('focus-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    toggle.click();
    return Promise.resolve().then(() => {
      expect(screen.getByTestId('focus-toggle')).toHaveAttribute('aria-pressed', 'true');
    });
  });
});
