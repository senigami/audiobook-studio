import { renderHook, act } from '@testing-library/react';
import { useState, useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useBoothPlayback } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/useBoothPlayback';
import * as playerBus from '@/store/playerBus';

// Ported from frontend/tests/unit/pages/Book/stages/ReviewStage.test.tsx's
// "useReviewPlayback hook" describe block. useBoothPlayback is a faithful,
// unchanged-logic rename of useReviewPlayback,
// so this hook-level karaoke-highlight-math coverage moves with it rather
// than being dropped when ReviewStage.tsx/its folder are deleted (task 007).

let listeners: Array<() => void> = [];
const mockPlayerBusState = {
  scope: null as any,
  title: '',
  subtitle: undefined as string | undefined,
  audioUrl: null as string | null,
  playing: false,
  position: 0,
  duration: 0,
  queue: { hasPrev: false, hasNext: false },
  requestId: 0,
};

vi.mock('@/store/playerBus', () => {
  return {
    usePlayerBus: () => {
      const [state, setState] = useState(mockPlayerBusState);
      useEffect(() => {
        const handler = () => setState({ ...mockPlayerBusState });
        listeners.push(handler);
        return () => {
          listeners = listeners.filter((l) => l !== handler);
        };
      }, []);
      return state;
    },
    loadAndPlay: vi.fn().mockImplementation((opts) => {
      mockPlayerBusState.scope = opts.scope;
      mockPlayerBusState.title = opts.title;
      mockPlayerBusState.subtitle = opts.subtitle;
      mockPlayerBusState.audioUrl = opts.audioUrl;
      mockPlayerBusState.playing = true;
      mockPlayerBusState.requestId++;
      listeners.forEach((l) => l());
    }),
    play: vi.fn().mockImplementation(() => {
      mockPlayerBusState.playing = true;
      listeners.forEach((l) => l());
    }),
    pause: vi.fn().mockImplementation(() => {
      mockPlayerBusState.playing = false;
      listeners.forEach((l) => l());
    }),
    stop: vi.fn().mockImplementation(() => {
      mockPlayerBusState.scope = null;
      mockPlayerBusState.audioUrl = null;
      mockPlayerBusState.playing = false;
      mockPlayerBusState.position = 0;
      mockPlayerBusState.duration = 0;
      listeners.forEach((l) => l());
    }),
    seek: vi.fn().mockImplementation((pos) => {
      mockPlayerBusState.position = pos;
      listeners.forEach((l) => l());
    }),
    resetPlayerBusForTests: vi.fn(),
  };
});

describe('useBoothPlayback hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPlayerBusState.scope = null;
    mockPlayerBusState.audioUrl = null;
    mockPlayerBusState.playing = false;
    mockPlayerBusState.position = 0;
    mockPlayerBusState.duration = 100;
    listeners.forEach((l) => l());
  });

  it('maps timestamps proportionally to segments and highlights correctly', () => {
    const segments = [
      { id: 's1', text_content: 'Short segment' },
      { id: 's2', text_content: 'Longer segment text here' },
    ] as any;

    const { result } = renderHook(() =>
      useBoothPlayback({
        chapterId: 'chap-1',
        segments,
      })
    );

    // Simulate play start
    act(() => {
      result.current.playChapter('/api/projects/proj-123/chapters/chap-1/assets/chap1.mp3', 'Chapter 1');
    });

    expect(playerBus.loadAndPlay).toHaveBeenCalled();
    expect(result.current.isCurrentChapterPlaying).toBe(true);

    // At position 10% (s1 has 13 chars, s2 has 24 chars, total = 37. s1 is ~35% of total length)
    act(() => {
      mockPlayerBusState.position = 10;
      mockPlayerBusState.duration = 100;
      listeners.forEach((l) => l());
    });

    expect(result.current.activeSegmentId).toBe('s1');

    // At position 60%
    act(() => {
      mockPlayerBusState.position = 60;
      listeners.forEach((l) => l());
    });

    expect(result.current.activeSegmentId).toBe('s2');
  });
  it('highlights the later line at a shared boundary', () => {
    const segments = [{ id: 'a', text_content: 'aaaa' }, { id: 'b', text_content: 'bbbb' }];
    const { result } = renderHook(() => useBoothPlayback({ chapterId: 'chap-1', segments }));
    act(() => result.current.playChapter('/chapters/chap-1/audio', 'Chapter'));
    act(() => result.current.seekToSegment('b'));
    expect(result.current.activeSegmentId).toBe('b');
  });

  // Times measured on a real chapter render (#789): short lines in several voices.
  describe('with the times saved with the render', () => {
    const segments = [
      { id: 'dear', text_content: 'Oh dear!' },
      { id: 'late', text_content: 'I shall be late!' },
      { id: 'said', text_content: 'said the White Rabbit to himself as he hurried by' },
    ];
    const group = (order: number, segment_ids: string[], start_ms: number, end_ms: number) => ({
      group_id: `g${order}`, segment_ids, order, start_ms, end_ms, duration_ms: end_ms - start_ms,
    });
    const at = (position: number, duration = 12) =>
      act(() => {
        mockPlayerBusState.position = position;
        mockPlayerBusState.duration = duration;
        listeners.forEach((l) => l());
      });
    const start = (groups: ReturnType<typeof group>[], lines = segments) => {
      const timing = { groups, audioDurationMs: 12000 };
      const view = renderHook(() => useBoothPlayback({ chapterId: 'chap-1', segments: lines, timing }));
      act(() => view.result.current.playChapter('/chapters/chap-1/audio', 'Chapter'));
      return view.result;
    };

    it('moves the highlight when each line is really spoken, and seeks there', () => {
      const result = start([group(0, ['dear'], 0, 6180), group(1, ['late'], 6180, 8400), group(2, ['said'], 8400, 12000)]);
      for (const [position, id] of [[6.1, 'dear'], [6.18, 'late'], [8.3, 'late'], [8.4, 'said'], [12, 'said']] as const) {
        at(position);
        expect(result.current.activeSegmentId).toBe(id);
      }
      act(() => result.current.seekToSegment('late'));
      expect(playerBus.seek).toHaveBeenLastCalledWith(expect.closeTo(6.18, 3));
      expect(result.current.activeSegmentId).toBe('late');
    });

    it('splits lines rendered together inside their own stretch', () => {
      const result = start([group(0, ['dear', 'late'], 0, 9000), group(1, ['said'], 9000, 12000)]);
      at(2.9);
      expect(result.current.activeSegmentId).toBe('dear');
      at(3.1);
      expect(result.current.activeSegmentId).toBe('late');
      at(9);
      expect(result.current.activeSegmentId).toBe('said');
    });

    it('skips a line added after the render and stays put over one that was deleted', () => {
      const lines = [segments[0], { id: 'new', text_content: 'Added later' }, segments[2]];
      const result = start([group(0, ['dear'], 0, 3000), group(1, ['deleted'], 3000, 6000), group(2, ['said'], 6000, 12000)], lines);
      at(4);
      expect(result.current.activeSegmentId).toBe('dear');
      at(6);
      expect(result.current.activeSegmentId).toBe('said');
    });

    it('falls back to letters when the times belong to other lines', () => {
      const result = start([group(0, ['other'], 0, 12000)]);
      at(11);
      expect(result.current.activeSegmentId).toBe('said');
    });
  });
});
