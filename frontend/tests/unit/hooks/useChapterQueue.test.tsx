import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useChapterQueue } from '@/hooks/chapter/useChapterQueue';
import { api } from '@/api';

vi.mock('@/api', () => ({
  api: {
    generateSegments: vi.fn(),
    addProcessingQueue: vi.fn(),
  },
}));

// Moved from the chapter-render Playwright spec: clicking generate marks the
// batch's segments pending at once, before any server or websocket answer.
describe('useChapterQueue handleGenerate', () => {
  const segment = (id: string) => ({ id, audio_status: 'unprocessed', speaker_profile_name: null }) as any;

  const setup = () => {
    let generating = new Set<string>();
    const setGeneratingSegmentIds = vi.fn((update: (prev: Set<string>) => Set<string>) => {
      generating = update(generating);
    });
    const state = {
      segments: [segment('s1'), segment('s2'), segment('s3')],
      setGeneratingSegmentIds,
      pendingGenerationIdsRef: { current: new Set<string>() },
      pendingGenerationTimesRef: { current: new Map<string, number>() },
      queueSyncTimerRef: { current: null },
      setSubmitting: vi.fn(),
    } as any;
    const { result } = renderHook(() => useChapterQueue(
      state, 'p1', 'c1', [], [], [], vi.fn(), new Set(), { isCurrent: () => true } as any,
    ));
    return { result, getGenerating: () => generating };
  };

  beforeEach(() => vi.clearAllMocks());

  it('marks the batch pending before the request resolves, and clears it when the request fails', async () => {
    let reject: (e: Error) => void = () => {};
    vi.mocked(api.generateSegments).mockReturnValue(new Promise((_, r) => { reject = r; }) as any);
    const { result, getGenerating } = setup();
    const onBlocked = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current.handleGenerate(['s1', 's2'], '', onBlocked); });

    expect([...getGenerating()].sort()).toEqual(['s1', 's2']);
    expect(api.generateSegments).toHaveBeenCalledWith(['s1', 's2'], undefined);

    await act(async () => { reject(new Error('down')); await pending; });
    expect(getGenerating().size).toBe(0);
    expect(onBlocked).toHaveBeenCalledWith('down');
    consoleError.mockRestore();
  });
});
