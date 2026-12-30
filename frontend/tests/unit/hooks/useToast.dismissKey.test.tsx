import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useToast } from '@/hooks/useToast';

describe('useToast', () => {
  it('dismisses the toasts carrying a key and leaves the rest', () => {
    const { result } = renderHook(() => useToast());
    act(() => {
      result.current.showToast('Cue removed', undefined, { key: 'cue-undo:s1' });
      result.current.showToast('Saved');
    });
    act(() => result.current.dismissByKey('cue-undo:s1'));
    expect(result.current.toasts.map((toast) => toast.message)).toEqual(['Saved']);
  });
});
