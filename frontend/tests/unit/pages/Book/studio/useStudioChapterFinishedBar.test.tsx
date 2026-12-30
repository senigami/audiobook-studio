import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/api', () => ({
  api: {
    previewSourceTextResync: vi.fn(),
    exportChapterAudio: vi.fn(),
    resetChapter: vi.fn(),
    cancelChapterGeneration: vi.fn(),
  },
}));

vi.mock('@/hooks/useDeferredWhileHeld', () => ({
  useDeferredWhileHeld: (value: unknown) => value,
}));

vi.mock('@/hooks/useRenderGroups', () => ({
  useRenderGroups: () => ({ count: 0, firstSpanGroupNumber: 1 }),
}));

vi.mock('@/hooks/useChapterPlayback', () => ({
  useChapterPlayback: () => ({
    playingSegmentId: null,
    playingSegmentIds: new Set<string>(),
    playSegment: vi.fn(),
    stopPlayback: vi.fn(),
    togglePause: vi.fn(),
    seekTo: vi.fn(),
    isPlaying: false,
    isPaused: false,
    currentTime: 0,
    duration: 0,
    startSkim: vi.fn(),
    stopSkim: vi.fn(),
  }),
}));

const chapterEditorState = vi.hoisted(() => ({ scriptViewData: null as unknown, segments: [] as unknown[] }));
const chapterEditorMocks = vi.hoisted(() => ({
  handleSave: vi.fn().mockResolvedValue(true),
  executeQueue: vi.fn(),
}));

vi.mock('@/hooks/useChapterEditor', () => ({
  useChapterEditor: () => ({
    chapter: {
      id: 'chapter-1',
      title: 'Chapter 1',
      text_content: 'One. Two.',
      audio_status: 'unprocessed',
      audio_file_path: null,
      has_wav: false,
      has_mp3: false,
      has_m4a: false,
      char_count: 9,
      word_count: 2,
      done_segments_count: 0,
      total_segments_count: 0,
    },
    title: 'Chapter 1',
    setTitle: vi.fn(),
    text: 'One. Two.',
    setText: vi.fn(),
    loading: false,
    saving: false,
    submitting: false,
    localVoice: '',
    get segments() { return chapterEditorState.segments; },
    characters: [],
    get scriptViewData() { return chapterEditorState.scriptViewData; },
    scriptViewLoading: false,
    generatingSegmentIds: new Set<string>(),
    analysis: null,
    setAnalysis: vi.fn(),
    analyzing: false,
    loadChapter: vi.fn(),
    generatingSegmentJob: null,
    liveSegmentJobIds: new Set<string>(),
    handleSave: chapterEditorMocks.handleSave,
    handleVoiceChange: vi.fn(),
    hasRenderedOutput: false,
    handleScriptAssign: vi.fn(),
    handleScriptAssignRange: vi.fn(),
    handleUpdateCharacterColor: vi.fn(),
    handleGenerate: vi.fn(),
    executeQueue: chapterEditorMocks.executeQueue,
  }),
}));

import { useStudioChapter } from '@/pages/Book/studio/useStudioChapter';
import type { Job } from '@/types';

/** Minimal valid Job shape for testing — cast to any to allow overlay-only fields. */
function makeJob(overrides: Record<string, unknown>): Job {
  return {
    id: 'job-1',
    engine: 'xtts',
    chapter_file: '',
    status: 'running',
    created_at: 1000,
    safe_mode: false,
    make_mp3: false,
    progress: 0.1,
    warning_count: 0,
    ...overrides,
  } as Job;
}

/** A line-only job's overlay, as segments.progress and jobs.lifecycle leave it. */
const lineJob = (over: Record<string, unknown>) => makeJob({
  chapter_id: 'chapter-1', segment_ids: ['seg-1'], active_segment_id: 'seg-1',
  active_segment_progress: 0.5, has_segment_support: true, ...over,
});

const chapter = (job: Job) => renderHook(
  (props: { job: Job }) => useStudioChapter({
    chapterId: 'chapter-1', projectId: 'project-1', speakerProfiles: [], speakers: [], job: props.job,
  }),
  { initialProps: { job } },
);

describe('useStudioChapter: the line bar after a retry', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('goes away once the job is done', () => {
    const { result, rerender } = chapter(lineJob({ status: 'running' }));
    act(() => { vi.advanceTimersByTime(1000); });

    rerender({ job: lineJob({ status: 'done', progress: 1, active_segment_progress: 1 }) });
    act(() => { vi.advanceTimersByTime(10000); });

    expect(result.current.pageHandoff.displayedSegmentId).toBe('none');
  });

  it('stays while the line is still rendering', () => {
    const { result } = chapter(lineJob({ status: 'running' }));
    act(() => { vi.advanceTimersByTime(10000); });

    expect(result.current.pageHandoff.displayedSegmentId).toBe('seg-1');
  });
});
