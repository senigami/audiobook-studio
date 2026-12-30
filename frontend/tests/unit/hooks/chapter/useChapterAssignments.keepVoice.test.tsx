import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterAssignments } from '@/hooks/chapter/useChapterAssignments';

vi.mock('@/api', () => ({
  api: { saveScriptAssignments: vi.fn().mockResolvedValue({ base_revision_id: 'r2', spans: [] }), fetchSegments: vi.fn().mockResolvedValue([]) },
}));

describe('a cue change on some words', () => {
  it('keeps the voice of a line that has one but no character', async () => {
    const state = {
      scriptViewData: { chapter_id: 'c1', base_revision_id: 'r1', spans: [] },
      setScriptViewData: vi.fn(),
      setSegments: vi.fn(),
    } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'c1', [], [], [], vi.fn(), { isCurrent: () => true } as never));

    await act(() => result.current.handleScriptAssignRange(
      { start_span_id: 's1', start_offset: 0, end_span_id: 's1', end_offset: 4 },
      'CLEAR_ASSIGNMENT', 'Fake - A', undefined, { performanceData: null, keepVoice: true },
    ));

    expect(api.saveScriptAssignments).toHaveBeenCalledWith('c1', expect.objectContaining({
      range_assignments: [expect.objectContaining({ character_id: null, speaker_profile_name: 'Fake - A' })],
    }));
  });
});
