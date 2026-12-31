import { registerRemovalSender, setPendingQueueRemovals } from '@/store/queueRemovals';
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
    fetchChapters: vi.fn(),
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
    localStorage.setItem('studio.book.proj1.lastChapter', 'chap1');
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
    expect(localStorage.getItem('studio.book.proj1.lastChapter')).toBeNull();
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

  it('shows a new chapter order at once, then reloads after the save, even a failed one', async () => {
    const onReorder = vi.fn();
    (api.reorderChapters as any).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, undefined, onReorder));
    const ordered = [{ id: 'c2' }, { id: 'c1' }] as any;

    act(() => { void result.current.handleReorderChapters(ordered); });
    expect(onReorder).toHaveBeenCalledWith(ordered);
    expect(onDataRefresh).not.toHaveBeenCalled();

    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(onDataRefresh).toHaveBeenCalledTimes(1);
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

  it('rebuild queueChapter sends one forced request and never resets on its own', async () => {
    (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
    (api.resetChapter as any).mockResolvedValue({ status: 'ok' });
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));

    let success;
    await act(async () => {
      success = await result.current.handleQueueChapter('chap1', 'voice1', true);
    });

    expect(success).toBe(true);
    // A separate reset would delete audio even when the request is refused.
    expect(api.resetChapter).not.toHaveBeenCalled();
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

    expect(success).toEqual({ ok: true });
    expect(api.assembleProject).toHaveBeenCalledWith(projectId, ['c1', 'c2'], []);
  });

  it('hands back the changed chapters the server refused, without an error message', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    const staleChapters = [{ id: 'c2', title: 'Salt and Iron' }];
    (api.assembleProject as any).mockRejectedValue(Object.assign(new Error('changed'), { status: 409, staleChapters }));
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));
    let outcome;
    await act(async () => { outcome = await result.current.handleAssembleProject(['c1', 'c2'], ['c1']); });
    expect(outcome).toEqual({ ok: false, staleChapters });
    expect(api.assembleProject).toHaveBeenCalledWith(projectId, ['c1', 'c2'], ['c1']);
    expect(toastSpy).not.toHaveBeenCalled();
    expect(onDataRefresh).toHaveBeenCalledTimes(1);
    expect(result.current.submitting).toBe(false);
  });

  it('shows why the assembly was refused', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    (api.assembleProject as any).mockRejectedValue(new Error('The audio file for “Salt and Iron” is missing. Render that chapter again.'));
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate));
    let outcome;
    await act(async () => { outcome = await result.current.handleAssembleProject(['c1']); });
    expect(outcome).toEqual({ ok: false });
    expect(toastSpy).toHaveBeenCalledWith(
      'Couldn’t assemble the book. The audio file for “Salt and Iron” is missing. Render that chapter again.',
      undefined, { tone: 'error' },
    );
  });
  it('Queue Remaining takes in a chapter whose removal is still waiting to be sent (#786)', async () => {
    (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
    let sent = false;
    const unregister = registerRemovalSender(async () => { sent = true; });
    setPendingQueueRemovals(new Set(['job-2']));
    (api.fetchChapters as any).mockImplementation(async () => [{ id: 'c2', audio_status: sent ? 'unprocessed' : 'processing' }]);
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, vi.fn()));

    await act(async () => {
      await result.current.handleQueueAllUnprocessed(
        [{ id: 'c2', audio_status: 'processing' }] as any,
        { 'job-2': { id: 'job-2', status: 'queued', chapter_id: 'c2' } },
      );
    });
    unregister();
    setPendingQueueRemovals(new Set());

    expect(api.addProcessingQueue).toHaveBeenCalledWith(projectId, 'c2', 0, undefined);
  });

  it('Queue Remaining says so when nothing is left to queue (#786)', async () => {
    const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
    const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, vi.fn()));

    await act(async () => { await result.current.handleQueueAllUnprocessed([{ id: 'c1', audio_status: 'done' }] as any, {}); });

    expect(toastSpy).toHaveBeenCalledWith('Every chapter is already rendered or in the queue.');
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

  // #626: a job from a live update can arrive without chapter_file.
  describe('Queue Remaining with a job that has no chapter_file (#626)', () => {
    const queuedIds = () => (api.addProcessingQueue as any).mock.calls.map((call: unknown[]) => call[1]);

    it('queues the remaining chapters instead of throwing on a running job without chapter_file', async () => {
      (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
      const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, vi.fn()));
      const chapters = [
        { id: 'c1', audio_status: 'unprocessed' },
        { id: 'c2', audio_status: 'unprocessed' },
        { id: 'c3', audio_status: 'unprocessed' },
      ] as any;
      const jobs = {
        // Matched by chapter_id: its chapter is already covered.
        live: { id: 'live', status: 'running', chapter_id: 'c2' },
        // Neither field: nothing to match, so it covers no chapter.
        bare: { id: 'bare', status: 'running' },
      };

      let res: any;
      await act(async () => {
        res = await result.current.handleQueueAllUnprocessed(chapters, jobs);
      });

      expect(res.success).toBe(true);
      expect(queuedIds()).toEqual(['c1', 'c3']);
    });

    it('picks the same chapters as before for jobs in mixed states that have chapter_file', async () => {
      (api.addProcessingQueue as any).mockResolvedValue({ status: 'success' });
      const { result } = renderHook(() => useProjectActions(projectId, onDataRefresh, navigate, vi.fn()));
      const chapters = [
        { id: 'c1', audio_status: 'unprocessed' },
        { id: 'c2', audio_status: 'unprocessed' },
        { id: 'c3', audio_status: 'error' },
        { id: 'c4', audio_status: 'unprocessed' },
        { id: 'c5', audio_status: 'done' },
        { id: 'c6', audio_status: 'unprocessed' },
        { id: 'c7', audio_status: 'unprocessed' },
        { id: 'my_chapter', audio_status: 'unprocessed' },
      ] as any;
      const jobs = {
        a: { id: 'a', status: 'queued', chapter_file: 'c1.txt' },
        b: { id: 'b', status: 'waiting_for_resources', chapter_file: 'c2_3.txt' },
        c: { id: 'c', status: 'running', chapter_file: 'c3.txt' },
        d: { id: 'd', status: 'done', chapter_file: 'c4.txt' },
        e: { id: 'e', status: 'failed', chapter_file: 'c6.txt' },
        f: { id: 'f', status: 'running', kind: 'assembly', chapter_file: 'c7.txt' },
        g: { id: 'g', status: 'queued', chapter_file: 'my_chapter_2.txt' },
        // The #626 shape sits among them and changes nothing for the others.
        h: { id: 'h', status: 'running' },
      };

      await act(async () => {
        await result.current.handleQueueAllUnprocessed(chapters, jobs);
      });

      // Covered before and after: c1 (queued), c2 (waiting, _3 suffix dropped),
      // c3 (running), my_chapter (queued, _2 dropped). Not covered: c4 (done
      // job), c6 (failed job), c7 (assembly). c5 is already rendered.
      expect(queuedIds()).toEqual(['c4', 'c6', 'c7']);
    });
  });
});
