import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useToast } from '@/hooks/useToast';

describe('useToast', () => {
  it('carries an action (e.g. Undo) alongside the message and invokes it on demand', () => {
    const { result } = renderHook(() => useToast());
    const onClick = vi.fn();

    act(() => {
      result.current.showToast('Deleted "Voice 1"', { label: 'Undo', onClick });
    });

    expect(result.current.toast?.action).toEqual({ label: 'Undo', onClick });

    act(() => {
      result.current.toast?.action?.onClick();
    });

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
