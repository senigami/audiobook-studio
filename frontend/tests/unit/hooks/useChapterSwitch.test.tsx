import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import { useChapterLoader } from '@/hooks/chapter/useChapterLoader';
import { useChapterPersistence } from '@/hooks/chapter/useChapterPersistence';
import { useChapterEditor } from '@/hooks/useChapterEditor';
import { emitToast } from '@/utils/toast';

vi.mock('@/api', () => ({
  api: {
    fetchChapter: vi.fn(),
    fetchSegments: vi.fn(),
    fetchCharacters: vi.fn(),
    fetchScriptView: vi.fn(),
    updateChapter: vi.fn(),
    addProcessingQueue: vi.fn(),
    saveScriptAssignments: vi.fn(),
  },
}));

vi.mock('@/utils/toast', () => ({ emitToast: vi.fn() }));

const chapterFixture = (id: string, title: string, text = `${id} body`, revision = `rev-${text}`) => ({
  id,
  project_id: 'proj-1',
  title,
  text_content: text,
  text_revision: revision,
});

// The real state, loader and persistence hooks wired the way useChapterEditor
// wires them; only the API boundary is mocked.
const useEditor = ({ chapterId }: { chapterId: string }) => {
  const state = useChapterEditorState(chapterId);
  const loader = useChapterLoader(state, chapterId, 'proj-1', []);
  const { handleSave } = useChapterPersistence(state, chapterId, loader);
  return { state, loadChapter: loader.loadChapter, loadServerCopy: loader.loadServerCopy, handleSave };
};

describe('chapter editor chapter switching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({}) }));
    (api.fetchSegments as any).mockResolvedValue([]);
    (api.fetchCharacters as any).mockResolvedValue([]);
    (api.fetchScriptView as any).mockResolvedValue(null);
  });

  it('does not carry chapter A\'s renamed title or text into chapter B after a save and switch', async () => {
    (api.fetchChapter as any).mockImplementation(async (id: string) => (
      id === 'A' ? chapterFixture('A', 'Ch 1') : chapterFixture('B', 'Ch 2')
    ));
    (api.updateChapter as any).mockImplementation(async (id: string, body: any) => ({
      chapter: { ...chapterFixture(id, body.title, body.text_content) },
    }));

    const { result, rerender } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));

    act(() => { result.current.state.setTitle('Prologue'); });
    await act(async () => { await result.current.handleSave('Prologue', 'A body'); });
    expect(api.updateChapter).toHaveBeenCalledWith('A', { title: 'Prologue' });
    (api.updateChapter as any).mockClear();

    rerender({ chapterId: 'B' });
    await waitFor(() => expect(result.current.state.chapter?.id).toBe('B'));
    expect(result.current.state.title).toBe('Ch 2');
    expect(result.current.state.text).toBe('B body');

    // What the autosave effect does once the delay passes.
    await act(async () => {
      await result.current.handleSave(result.current.state.title, result.current.state.text);
    });
    expect(api.updateChapter).not.toHaveBeenCalled();
  });

  it('loads the chapter by itself once Studio answers, and stops trying after leaving', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      (api.fetchChapter as any)
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValue(chapterFixture('A', 'Ch 1'));
      const { result, unmount } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(result.current.state.chapter?.id).toBe('A');
      unmount();

      (api.fetchChapter as any).mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
      const left = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
      await act(async () => {});
      left.unmount();
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(api.fetchChapter).toHaveBeenCalledTimes(1);
    } finally {
      consoleErrorSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('drops a chapter A load that resolves after the switch to chapter B', async () => {
    let resolveA: (value: unknown) => void = () => {};
    (api.fetchChapter as any).mockImplementation((id: string) => (
      id === 'A'
        ? new Promise((resolve) => { resolveA = resolve; })
        : Promise.resolve(chapterFixture('B', 'Ch 2'))
    ));

    const { result, rerender } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    rerender({ chapterId: 'B' });
    await waitFor(() => expect(result.current.state.chapter?.id).toBe('B'));

    await act(async () => { resolveA(chapterFixture('A', 'Ch 1')); });

    expect(result.current.state.chapter?.id).toBe('B');
    expect(result.current.state.title).toBe('Ch 2');
    expect(result.current.state.text).toBe('B body');
  });

  it('ignores a chapter A save that resolves after the switch to chapter B', async () => {
    (api.fetchChapter as any).mockImplementation(async (id: string) => (
      id === 'A' ? chapterFixture('A', 'Ch 1') : chapterFixture('B', 'Ch 2')
    ));
    let resolveSave: () => void = () => {};
    (api.updateChapter as any).mockImplementationOnce((id: string, body: any) => new Promise((resolve) => {
      resolveSave = () => resolve({ chapter: chapterFixture(id, body.title, body.text_content) });
    }));

    const { result, rerender } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));

    act(() => { result.current.state.setTitle('Prologue'); });
    let savePromise: Promise<boolean> = Promise.resolve(true);
    act(() => { savePromise = result.current.handleSave('Prologue', 'A edited body'); });

    rerender({ chapterId: 'B' });
    await waitFor(() => expect(result.current.state.chapter?.id).toBe('B'));

    const segmentFetchesBeforeSave = (api.fetchSegments as any).mock.calls.length;
    await act(async () => { resolveSave(); await savePromise; });
    expect(result.current.state.chapter?.id).toBe('B');
    expect(api.fetchSegments).toHaveBeenCalledTimes(segmentFetchesBeforeSave);

    (api.updateChapter as any).mockClear();
    (api.updateChapter as any).mockResolvedValue({ chapter: null });
    act(() => { result.current.state.setTitle('Renamed B'); });
    // What the edit-tab autosave does after the title edit.
    await act(async () => {
      await result.current.handleSave(result.current.state.title, result.current.state.chapter?.text_content);
    });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
    expect(api.updateChapter).toHaveBeenCalledWith('B', { title: 'Renamed B' });
  });

  it('does not put the old title back when a same-chapter load that started before a save resolves after it', async () => {
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1'));
    (api.updateChapter as any).mockResolvedValue({ chapter: chapterFixture('A', 'Prologue') });

    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));

    let resolveStaleLoad: (value: unknown) => void = () => {};
    (api.fetchChapter as any).mockImplementationOnce(() => new Promise((resolve) => { resolveStaleLoad = resolve; }));
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Prologue'));
    let loadPromise: Promise<void> = Promise.resolve();
    act(() => { loadPromise = result.current.loadChapter('completion-refresh'); });

    act(() => { result.current.state.setTitle('Prologue'); });
    await act(async () => { await result.current.handleSave('Prologue', 'A body'); });
    await act(async () => { resolveStaleLoad(chapterFixture('A', 'Ch 1')); await loadPromise; });

    expect(result.current.state.title).toBe('Prologue');
    expect(result.current.state.chapter?.title).toBe('Prologue');
  });

  it('drops a delayed segment refresh for chapter A when the chapter switches before it fires', async () => {
    vi.useFakeTimers();
    try {
      (api.fetchChapter as any).mockImplementation(async (id: string) => chapterFixture(id, `${id} title`));
      (api.fetchSegments as any).mockImplementation(async (id: string) => [{ id: `${id}-seg`, audio_status: 'done' }]);
      (api.fetchScriptView as any).mockImplementation(async (id: string) => ({ chapter: id }));

      const { result, rerender } = renderHook(
        ({ chapterId, segmentUpdate }: { chapterId: string; segmentUpdate?: { chapterId: string; tick: number } }) => {
          const state = useChapterEditorState(chapterId);
          useChapterLoader(state, chapterId, 'proj-1', [], segmentUpdate);
          return state;
        },
        { initialProps: { chapterId: 'A', segmentUpdate: undefined as { chapterId: string; tick: number } | undefined } },
      );
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });

      rerender({ chapterId: 'A', segmentUpdate: { chapterId: 'A', tick: 1 } });
      rerender({ chapterId: 'B', segmentUpdate: { chapterId: 'A', tick: 1 } });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });

      expect(result.current.chapter?.id).toBe('B');
      expect(result.current.segments).toEqual([{ id: 'B-seg', audio_status: 'done' }]);
      expect(result.current.scriptViewData).toEqual({ chapter: 'B' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps chapter A\'s saved title and text when a save started before A -> B -> A lands after returning to A', async () => {
    (api.fetchChapter as any).mockImplementation(async (id: string) => (
      id === 'A' ? chapterFixture('A', 'Ch 1') : chapterFixture('B', 'Ch 2')
    ));
    let resolveSave: () => void = () => {};
    (api.updateChapter as any).mockImplementationOnce((id: string, body: any) => new Promise((resolve) => {
      resolveSave = () => resolve({ chapter: chapterFixture(id, body.title, body.text_content) });
    }));

    const { result, rerender } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));

    act(() => { result.current.state.setTitle('Prologue'); });
    let savePromise: Promise<boolean> = Promise.resolve(true);
    act(() => { savePromise = result.current.handleSave('Prologue', 'A body'); });

    rerender({ chapterId: 'B' });
    await waitFor(() => expect(result.current.state.chapter?.id).toBe('B'));

    let releaseLoadOfA: () => void = () => {};
    (api.fetchChapter as any).mockImplementationOnce(() => new Promise((resolve) => {
      releaseLoadOfA = () => resolve(chapterFixture('A', 'Prologue'));
    }));
    rerender({ chapterId: 'A' });

    await act(async () => { resolveSave(); await savePromise; });
    await act(async () => { releaseLoadOfA(); });
    await waitFor(() => expect(result.current.state.loading).toBe(false));

    expect(result.current.state.title).toBe('Prologue');
    expect(result.current.state.text).toBe('A body');

    (api.updateChapter as any).mockClear();
    (api.updateChapter as any).mockResolvedValue({ chapter: null });
    await act(async () => {
      await result.current.handleSave(result.current.state.title, result.current.state.text);
    });
    for (const call of (api.updateChapter as any).mock.calls) {
      expect(call[1].title).not.toBe('');
      expect(call[1].text_content).not.toBe('');
    }
  });

  it('runs a same-chapter load again when a save overtook it, keeping the saved title and text', async () => {
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1'));
    (api.updateChapter as any).mockResolvedValue({ chapter: chapterFixture('A', 'Prologue') });

    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));

    let resolveOvertaken: (value: unknown) => void = () => {};
    (api.fetchChapter as any).mockImplementationOnce(() => new Promise((resolve) => { resolveOvertaken = resolve; }));
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Prologue'));
    (api.fetchSegments as any).mockResolvedValue([{ id: 'refreshed-seg', audio_status: 'done' }]);
    let loadPromise: Promise<void> = Promise.resolve();
    act(() => { loadPromise = result.current.loadChapter('chapter-update'); });

    act(() => { result.current.state.setTitle('Prologue'); });
    await act(async () => { await result.current.handleSave('Prologue', 'A body'); });
    await act(async () => { resolveOvertaken(chapterFixture('A', 'Ch 1')); await loadPromise; });

    expect(api.fetchChapter).toHaveBeenCalledTimes(3);
    expect(result.current.state.segments).toEqual([{ id: 'refreshed-seg', audio_status: 'done' }]);
    expect(result.current.state.title).toBe('Prologue');
    expect(result.current.state.text).toBe('A body');
  });

  it('drops a delayed segment refresh whose fetch is still in flight when the chapter switches', async () => {
    vi.useFakeTimers();
    try {
      (api.fetchChapter as any).mockImplementation(async (id: string) => chapterFixture(id, `${id} title`));
      (api.fetchScriptView as any).mockResolvedValue(null);
      let releaseA: (value: unknown) => void = () => {};
      let heldA = false;
      (api.fetchSegments as any).mockImplementation((id: string) => {
        if (id === 'A' && heldA) return new Promise((resolve) => { releaseA = resolve; });
        return Promise.resolve([{ id: `${id}-seg`, audio_status: 'done' }]);
      });

      const { result, rerender } = renderHook(
        ({ chapterId, segmentUpdate }: { chapterId: string; segmentUpdate?: { chapterId: string; tick: number } }) => {
          const state = useChapterEditorState(chapterId);
          useChapterLoader(state, chapterId, 'proj-1', [], segmentUpdate);
          return state;
        },
        { initialProps: { chapterId: 'A', segmentUpdate: undefined as { chapterId: string; tick: number } | undefined } },
      );
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });

      heldA = true;
      rerender({ chapterId: 'A', segmentUpdate: { chapterId: 'A', tick: 1 } });
      await act(async () => { await vi.advanceTimersByTimeAsync(400); });
      rerender({ chapterId: 'B', segmentUpdate: { chapterId: 'A', tick: 1 } });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { releaseA([{ id: 'A-seg', audio_status: 'done' }]); await vi.advanceTimersByTimeAsync(0); });

      expect(result.current.chapter?.id).toBe('B');
      expect(result.current.segments).toEqual([{ id: 'B-seg', audio_status: 'done' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a loadChapter and handleSave kept from chapter A change nothing after the switch to chapter B', async () => {
    (api.fetchChapter as any).mockImplementation(async (id: string) => (
      id === 'A' ? chapterFixture('A', 'Ch 1') : chapterFixture('B', 'Ch 2')
    ));
    (api.updateChapter as any).mockResolvedValue({ chapter: null });

    const { result, rerender } = renderHook(
      ({ chapterId }: { chapterId: string }) => useChapterEditor(chapterId, 'proj-1', [], []),
      { initialProps: { chapterId: 'A' } },
    );
    await waitFor(() => expect(result.current.title).toBe('Ch 1'));
    const keptLoadChapter = result.current.loadChapter;
    const keptHandleSave = result.current.handleSave;

    rerender({ chapterId: 'B' });
    await waitFor(() => expect(result.current.chapter?.id).toBe('B'));

    await act(async () => {
      await keptLoadChapter('queue-sync-delay');
      await keptHandleSave('Edited in A', 'A body edited');
    });

    expect(result.current.chapter?.id).toBe('B');
    expect(result.current.title).toBe('Ch 2');
    expect(result.current.text).toBe('B body');
    expect(api.updateChapter).not.toHaveBeenCalled();
  });

  it.each([
    ['a new job', { status: 'ok', queue_id: 'q1' }, true],
    ['a job that was already there', { status: 'ok', queue_id: 'q0', already_queued: true }, false],
  ])('executeQueue tells %s apart', async (_name, response, accepted) => {
    (api.fetchChapter as any).mockImplementation(async (id: string) => chapterFixture(id, 'Ch 1'));
    (api.addProcessingQueue as any).mockResolvedValue(response);
    const { result } = renderHook(() => useChapterEditor('A', 'proj-1', [], []));
    await waitFor(() => expect(result.current.title).toBe('Ch 1'));
    let sent: boolean | undefined;
    await act(async () => { sent = await result.current.executeQueue('', vi.fn(), vi.fn()); });
    expect(sent).toBe(accepted);
  });

  it('cancels the delayed queue sync when the chapter switches before it fires', async () => {
    vi.useFakeTimers();
    try {
      (api.fetchChapter as any).mockImplementation(async (id: string) => chapterFixture(id, `${id} title`));
      (api.addProcessingQueue as any).mockResolvedValue({});

      const { result, rerender } = renderHook(
        ({ chapterId }: { chapterId: string }) => useChapterEditor(chapterId, 'proj-1', [], []),
        { initialProps: { chapterId: 'A' } },
      );
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });

      await act(async () => { await result.current.executeQueue('', vi.fn(), vi.fn()); });
      rerender({ chapterId: 'B' });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      (api.fetchChapter as any).mockClear();

      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });

      expect(api.fetchChapter).not.toHaveBeenCalledWith('A', 'proj-1');
      expect(result.current.chapter?.id).toBe('B');
    } finally {
      vi.useRealTimers();
    }
  });

  it('never lets a handleSave from any committed render of chapter B write chapter A\'s title or text', async () => {
    (api.fetchChapter as any).mockImplementation(async (id: string) => chapterFixture(id, `T-${id}`));
    (api.updateChapter as any).mockResolvedValue({ chapter: null });
    const renders: Array<{ chapterId: string; handleSave: (t?: string, x?: string) => Promise<boolean>; title: string; text: string }> = [];

    const { result, rerender } = renderHook(
      ({ chapterId }: { chapterId: string }) => {
        const editor = useChapterEditor(chapterId, 'proj-1', [], []);
        renders.push({ chapterId, handleSave: editor.handleSave, title: editor.title, text: editor.text });
        return editor;
      },
      { initialProps: { chapterId: 'A' } },
    );
    await waitFor(() => expect(result.current.title).toBe('T-A'));
    act(() => { result.current.setTitle('Renamed A'); });

    rerender({ chapterId: 'B' });
    await waitFor(() => expect(result.current.chapter?.id).toBe('B'));

    const firstRenderOfB = renders.find((entry) => entry.chapterId === 'B');
    expect(firstRenderOfB).toBeDefined();
    await act(async () => {
      for (const entry of renders.filter((r) => r.chapterId === 'B')) {
        await entry.handleSave(entry.title, entry.text);
      }
    });

    for (const call of (api.updateChapter as any).mock.calls) {
      expect(call[1].title).not.toBe('Renamed A');
      expect(call[1].text_content).not.toBe('A body');
    }
  });

  it('clears the pending saving-indicator timer on unmount so nothing fires afterwards', async () => {
    vi.useFakeTimers();
    try {
      (api.fetchChapter as any).mockResolvedValue(chapterFixture('A', 'Ch 1'));
      (api.updateChapter as any).mockResolvedValue({ chapter: chapterFixture('A', 'Mine') });
      const { result, unmount } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await result.current.handleSave('Mine', 'A body'); });
      expect(vi.getTimerCount()).toBeGreaterThan(0);

      unmount();

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies a later server change after a save instead of treating the saved edit as unsaved', async () => {
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1'));
    (api.updateChapter as any).mockResolvedValue({ chapter: chapterFixture('A', 'Mine') });

    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));

    act(() => { result.current.state.setTitle('Mine'); });
    await act(async () => { await result.current.handleSave('Mine', 'A body'); });

    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Renamed elsewhere'));
    await act(async () => { await result.current.loadChapter('chapter-update'); });

    expect(result.current.state.title).toBe('Renamed elsewhere');
  });

  it('keeps an unsaved local edit through a background reload of the same chapter', async () => {
    (api.fetchChapter as any).mockResolvedValue(chapterFixture('A', 'Ch 1'));

    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));

    act(() => { result.current.state.setTitle('Draft title'); });
    await act(async () => { await result.current.loadChapter('completion-refresh'); });

    expect(result.current.state.title).toBe('Draft title');
  });

  it('clears segments and the script view on a chapter change, so an assignment cannot send the previous chapter\'s span ids', async () => {
    (api.fetchChapter as any).mockImplementation(async (id: string) => chapterFixture(id, `${id} title`));
    (api.fetchSegments as any).mockImplementation(async (id: string) => [{ id: `${id}-seg`, audio_status: 'done' }]);
    (api.fetchScriptView as any).mockImplementation(async (id: string) => ({
      chapter_id: id, base_revision_id: `${id}-rev`, paragraphs: [], render_batches: [], audio_groups: [],
      spans: [{ id: `${id}-span`, character_id: null, speaker_profile_name: null, status: 'draft' }],
    }));

    const { result, rerender } = renderHook(
      ({ chapterId }: { chapterId: string }) => useChapterEditor(chapterId, 'proj-1', [], []),
      { initialProps: { chapterId: 'A' } },
    );
    await waitFor(() => expect(result.current.scriptViewData?.chapter_id).toBe('A'));

    // Chapter B's data is still on its way.
    (api.fetchChapter as any).mockImplementation(() => new Promise(() => {}));
    rerender({ chapterId: 'B' });

    expect(result.current.scriptViewData).toBeNull();
    expect(result.current.segments).toEqual([]);
    await act(async () => {
      await result.current.handleScriptAssign(['A-span'], 'char-1', 'Profile');
    });
    expect(api.saveScriptAssignments).not.toHaveBeenCalled();
  });

  it('lets a handleSave kept from before the editor unmounted change nothing', async () => {
    (api.fetchChapter as any).mockResolvedValue(chapterFixture('A', 'Ch 1'));
    (api.updateChapter as any).mockResolvedValue({ chapter: chapterFixture('A', 'Late') });
    const { result, unmount } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.title).toBe('Ch 1'));
    const keptHandleSave = result.current.handleSave;

    unmount();
    await act(async () => { await keptHandleSave('Late', 'A body'); });

    expect(api.updateChapter).not.toHaveBeenCalled();
  });
});

describe('chapter editor text-save revision guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({}) }));
    (api.fetchSegments as any).mockResolvedValue([]);
    (api.fetchCharacters as any).mockResolvedValue([]);
    (api.fetchScriptView as any).mockResolvedValue(null);
  });

  const conflict = () => Object.assign(new Error('This chapter\'s text changed since you started editing.'), { status: 409 });

  it('sends the revision the text was edited from with a text save', async () => {
    (api.fetchChapter as any).mockResolvedValue(chapterFixture('A', 'Ch 1', 'Old text', 'rev-1'));
    (api.updateChapter as any).mockResolvedValue({ chapter: chapterFixture('A', 'Ch 1', 'New text', 'rev-2') });
    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.text).toBe('Old text'));

    act(() => { result.current.state.setText('New text'); });
    await act(async () => { await result.current.handleSave('Ch 1', 'New text'); });

    expect(api.updateChapter).toHaveBeenCalledWith('A', { text_content: 'New text', base_revision: 'rev-1' });

    // The next save is based on the revision that save wrote.
    (api.updateChapter as any).mockClear();
    act(() => { result.current.state.setText('Newer text'); });
    await act(async () => { await result.current.handleSave('Ch 1', 'Newer text'); });
    expect(api.updateChapter).toHaveBeenCalledWith('A', { text_content: 'Newer text', base_revision: 'rev-2' });
  });

  it('keeps the revision a draft was edited from when a background reload brings newer server text', async () => {
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1', 'Old text', 'rev-1'));
    (api.updateChapter as any).mockRejectedValue(conflict());
    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.text).toBe('Old text'));

    act(() => { result.current.state.setText('My draft'); });
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1', 'Written elsewhere', 'rev-9'));
    await act(async () => { await result.current.loadChapter('chapter-update'); });
    expect(result.current.state.text).toBe('My draft');

    await act(async () => { await result.current.handleSave('Ch 1', 'My draft'); });
    expect(api.updateChapter).toHaveBeenCalledWith('A', { text_content: 'My draft', base_revision: 'rev-1' });
  });

  it('keeps the draft, says why and stops saving when the server refuses a stale text save', async () => {
    (api.fetchChapter as any).mockResolvedValue(chapterFixture('A', 'Ch 1', 'Old text', 'rev-1'));
    (api.updateChapter as any).mockRejectedValue(conflict());
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.text).toBe('Old text'));

    act(() => { result.current.state.setText('My draft'); });
    let saved = true;
    await act(async () => { saved = await result.current.handleSave('Ch 1', 'My draft'); });

    expect(saved).toBe(false);
    expect(result.current.state.text).toBe('My draft');
    expect(result.current.state.saveConflictError).toBeTruthy();
    expect(emitToast).toHaveBeenCalledWith(
      'This chapter changed somewhere else',
      expect.objectContaining({ label: 'Load server copy' }),
      expect.objectContaining({ tone: 'error', detail: 'Your edits are still here and are not saved.' }),
    );

    // Autosave pauses: a later save sends nothing until the user loads the server copy.
    (api.updateChapter as any).mockClear();
    await act(async () => { saved = await result.current.handleSave('Ch 1', 'My draft'); });
    expect(saved).toBe(false);
    expect(api.updateChapter).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('replaces the draft with the server copy only when the user asks, then saves on the new revision', async () => {
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1', 'Old text', 'rev-1'));
    (api.updateChapter as any).mockRejectedValueOnce(conflict());
    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.text).toBe('Old text'));
    act(() => { result.current.state.setText('My draft'); });
    await act(async () => { await result.current.handleSave('Ch 1', 'My draft'); });

    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1', 'Written elsewhere', 'rev-9'));
    const toastAction = (emitToast as any).mock.calls[0][1];
    await act(async () => { toastAction.onClick(); });
    await waitFor(() => expect(result.current.state.text).toBe('Written elsewhere'));
    expect(result.current.state.saveConflictError).toBeNull();

    (api.updateChapter as any).mockResolvedValueOnce({ chapter: chapterFixture('A', 'Ch 1', 'Written elsewhere, edited', 'rev-10') });
    act(() => { result.current.state.setText('Written elsewhere, edited'); });
    await act(async () => { await result.current.handleSave('Ch 1', 'Written elsewhere, edited'); });
    expect(api.updateChapter).toHaveBeenLastCalledWith('A', { text_content: 'Written elsewhere, edited', base_revision: 'rev-9' });
  });

  it('does not save text it has no revision for', async () => {
    const { text_revision: _omit, ...withoutRevision } = chapterFixture('A', 'Ch 1', 'Old text');
    (api.fetchChapter as any).mockResolvedValue(withoutRevision);
    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.text).toBe('Old text'));

    let saved = true;
    await act(async () => { saved = await result.current.handleSave('Ch 1', 'My draft'); });

    expect(saved).toBe(false);
    expect(api.updateChapter).not.toHaveBeenCalled();
  });

  it('saves a title change without the text, so a rename never rewrites the chapter text', async () => {
    (api.fetchChapter as any).mockResolvedValue(chapterFixture('A', 'Ch 1', 'Old text', 'rev-1'));
    (api.updateChapter as any).mockResolvedValue({ chapter: chapterFixture('A', 'Prologue', 'Written elsewhere', 'rev-9') });
    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.text).toBe('Old text'));

    act(() => { result.current.state.setTitle('Prologue'); });
    await act(async () => { await result.current.handleSave('Prologue', 'Old text'); });

    expect(api.updateChapter).toHaveBeenCalledWith('A', { title: 'Prologue' });
    expect(result.current.state.chapter?.title).toBe('Prologue');
    // The newer text in the response is left for a load to apply; taking it
    // here would make the untouched draft look like an edit of it.
    expect(result.current.state.chapter?.text_content).toBe('Old text');
  });

  it('keeps saving paused until the server copy has arrived', async () => {
    (api.fetchChapter as any).mockResolvedValueOnce(chapterFixture('A', 'Ch 1', 'Old text', 'rev-1'));
    (api.updateChapter as any).mockRejectedValueOnce(conflict());
    const { result } = renderHook(useEditor, { initialProps: { chapterId: 'A' } });
    await waitFor(() => expect(result.current.state.text).toBe('Old text'));
    act(() => { result.current.state.setText('My draft'); });
    await act(async () => { await result.current.handleSave('Ch 1', 'My draft'); });

    let release: (value: unknown) => void = () => {};
    (api.fetchChapter as any).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current.loadServerCopy(); });

    // What autosave does while the server copy is still on its way.
    (api.updateChapter as any).mockClear();
    await act(async () => { await result.current.handleSave('Ch 1', 'My draft'); });
    expect(api.updateChapter).not.toHaveBeenCalled();
    expect(result.current.state.saveConflictError).toBeTruthy();

    await act(async () => { release(chapterFixture('A', 'Ch 1', 'Written elsewhere', 'rev-9')); await pending; });
    expect(result.current.state.text).toBe('Written elsewhere');
    expect(result.current.state.saveConflictError).toBeNull();
  });
});
