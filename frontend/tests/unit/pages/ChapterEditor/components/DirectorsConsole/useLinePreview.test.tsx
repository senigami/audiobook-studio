import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLinePreview } from '@/pages/ChapterEditor/components/DirectorsConsole/useLinePreview';
import { getSnapshot, loadAndPlay, notifyError, reportTime, resetPlayerBusForTests } from '@/store/playerBus';
import type { ScriptSpan, ScriptViewResponse } from '@/types';

// Boundaries only: the network and the book context that carries live updates.
const mockGenerateSegments = vi.fn();
vi.mock('@/api', () => ({ api: { get generateSegments() { return mockGenerateSegments; } } }));

let mockContext: { jobs: Record<string, { status: string }>; segmentUpdate?: { chapterId: string; tick: number }; chapters: never[] };
vi.mock('@/pages/Book/BookDataContext', () => ({ useBookDataContext: () => mockContext }));

function span(id: string, text: string, file: string | null): ScriptSpan {
  return {
    id, order_index: 0, text, sanitized_text: text, character_id: null, speaker_profile_name: null,
    status: file ? 'rendered' : 'draft', audio_file_path: file, audio_generated_at: 1, char_count: text.length, sanitized_char_count: text.length,
  };
}

// As the server builds it: one batch of lines that render together, naming the
// file of the first member that has one, listed under both keys.
const view = (spans: ScriptSpan[]): ScriptViewResponse => {
  const file = spans.find((item) => item.audio_file_path)?.audio_file_path ?? null;
  const batches = [{
    id: 'batch_1', span_ids: spans.map((item) => item.id), segment_ids: spans.map((item) => item.id),
    status: spans.every((item) => item.audio_file_path) ? 'rendered' as const : 'draft' as const,
    audio_file_path: file, asset_url: file && `/api/projects/b1/chapters/c1/assets/segment/${file}`,
    order_index: 0, estimated_work_weight: 10,
  }];
  return { chapter_id: 'c1', base_revision_id: null, paragraphs: [], spans, render_batches: batches, audio_groups: batches };
};

let server: ScriptSpan[];
const reload = async () => view(server);
const setup = () => renderHook(() => useLinePreview({ bookId: 'b1', chapterId: 'c1', reload }));

describe('useLinePreview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlayerBusForTests();
    mockContext = { jobs: {}, chapters: [] };
    server = [span('a', 'aaaa', 'shared.wav'), span('b', 'bbbb', 'shared.wav'), span('c', 'cc', null)];
    mockGenerateSegments.mockResolvedValue({ job_id: 'job-1' });
  });

  it('starts a line inside a shared file at its own place and stops at its end', async () => {
    const { result } = setup();
    await act(() => result.current.play(['a']));
    act(() => reportTime(0, 10));
    act(() => reportTime(5.1, 10));
    expect(getSnapshot().playing).toBe(false);

    await act(() => result.current.play(['b']));
    act(() => reportTime(0, 10));
    expect(getSnapshot().position).toBe(5);
    expect(getSnapshot().playing).toBe(true);
  });

  it('renders what is missing and plays it when the segment update arrives', async () => {
    const { result, rerender } = setup();
    await act(() => result.current.play(['c']));
    expect(mockGenerateSegments).toHaveBeenCalledWith(['c']);
    expect(result.current.stateOf('c')).toBe('rendering');
    expect(getSnapshot().audioUrl).toBeNull();

    server = [...server.slice(0, 2), span('c', 'cc', 'c.wav')];
    mockContext = { ...mockContext, segmentUpdate: { chapterId: 'c1', tick: 1 } };
    rerender();

    await waitFor(() => expect(result.current.stateOf('c')).toBe('playing'));
    expect(getSnapshot().audioUrl).toContain('filename=c.wav');
  });

  it('shows an error and starts no audio when the render fails', async () => {
    const { result, rerender } = setup();
    await act(() => result.current.play(['c']));

    mockContext = { ...mockContext, jobs: { 'job-1': { status: 'failed' } } };
    rerender();

    await waitFor(() => expect(result.current.stateOf('c')).toBe('error'));
    expect(result.current.errorMessage).toMatch(/Couldn't render/);
    expect(getSnapshot().audioUrl).toBeNull();
  });

  it('starts no audio after the mode or chapter is left', async () => {
    let answer: (value: { job_id: string }) => void = () => undefined;
    mockGenerateSegments.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { result, unmount } = setup();
    act(() => { void result.current.play(['c']); });
    await waitFor(() => expect(mockGenerateSegments).toHaveBeenCalled());

    unmount();
    server = [...server.slice(0, 2), span('c', 'cc', 'c.wav')];
    await act(async () => answer({ job_id: 'job-1' }));

    expect(getSnapshot().audioUrl).toBeNull();
  });

  it('does not ask for the same render twice after a stop', async () => {
    const { result, rerender } = setup();
    await act(() => result.current.play(['c']));
    mockContext = { ...mockContext, jobs: { 'job-1': { status: 'running' } } };
    rerender();
    act(() => result.current.stop());
    await act(() => result.current.play(['c']));

    expect(mockGenerateSegments).toHaveBeenCalledTimes(1);
    expect(result.current.stateOf('c')).toBe('rendering');
  });

  it('leaves other audio alone when it is leaving', async () => {
    const { result, unmount } = setup();
    await act(() => result.current.play(['a']));
    act(() => loadAndPlay({ scope: 'chapter', title: 'Other', audioUrl: '/other.wav' }));
    unmount();
    expect(getSnapshot().playing).toBe(true);
  });

  // Where a line stops is the point: at 9 of 10 seconds a whole file still plays.
  const playsToTheEnd = async (id: string, file: string) => {
    const { result } = setup();
    await act(() => result.current.play([id]));
    act(() => reportTime(0, 10));
    expect(getSnapshot().position).toBe(0);
    act(() => reportTime(9.5, 10));
    expect(getSnapshot().playing).toBe(true);
    expect(getSnapshot().audioUrl).toContain(`filename=${file}`);
    expect(mockGenerateSegments).not.toHaveBeenCalled();
  };

  it('plays the whole first line when it alone in its batch has audio', async () => {
    server = [span('a', 'aaaa', 'a.wav'), span('b', 'bbbb', null)];
    await playsToTheEnd('a', 'a.wav');
  });

  it('plays the whole middle line when it alone in its batch has audio', async () => {
    server = [span('a', 'aaaa', null), span('b', 'bbbb', 'b.wav'), span('c', 'cc', null)];
    await playsToTheEnd('b', 'b.wav');
  });

  it('plays a re-rendered line whole and its old neighbours from the shared file', async () => {
    server = [span('a', 'aaaa', 'a.wav'), span('b', 'bbbb', 'b.wav'), span('c', 'aaaa', 'a.wav')];
    await playsToTheEnd('b', 'b.wav');
    const { result } = setup();
    await act(() => result.current.play(['a']));
    act(() => reportTime(0, 10));
    act(() => reportTime(5.1, 10));
    expect(getSnapshot().playing).toBe(false);
  });

  const pendingRender = () => {
    let answer: (value: { job_id: string }) => void = () => undefined;
    let refuse: (error: Error) => void = () => undefined;
    mockGenerateSegments.mockReturnValueOnce(new Promise((resolve, reject) => { answer = resolve; refuse = reject; }));
    return { answer: (id: string) => answer({ job_id: id }), refuse: () => refuse(new Error('no')) };
  };

  it('asks once when Play is pressed again before the request is answered', async () => {
    const request = pendingRender();
    const { result, rerender } = setup();
    act(() => { void result.current.play(['c']); });
    await waitFor(() => expect(mockGenerateSegments).toHaveBeenCalled());
    act(() => result.current.stop());
    act(() => { void result.current.play(['c']); });
    await act(async () => request.answer('job-1'));

    expect(mockGenerateSegments).toHaveBeenCalledTimes(1);
    server = [...server.slice(0, 2), span('c', 'cc', 'c.wav')];
    mockContext = { ...mockContext, segmentUpdate: { chapterId: 'c1', tick: 1 } };
    rerender();
    await waitFor(() => expect(result.current.stateOf('c')).toBe('playing'));
  });

  it('asks once when Play is pressed again before the job is listed', async () => {
    const { result } = setup();
    await act(() => result.current.play(['c']));
    act(() => result.current.stop());
    await act(() => result.current.play(['c']));

    expect(mockGenerateSegments).toHaveBeenCalledTimes(1);
  });

  it('names a single line in the player, and the chapter for several', async () => {
    const { result } = setup();
    await act(() => result.current.play(['a', 'b']));
    expect(getSnapshot().title).toBe('Chapter');
    act(() => result.current.stop());

    await act(() => result.current.play(['b']));
    expect(getSnapshot().title).toBe('Line 2');
  });

  it('asks again after the request failed', async () => {
    mockGenerateSegments.mockRejectedValueOnce(new Error('no'));
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const { result } = setup();
    await act(() => result.current.play(['c']));
    await act(() => result.current.play(['c']));

    expect(mockGenerateSegments).toHaveBeenCalledTimes(2);
    expect(result.current.stateOf('c')).toBe('rendering');
  });

  const listed = (status: string | null, rerender: () => void) => {
    mockContext = { ...mockContext, jobs: status ? { 'job-1': { status } } : {} };
    rerender();
  };

  it('keeps waiting while a new job is not listed yet', async () => {
    const { result, rerender } = setup();
    await act(() => result.current.play(['c']));
    mockContext = { ...mockContext, segmentUpdate: { chapterId: 'c1', tick: 1 } };
    await act(async () => rerender());

    expect(result.current.stateOf('c')).toBe('rendering');
  });

  it('shows the render error when the job leaves the list with no audio', async () => {
    const { result, rerender } = setup();
    await act(() => result.current.play(['c']));
    listed('running', rerender);
    listed(null, rerender);

    await waitFor(() => expect(result.current.stateOf('c')).toBe('error'));
    expect(result.current.errorMessage).toMatch(/Couldn't render/);
  });

  it('plays when the job leaves the list and the line has its audio', async () => {
    const { result, rerender } = setup();
    await act(() => result.current.play(['c']));
    listed('running', rerender);
    server = [...server.slice(0, 2), span('c', 'cc', 'c.wav')];
    listed(null, rerender);

    await waitFor(() => expect(result.current.stateOf('c')).toBe('playing'));
  });

  it('renders a line again once its audio file is found to be gone', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue({ status: 404 } as Response);
    const { result } = setup();
    await act(() => result.current.play(['a']));
    await act(async () => notifyError());

    await waitFor(() => expect(result.current.errorMessage).toMatch(/file is missing/));
    expect(result.current.isMissing(server[0])).toBe(true);
    expect(mockGenerateSegments).not.toHaveBeenCalled();
    await act(() => result.current.play(['a']));
    expect(mockGenerateSegments).toHaveBeenCalledWith(['a']);
    fetchSpy.mockRestore();
  });

  it('does not call a file missing when something else stopped it playing', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue({ status: 206, ok: true } as Response);
    const { result } = setup();
    await act(() => result.current.play(['a']));
    await act(async () => notifyError());

    await waitFor(() => expect(result.current.errorMessage).toMatch(/Couldn't play/));
    expect(result.current.isMissing(server[0])).toBe(false);
    fetchSpy.mockRestore();
  });

  it("gives the server's own reason when it refuses the audio", async () => {
    const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ message: 'No audio here.' }), { status: 403 }));
    const { result } = setup();
    await act(() => result.current.play(['a']));
    await act(async () => notifyError());

    await waitFor(() => expect(result.current.errorMessage).toBe('No audio here.'));
    fetchSpy.mockRestore();
  });
});
