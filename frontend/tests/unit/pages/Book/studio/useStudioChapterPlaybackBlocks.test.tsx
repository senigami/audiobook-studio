import { act, fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as playerBus from '@/store/playerBus';
import { useStudioChapter } from '@/pages/Book/studio/useStudioChapter';

// The Space shortcut and the playback hook must agree on what a block is
// (#325). Real useStudioChapter, useChapterPlayback and playerBus; only the
// data-loading hook and unrelated supporting hooks are mocked (R2).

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

const chapterId = 'chapter-1';

// s1 stands alone with its own audio; s2+s3 share an AudioGroup. Playback
// order is the chapter order, so the first block is s1.
const segments = [
  {
    id: 's1', chapter_id: chapterId, segment_order: 0, text_content: 'One', sanitized_text: 'One',
    character_id: null, speaker_profile_name: null, audio_file_path: 's1.wav', audio_status: 'done', audio_generated_at: null,
  },
  {
    id: 's2', chapter_id: chapterId, segment_order: 1, text_content: 'Two', sanitized_text: 'Two',
    character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null,
  },
  {
    id: 's3', chapter_id: chapterId, segment_order: 2, text_content: 'Three', sanitized_text: 'Three',
    character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null,
  },
] as any;

const audioGroups = [
  { id: 'g1', span_ids: ['s2', 's3'], status: 'rendered', audio_file_path: 'group.wav', asset_url: null, order_index: 0, estimated_work_weight: 1 },
] as any;

vi.mock('@/hooks/useChapterEditor', () => ({
  useChapterEditor: () => ({
    chapter: {
      id: 'chapter-1',
      title: 'Chapter 1',
      text_content: 'One. Two. Three.',
      audio_status: 'unprocessed',
      audio_file_path: null,
      has_wav: false,
      has_mp3: false,
      has_m4a: false,
      char_count: 20,
      word_count: 3,
      done_segments_count: 1,
      total_segments_count: 3,
    },
    title: 'Chapter 1',
    setTitle: vi.fn(),
    text: 'One. Two. Three.',
    setText: vi.fn(),
    loading: false,
    saving: false,
    submitting: false,
    localVoice: '',
    segments,
    characters: [],
    scriptViewData: {
      chapter_id: chapterId,
      base_revision_id: 'rev-1',
      paragraphs: [],
      spans: [],
      render_batches: [],
      audio_groups: audioGroups,
    },
    scriptViewLoading: false,
    generatingSegmentIds: new Set<string>(),
    analysis: null,
    setAnalysis: vi.fn(),
    analyzing: false,
    loadChapter: vi.fn(),
    generatingSegmentJob: null,
    liveSegmentJobIds: new Set<string>(),
    handleSave: vi.fn().mockResolvedValue(true),
    handleVoiceChange: vi.fn(),
    hasRenderedOutput: false,
    handleScriptAssign: vi.fn(),
    handleScriptAssignRange: vi.fn(),
    handleUpdateCharacterColor: vi.fn(),
    handleGenerate: vi.fn(),
    executeQueue: vi.fn(),
  }),
}));

describe('useStudioChapter Space shortcut uses the shared block definition', () => {
  beforeEach(() => {
    playerBus.resetPlayerBusForTests();
  });

  it('leaves Space to a button in a dialog, and to one reached by keyboard', async () => {
    const { result } = renderHook(() =>
      useStudioChapter({ chapterId, projectId: 'project-1', speakerProfiles: [], speakers: [] }),
    );
    const dialog = document.createElement('dialog');
    const inDialog = dialog.appendChild(document.createElement('button'));
    const byKeyboard = document.createElement('button');
    byKeyboard.matches = (selector) => selector === ':focus-visible';
    const byMouse = document.createElement('button');
    byMouse.matches = () => false;
    document.body.append(dialog, byKeyboard, byMouse);

    for (const button of [inDialog, byKeyboard]) {
      // fireEvent returns false when the shortcut took the key.
      let left = false;
      await act(async () => { left = fireEvent.keyDown(button, { code: 'Space' }); });
      expect(left).toBe(true);
    }
    expect(result.current.playingSegmentId).toBeNull();

    await act(async () => { fireEvent.keyDown(byMouse, { code: 'Space' }); });
    expect(result.current.playingSegmentId).toBe('s1');
    [dialog, byKeyboard, byMouse].forEach((node) => node.remove());
  });

  it('starts at the first block in chapter order, not at the first AudioGroup', async () => {
    const { result } = renderHook(() =>
      useStudioChapter({
        chapterId,
        projectId: 'project-1',
        speakerProfiles: [],
        speakers: [],
      }),
    );

    await act(async () => {
      fireEvent.keyDown(window, { code: 'Space' });
    });

    expect(result.current.playingSegmentId).toBe('s1');
    expect(playerBus.getSnapshot().audioUrl).toContain('s1.wav');

    // s1 shares a ChunkGroup with s2+s3, but the AudioGroup owns them: Next
    // moves on to that group instead of ending playback.
    act(() => {
      playerBus.notifyNext();
    });

    expect(result.current.playingSegmentId).toBe('s2');
    expect(playerBus.getSnapshot().audioUrl).toContain('group.wav');
  });
});
