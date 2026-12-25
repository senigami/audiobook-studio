import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useProjectActions } from '@/hooks/useProjectActions';
import { api } from '@/api';
import * as toast from '@/utils/toast';
import { BACKEND_JOB_SHAPES } from '../../helpers/jobKindShapes';

// Mock API
vi.mock('@/api', () => ({
  api: {
    createChapter: vi.fn(),
    updateProject: vi.fn(),
    deleteChapter: vi.fn(),
    reorderChapters: vi.fn(),
    addProcessingQueue: vi.fn(),
    resetChapter: vi.fn(),
    assembleProject: vi.fn(),
    deleteAudiobook: vi.fn(),
  },
}));

describe('useProjectActions', () => {
  const projectId = 'proj1';
  const onDataRefresh = vi.fn().mockResolvedValue(undefined);
  const navigate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  it('handles createChapter', async () => {
    (api.createChapter as any).mockResolvedValue({ status: 'success' });
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleCreateChapter('Title', 'Content', null, 0);
    });

    expect(success).toBe(true);
    expect(api.createChapter).toHaveBeenCalledWith(projectId, {
      title: 'Title',
      text_content: 'Content',
      sort_order: 0,
      file: undefined
    });
    expect(onDataRefresh).toHaveBeenCalled();
  });

  it('shows a toast when createChapter fails', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    (api.createChapter as any).mockRejectedValue(new Error('network error'));
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleCreateChapter('Title', 'Content', null, 0);
    });

    expect(success).toBe(false);
    expect(toastSpy).toHaveBeenCalledWith("Couldn't create chapter. Please try again.");
    expect(onDataRefresh).not.toHaveBeenCalled();
  });

  it('handles updateProject', async () => {
    (api.updateProject as any).mockResolvedValue({ status: 'success' });
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleUpdateProject({ name: 'New Name', series: 'Series', series_position: 2, author: 'Author' });
    });

    expect(success).toBe(true);
    expect(api.updateProject).toHaveBeenCalledWith(projectId, {
      name: 'New Name',
      series: 'Series',
      series_position: 2,
      author: 'Author',
      cover: undefined
    });
    expect(onDataRefresh).toHaveBeenCalled();
  });

  it('handles deleteChapter — defers the actual delete behind an undo toast', async () => {
    (api.deleteChapter as any).mockResolvedValue({ status: 'success' });
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleDeleteChapter('chap1', 'Chapter One');
    });

    expect(success).toBe(true);
    // The chapter hides at once, before the request.
    expect(result.current.hiddenChapterIds.has('chap1')).toBe(true);
    // The delete is deferred — not called yet.
    expect(api.deleteChapter).not.toHaveBeenCalled();
    expect(onDataRefresh).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith(
      'Deleted Chapter One',
      expect.objectContaining({ label: 'Undo', onClick: expect.any(Function) })
    );

    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.deleteChapter).toHaveBeenCalledWith('chap1');
    expect(onDataRefresh).toHaveBeenCalled();
  });

  it('forgets the deleted chapter\'s remembered mode once the delete lands', async () => {
    (api.deleteChapter as any).mockResolvedValue({ status: 'success' });
    vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    window.localStorage.setItem('studio.chapter.chap9.lastTab', 'cast');
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));
    await act(async () => { await result.current.handleDeleteChapter('chap9', 'Nine'); });
    // Still there while the undo window is open.
    expect(window.localStorage.getItem('studio.chapter.chap9.lastTab')).toBe('cast');
    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(window.localStorage.getItem('studio.chapter.chap9.lastTab')).toBeNull();
  });

  it('cancels the deferred chapter delete when Undo is clicked', async () => {
    (api.deleteChapter as any).mockResolvedValue({ status: 'success' });
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    await act(async () => {
      await result.current.handleDeleteChapter('chap1');
    });

    const [, action] = toastSpy.mock.calls[toastSpy.mock.calls.length - 1];
    act(() => { (action as any).onClick(); });
    expect(result.current.hiddenChapterIds.has('chap1')).toBe(false);

    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
    });

    expect(api.deleteChapter).not.toHaveBeenCalled();
    expect(onDataRefresh).not.toHaveBeenCalled();
  });

  it('handles reorderChapters with debounce', async () => {
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));
    const chapters = [{ id: 'c1' }, { id: 'c2' }] as any;

    await act(async () => {
      result.current.handleReorderChapters(chapters);
    });

    expect(api.reorderChapters).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(api.reorderChapters).toHaveBeenCalledWith(projectId, ['c1', 'c2']);
  });

  it('handles queueChapter', async () => {
    (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleQueueChapter('chap1', 'voice1');
    });

    expect(success).toBe(true);
    expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'chap1', 0, 'voice1', false);
    // A plain queue must NOT reset the chapter (existing segment audio is preserved).
    expect(api.resetChapter).not.toHaveBeenCalled();
    expect(onDataRefresh).toHaveBeenCalled();
  });

  it('rebuild queueChapter resets the chapter and forces re-render', async () => {
    (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
    (api.resetChapter as any).mockResolvedValue({ status: 'ok' });
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleQueueChapter('chap1', 'voice1', true);
    });

    expect(success).toBe(true);
    // Rebuild must clear existing audio first, then queue with force_rerender=true.
    expect(api.resetChapter).toHaveBeenCalledWith('chap1');
    expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'chap1', 0, 'voice1', true);
    expect(onDataRefresh).toHaveBeenCalled();
  });

  it('handles queueAllUnprocessed', async () => {
    (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
    const onOpenQueue = vi.fn();
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, onOpenQueue));
    
    const chapters = [
        { id: 'c1', audio_status: 'unprocessed' },
        { id: 'c2', audio_status: 'done' }
    ] as any;
    const jobs = {};

    let res;
    await act(async () => {
      res = await result.current.handleQueueAllUnprocessed(chapters, jobs);
    });

    expect((res as any).success).toBe(true);
    expect(api.addProcessingQueue).toHaveBeenCalledTimes(1); // Only c1
    expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'c1', 0, undefined);
    expect(onOpenQueue).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalledWith('/queue');
  });

  it('shows the server refusal when a single chapter queue is refused (#510)', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    (api.addProcessingQueue as any).mockRejectedValue(new Error('Engine Voxtral is disabled. Enable Voxtral on the Engines page to use these voices.'));
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleQueueChapter('chap1');
    });

    expect(success).toBe(false);
    expect(toastSpy).toHaveBeenCalledWith(
      'Engine Voxtral is disabled. Enable Voxtral on the Engines page to use these voices.',
      undefined,
      { tone: 'error' },
    );
  });

  it('shows the server refusal when Queue Remaining is refused (#510)', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    (api.addProcessingQueue as any).mockRejectedValue(new Error('No voice available'));
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, vi.fn()));

    await act(async () => {
      await result.current.handleQueueAllUnprocessed([{ id: 'c1', audio_status: 'unprocessed' }] as any, {}, 'Book Voice');
    });

    expect(toastSpy).toHaveBeenCalledWith('No voice available', undefined, { tone: 'error' });
  });

  it('Queue Remaining keeps a chapter voice override instead of the book voice (#510)', async () => {
    (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, vi.fn()));
    const chapters = [
      { id: 'c1', audio_status: 'unprocessed', speaker_profile_name: 'Chapter Voice' },
      { id: 'c2', audio_status: 'unprocessed', speaker_profile_name: null },
    ] as any;

    await act(async () => {
      await result.current.handleQueueAllUnprocessed(chapters, {}, 'Book Voice');
    });

    expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'c1', 0, 'Chapter Voice');
    expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'c2', 0, 'Book Voice');
  });

  it('handles assembleProject', async () => {
    (api.assembleProject as any).mockResolvedValue({ status: 'success' });
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleAssembleProject(['c1', 'c2']);
    });

    expect(success).toBe(true);
    expect(api.assembleProject).toHaveBeenCalledWith(projectId, ['c1', 'c2']);
  });
  // #337: Queue Remaining skips chapters a live job already covers, except
  // the book assembly. Pinned for every engine/kind pair the backend sends.
  describe('Queue Remaining by job kind (#337)', () => {
    const queueWithJob = async (job: Record<string, unknown>) => {
      (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
      const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, vi.fn()));
      const jobs = { 'job-k': { id: 'job-k', status: 'running', chapter_file: 'c1.txt', ...job } };
      await act(async () => {
        await result.current.handleQueueAllUnprocessed([{ id: 'c1', audio_status: 'unprocessed' }] as any, jobs);
      });
    };

    it.each(BACKEND_JOB_SHAPES)('$label covers its chapter the same as before', async ({ engine, kind }) => {
      await queueWithJob({ engine, kind });
      if (kind === 'assembly') {
        expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'c1', 0, undefined);
      } else {
        expect(api.addProcessingQueue).not.toHaveBeenCalled();
      }
    });

    it('decides on kind, not on an engine id', async () => {
      await queueWithJob({ engine: 'xtts', kind: 'assembly' });
      expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'c1', 0, undefined);
    });

    it('counts a job without a kind as covering its chapter', async () => {
      await queueWithJob({ engine: 'audiobook' });
      expect(api.addProcessingQueue).not.toHaveBeenCalled();
    });
  });
});
