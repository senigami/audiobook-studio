import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLinePreview } from '@/pages/ChapterEditor/components/DirectorsConsole/useLinePreview';
import { getSnapshot, loadAndPlay, reportTime, resetPlayerBusForTests } from '@/store/playerBus';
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

const view = (spans: ScriptSpan[]): ScriptViewResponse => ({
  chapter_id: 'c1', base_revision_id: null, paragraphs: [], spans, render_batches: [], audio_groups: [],
});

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
});
