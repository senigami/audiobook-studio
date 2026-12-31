import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, matchPath } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AnalysisStrip } from '@/pages/Book/studio/AnalysisStrip';
import { WorkspaceProvider, type WorkspaceBridge } from '@/pages/ChapterEditor/components/DirectorsConsole/WorkspaceContext';
import { getLastChapterTab } from '@/pages/Book/lib/chapterTab';

const analysis = {
  char_count: 956,
  word_count: 174,
  sent_count: 9,
  predicted_seconds: 57,
  raw_long_sentences: 5,
  auto_fixed: 3,
  uncleanable: 2,
  uncleanable_sentences: [
    { text: 'The moon was sailing through the black clouds, and the wolves kept howling without pause.', length: 132 },
    { text: 'Another sentence that still needs manual shortening.', length: 101 },
  ],
};

describe('AnalysisStrip', () => {
  it('shows stats, expands long-sentence details, and links to the chapter in Write', async () => {
    const { container } = render(
      <MemoryRouter>
        <AnalysisStrip
          bookId="book-1"
          chapterId="chapter-1"
          chapter={{
            char_count: 0,
            word_count: 0,
            sent_count: 0,
            predicted_audio_length: null,
          }}
          analysis={analysis}
          analyzing={true}
          segmentsCount={9}
        />
      </MemoryRouter>,
    );

    // Reference-only stats are a single quiet caption line, not individual card values.
    expect(screen.getByText(/956 chars/)).toBeInTheDocument();
    expect(screen.getByText(/174 words/)).toBeInTheDocument();
    expect(screen.getByText(/9 sentences/)).toBeInTheDocument();
    expect(screen.getByText(/9 segments/)).toBeInTheDocument();
    expect(screen.getByText(/~57s/)).toBeInTheDocument();
    expect(screen.getByText('3/5 auto-fixed')).toBeInTheDocument();
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /action required/i }));
    expect(await screen.findByText(/these sentences are still too long after auto-split/i)).toBeInTheDocument();
    expect(screen.getByText('The moon was sailing through the black clouds, and the wolves kept howling without pause.')).toBeInTheDocument();

    // #618: the link targets a route App.tsx declares (there is no Manuscript stage).
    const editLink = screen.getByRole('link', { name: 'Edit in Write' });
    const href = editLink.getAttribute('href') ?? '';
    expect(href).toBe('/book/book-1/chapter/chapter-1');
    expect(matchPath('/book/:bookId/chapter/:chapterId', href)?.params).toEqual({ bookId: 'book-1', chapterId: 'chapter-1' });

    // Outside a workspace the chapter opens on Write.
    window.localStorage.setItem('studio.chapter.chapter-1.lastTab', 'cast');
    fireEvent.click(editLink);
    expect(getLastChapterTab('chapter-1')).toBe('write');
  });

  it('switches the workspace to Write in place when the strip sits in Cast (#618)', async () => {
    const switchMode = vi.fn();
    render(
      <MemoryRouter>
        <WorkspaceProvider value={{ switchMode } as unknown as WorkspaceBridge}>
          <AnalysisStrip
            hideCaption
            bookId="book-1"
            chapterId="chapter-1"
            chapter={null}
            analysis={analysis}
            segmentsCount={9}
          />
        </WorkspaceProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /action required/i }));
    fireEvent.click(await screen.findByRole('link', { name: 'Edit in Write' }));
    expect(switchMode).toHaveBeenCalledWith('write');
  });
});
