import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isRailCollapsed,
  requestRailAutoCollapse,
  setRailCollapsed,
  STORAGE_KEY,
  subscribeRailState,
  useRailCollapsed,
} from '@/utils/railState';

describe('railState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('exposes collapse changes through useRailCollapsed', () => {
    const { result } = renderHook(() => useRailCollapsed());

    expect(result.current).toBe(false);

    act(() => {
      setRailCollapsed(true);
    });

    expect(result.current).toBe(true);
  });

  it('auto-collapses and restores the previous manual state', () => {
    const restoreExpanded = requestRailAutoCollapse();

    expect(isRailCollapsed()).toBe(true);

    restoreExpanded();
    expect(isRailCollapsed()).toBe(false);

    setRailCollapsed(true);
    const restoreCollapsed = requestRailAutoCollapse();
    restoreCollapsed();
    expect(isRailCollapsed()).toBe(true);
  });
});
