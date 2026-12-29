import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ContentsStage } from '@/pages/Book/stages/ContentsStage';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { api } from '@/api';
import * as toast from '@/utils/toast';
import type { Chapter } from '@/types';
import { addBookmark, _resetCache } from '@/store/bookmarks';

vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: vi.fn(),
}));

vi.mock('@/api', () => ({
  api: {
    updateChapter: vi.fn(),
    exportChapterVideo: vi.fn(),
  },
}));

vi.mock('@/pages/Book/components/ChapterTable', () => ({
  ChapterTable: (props: any) => (
    <section aria-label="Chapter table">
      <button type="button" onClick={() => props.onExportSample(props.chapters[0])}>
        Export sample
      </button>
      <button type="button" onClick={() => props.onQueueChapter(props.chapters[0], { rebuild: true })}>
        Confirm rebuild
      </button>
    </section>
  ),
}));

vi.mock('@/pages/Book/components/AddChapterModal', () => ({
  AddChapterModal: (props: any) =>
    props.isOpen ? (
      <>
        <p>Suggested title: {props.defaultTitle}</p>
        <button type="button" onClick={() => props.onSubmit('Title', 'Text', null)}>
          Submit chapter
        </button>
        <button type="button" onClick={() => props.onStartBlank('Prologue')}>
          Start blank
        </button>
        <button type="button" onClick={() => void props.onImportFiles([new File(['t'], 'One.txt'), new File(['t'], 'Two.txt')])}>
          Import staged files
        </button>
      </>
    ) : null,
}));

function makeChapter(id: string, audioStatus: Chapter['audio_status']): Chapter {
  return {
    id,
    project_id: 'book-1',
    title: `Chapter ${id}`,
    text_content: 'text',
    speaker_profile_name: null,
    sort_order: 0,
    audio_status: audioStatus,
    audio_file_path: audioStatus === 'done' ? `${id}.wav` : null,
    text_last_modified: null,
    audio_generated_at: null,
    char_count: 20,
    word_count: 4,
    sent_count: 1,
    predicted_audio_length: 3,
    audio_length_seconds: audioStatus === 'done' ? 3 : 0,
    total_segments_count: 1,
    done_segments_count: audioStatus === 'done' ? 1 : 0,
  };
}

function renderInRouter(ui: React.ReactElement, { bookId = 'book-1' } = {}) {
  return render(
    <MemoryRouter initialEntries={[`/book/${bookId}/contents`]}>
      <Routes>
        <Route path="/book/:bookId/contents" element={ui} />
        <Route path="/book/:bookId/publish" element={<div>Publish tab</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ContentsStage publish-readiness control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    _resetCache();
    vi.mocked(useBookDataContext).mockReturnValue({
      actions: {
        submitting: false,
        handleCreateChapter: vi.fn(),
        handleReorderChapters: vi.fn(),
        handleQueueChapter: vi.fn(),
        handleResetChapterAudio: vi.fn(),
        handleDeleteChapter: vi.fn(),
        handleQueueAllUnprocessed: vi.fn(),
      },
      chapters: [],
      jobs: {},
      projectVoiceStatus: { enabled: true },
      effectiveProjectVoice: 'Studio Voice',
      reload: vi.fn(),
    } as any);
  });

  it('Publish CTA navigates to the book publish route', () => {
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      chapters: [makeChapter('ch-1', 'done')],
    } as any);

    renderInRouter(<ContentsStage />, { bookId: 'book-42' });

    const cta = screen.getByRole('button', { name: /Book ready.*Publish/i });
    // A quiet header line: New chapter stays the only filled button.
    expect(cta).not.toHaveClass('btn-primary');
    expect(screen.getAllByRole('button').filter((el) => el.classList.contains('btn-primary')))
      .toEqual([screen.getByRole('button', { name: '+ New chapter' })]);
    // Verify the link destination by clicking and checking the destination page renders
    act(() => { cta.click(); });
    expect(screen.getByText('Publish tab')).toBeInTheDocument();
  });

  it('shows partial progress text when some chapters are not rendered', () => {
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      chapters: [
        makeChapter('ch-1', 'done'),
        makeChapter('ch-2', 'done'),
        makeChapter('ch-3', 'unprocessed'),
        makeChapter('ch-4', 'unprocessed'),
      ],
    } as any);

    renderInRouter(<ContentsStage />);

    expect(screen.getByText('2 of 4 chapters rendered')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Book ready.*Publish/i })).not.toBeInTheDocument();
  });

  it('imports multiple files in order with filename-derived titles', async () => {
    const handleCreateChapter = vi.fn().mockResolvedValue(true);
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      actions: {
        ...vi.mocked(useBookDataContext)().actions,
        handleCreateChapter,
      },
      chapters: [makeChapter('ch-1', 'unprocessed')],
    } as any);

    const { container } = renderInRouter(<ContentsStage />);

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File(['chapter text'], 'First.txt', { type: 'text/plain' });
    const second = new File(['chapter text'], 'Second.txt', { type: 'text/plain' });

    fireEvent.change(input, { target: { files: [first, second] } });

    await waitFor(() => {
      expect(handleCreateChapter).toHaveBeenNthCalledWith(1, 'First', '', first, 1);
      expect(handleCreateChapter).toHaveBeenNthCalledWith(2, 'Second', '', second, 2);
    });
  });

  it.each([
    { label: 'closes the Add Chapter sheet when every dropped file imports', results: [true, true], open: false },
    { label: 'keeps the Add Chapter sheet open when a dropped file fails to import', results: [true, false], open: true },
  ])('$label', async ({ results, open }) => {
    const handleCreateChapter = vi.fn();
    results.forEach((r) => handleCreateChapter.mockResolvedValueOnce(r));
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      actions: { ...vi.mocked(useBookDataContext)().actions, handleCreateChapter },
      chapters: [makeChapter('ch-1', 'unprocessed')],
    } as any);
    renderInRouter(<ContentsStage />);
    fireEvent.click(screen.getByRole('button', { name: '+ New chapter' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Import staged files' }));
    await waitFor(() => expect(handleCreateChapter).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      if (open) expect(screen.getByRole('button', { name: 'Import staged files' })).toBeInTheDocument();
      else expect(screen.queryByRole('button', { name: 'Import staged files' })).not.toBeInTheDocument();
    });
  });

  it('highlights the import dropzone while files are dragged over it', async () => {
    renderInRouter(<ContentsStage />);

    const dropzone = screen.getByRole('button', { name: 'Import manuscript, browse or drop files' });
    const dataTransfer = { types: ['Files'], files: [new File(['chapter text'], 'chapter.txt', { type: 'text/plain' })] };

    fireEvent.dragEnter(dropzone, { dataTransfer });
    fireEvent.dragOver(dropzone, { dataTransfer });

    // Semantic signal: the accessible name (and visible label) flip to the
    // "release" wording while dragging, rather than asserting the incidental
    // inline CSS used to paint the highlight.
    expect(dropzone).toHaveAttribute('aria-label', 'Import manuscript, release to import files');
    expect(await screen.findByText('Release to import')).toBeInTheDocument();

    fireEvent.dragLeave(dropzone, { dataTransfer });

    expect(dropzone).toHaveAttribute('aria-label', 'Import manuscript, browse or drop files');
    expect(await screen.findByText('Import manuscript')).toBeInTheDocument();
  });

  it('Start blank creates an empty chapter and opens it in Write', async () => {
    const handleCreateChapter = vi.fn(async (_t, _x, _f, _o, onCreated) => {
      onCreated?.({ id: 'new-ch' });
      return true;
    });
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      actions: { ...vi.mocked(useBookDataContext)().actions, handleCreateChapter },
    } as any);

    render(
      <MemoryRouter initialEntries={['/book/book-1/contents']}>
        <Routes>
          <Route path="/book/:bookId/contents" element={<ContentsStage />} />
          <Route path="/book/:bookId/chapter/:chapterId" element={<div>Workspace opened</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /new chapter/i }));
    // With no chapters yet, the sheet suggests the first number.
    expect(await screen.findByText('Suggested title: Chapter 1')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Start blank' }));

    expect(await screen.findByText('Workspace opened')).toBeInTheDocument();
    expect(handleCreateChapter).toHaveBeenCalledWith('Prologue', '', null, 0, expect.any(Function));
    expect(localStorage.getItem('studio.chapter.new-ch.lastTab')).toBe('write');
  });

  it('shows a toast when importing a file fails', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    const handleCreateChapter = vi.fn().mockResolvedValue(false);
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      actions: {
        ...vi.mocked(useBookDataContext)().actions,
        handleCreateChapter,
      },
      chapters: [makeChapter('ch-1', 'unprocessed')],
    } as any);

    const { container } = renderInRouter(<ContentsStage />);

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['chapter text'], 'Failing.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(handleCreateChapter).toHaveBeenCalled();
      expect(toastSpy).toHaveBeenCalledWith('Couldn\'t import "Failing.txt". Please try again.');
    });
  });

  it('shows a toast with the server error message when exporting a sample fails', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    (api.exportChapterVideo as any).mockRejectedValue(new Error('network error'));
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      chapters: [makeChapter('ch-1', 'done')],
    } as any);

    renderInRouter(<ContentsStage />);

    fireEvent.click(screen.getByRole('button', { name: 'Export sample' }));

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith('network error');
    });
  });

  it('shows a generic toast when exporting a sample fails with a non-Error rejection', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    (api.exportChapterVideo as any).mockRejectedValue('boom');
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      chapters: [makeChapter('ch-1', 'done')],
    } as any);

    renderInRouter(<ContentsStage />);

    fireEvent.click(screen.getByRole('button', { name: 'Export sample' }));

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith("Couldn't export the video. Please try again.");
    });
  });
});

describe('ContentsStage rebuild', () => {
  it('passes a confirmed rebuild on to the queue action', () => {
    const handleQueueChapter = vi.fn();
    vi.mocked(useBookDataContext).mockReturnValue({
      actions: { submitting: false, handleQueueChapter },
      chapters: [makeChapter('ch-1', 'done')],
      jobs: {},
      projectVoiceStatus: { enabled: true },
      effectiveProjectVoice: 'Studio Voice',
      reload: vi.fn(),
    } as any);

    renderInRouter(<ContentsStage />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm rebuild' }));

    expect(handleQueueChapter).toHaveBeenCalledWith('ch-1', undefined, true);
  });
});

describe('ContentsStage book-scoped bookmarks panel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    _resetCache();
    vi.mocked(useBookDataContext).mockReturnValue({
      actions: {
        submitting: false,
        handleCreateChapter: vi.fn(),
        handleReorderChapters: vi.fn(),
        handleQueueChapter: vi.fn(),
        handleResetChapterAudio: vi.fn(),
        handleDeleteChapter: vi.fn(),
        handleQueueAllUnprocessed: vi.fn(),
      },
      chapters: [makeChapter('ch-1', 'done')],
      jobs: {},
      projectVoiceStatus: { enabled: true },
      effectiveProjectVoice: 'Studio Voice',
      reload: vi.fn(),
    } as any);
  });

  it('shows only bookmarks belonging to the current book, not other books', () => {
    addBookmark({ bookId: 'book-1', chapterId: 'ch-1', label: 'The reveal' });
    addBookmark({ bookId: 'book-2', chapterId: 'ch-x', label: 'Other book bookmark' });

    renderInRouter(<ContentsStage />, { bookId: 'book-1' });

    expect(screen.getByText('The reveal')).toBeInTheDocument();
    expect(screen.queryByText('Other book bookmark')).not.toBeInTheDocument();
  });

  it('navigates to the bookmarked chapter when a bookmark row is clicked', async () => {
    addBookmark({ bookId: 'book-1', chapterId: 'ch-1', label: 'The reveal' });

    render(
      <MemoryRouter initialEntries={['/book/book-1/contents']}>
        <Routes>
          <Route path="/book/:bookId/contents" element={<ContentsStage />} />
          <Route path="/book/:bookId/chapter/:chapterId" element={<div>Chapter workspace</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('listitem').querySelector('.bookmark-list__nav-btn')!);

    expect(await screen.findByText('Chapter workspace')).toBeInTheDocument();
  });

  it('removes a bookmark when its remove control is clicked', async () => {
    addBookmark({ bookId: 'book-1', chapterId: 'ch-1', label: 'The reveal' });

    renderInRouter(<ContentsStage />, { bookId: 'book-1' });

    fireEvent.click(screen.getByRole('button', { name: 'Remove bookmark: The reveal' }));

    expect(screen.queryByText('The reveal')).not.toBeInTheDocument();
    expect(await screen.findByText(/no bookmarks yet/i)).toBeInTheDocument();
  });
});
