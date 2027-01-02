import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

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

vi.mock('@/hooks/useSegmentHandoffQueue', () => ({
  useSegmentHandoffQueue: () => ({
    displayedSegmentId: 'none',
    displayedProgress: 0,
    hasPending: false,
  }),
  getHandoffTransitions: () => [],
  recordExternalHandoffEvent: vi.fn(),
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

const chapterEditorState = vi.hoisted(() => ({
  scriptViewData: null as unknown,
  segments: [] as unknown[],
  chapter: {} as Record<string, unknown>,
  hasRenderedOutput: false,
}));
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
      ...chapterEditorState.chapter,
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
    get hasRenderedOutput() { return chapterEditorState.hasRenderedOutput; },
    handleScriptAssign: vi.fn(),
    handleScriptAssignRange: vi.fn(),
    handleUpdateCharacterColor: vi.fn(),
    handleGenerate: vi.fn(),
    executeQueue: chapterEditorMocks.executeQueue,
  }),
}));

import { useStudioChapter } from '@/pages/Book/studio/useStudioChapter';

const open = () => renderHook(() =>
  useStudioChapter({ chapterId: 'chapter-1', projectId: 'project-1', speakerProfiles: [], speakers: [] }),
);
const DONE = { id: 's1', audio_status: 'done', audio_file_path: 's1.wav' };
const EDITED = { id: 's2', audio_status: 'unprocessed', audio_file_path: null };

describe('useStudioChapter: render only the changed lines', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chapterEditorMocks.executeQueue.mockResolvedValue(true);
    chapterEditorState.segments = [DONE, EDITED];
    chapterEditorState.hasRenderedOutput = true;
    chapterEditorState.chapter = { audio_status: 'done', has_wav: true, text_last_modified: 200, audio_generated_at: 100 };
  });

  it('offers it for a rendered chapter whose text changed after the render', () => {
    expect(open().result.current.canRenderChanges).toBe(true);
  });

  it('queues without force and without the rebuild question', async () => {
    const { result } = open();
    const sent = vi.fn();

    await act(async () => { result.current.handleRenderChanges(sent); });

    expect(chapterEditorMocks.executeQueue).toHaveBeenCalledTimes(1);
    expect(chapterEditorMocks.executeQueue).toHaveBeenCalledWith('', expect.any(Function), expect.any(Function), false);
    expect(result.current.confirmConfig).toBeNull();
    await expect(sent.mock.calls[0][0]).resolves.toBe(true);
  });

  it('leaves Rebuild as it was: it still asks, and forces', async () => {
    const { result } = open();

    await act(async () => { result.current.handleQueue(); });
    expect(chapterEditorMocks.executeQueue).not.toHaveBeenCalled();
    await act(async () => { await result.current.confirmConfig?.onConfirm(); });

    expect(chapterEditorMocks.executeQueue).toHaveBeenCalledWith('', expect.any(Function), expect.any(Function), true);
  });

  it.each([
    ['the render is newer than the text', { chapter: { text_last_modified: 100, audio_generated_at: 200 } }],
    ['the chapter was never rendered', { hasRenderedOutput: false }],
    ['no line has audio left', { segments: [EDITED] }],
  ])('does not offer it when %s', (_name, change) => {
    const { chapter, ...rest } = change as { chapter?: Record<string, unknown> };
    Object.assign(chapterEditorState, rest);
    if (chapter) chapterEditorState.chapter = { ...chapterEditorState.chapter, ...chapter };

    expect(open().result.current.canRenderChanges).toBe(false);
  });
});
