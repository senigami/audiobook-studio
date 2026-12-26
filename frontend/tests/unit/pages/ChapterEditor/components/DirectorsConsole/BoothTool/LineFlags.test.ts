import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearFlagsForChapter,
  getFlaggedSegments,
  resetLineFlagsForTests,
  toggleFlag,
  useFlaggedSegments,
} from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/LineFlags';

afterEach(() => {
  resetLineFlagsForTests();
  vi.restoreAllMocks();
});

describe('LineFlags (session-only pins)', () => {
  it('toggles a pin on and off', () => {
    toggleFlag('ch-1', 's1');
    expect(getFlaggedSegments('ch-1').has('s1')).toBe(true);
    toggleFlag('ch-1', 's1');
    expect(getFlaggedSegments('ch-1').has('s1')).toBe(false);
  });

  it('clearing a chapter leaves other chapters alone', () => {
    toggleFlag('ch-1', 's1');
    toggleFlag('ch-2', 's9');
    clearFlagsForChapter('ch-1');
    expect(getFlaggedSegments('ch-1').size).toBe(0);
    expect(getFlaggedSegments('ch-2').has('s9')).toBe(true);
  });

  it('the hook re-renders on change and keeps a stable snapshot between changes', () => {
    const { result, rerender } = renderHook(() => useFlaggedSegments('ch-1'));
    const before = result.current;
    rerender();
    expect(result.current).toBe(before);
    act(() => toggleFlag('ch-1', 's2'));
    expect(result.current.has('s2')).toBe(true);
  });

  it('never writes to localStorage, so a reload drops every pin', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    toggleFlag('ch-1', 's1');
    toggleFlag('ch-1', 's2');
    clearFlagsForChapter('ch-1');
    expect(setItem).not.toHaveBeenCalled();
  });
});
