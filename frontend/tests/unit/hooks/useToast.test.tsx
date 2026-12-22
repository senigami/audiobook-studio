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

  it('stacks toasts newest first, so a later toast never replaces an Undo still showing', () => {
    const { result } = renderHook(() => useToast());
    const undo = vi.fn();
    act(() => {
      result.current.showToast('Deleted Chapter 7', { label: 'Undo', onClick: undo });
      result.current.showToast("Couldn't delete Chapter 3", { label: 'Try again', onClick: vi.fn() }, { tone: 'error' });
    });
    expect(result.current.toasts.map(t => t.message)).toEqual(["Couldn't delete Chapter 3", 'Deleted Chapter 7']);
    expect(result.current.toasts[1].action?.onClick).toBe(undo);
  });

  it('an undo toast is still showing at 9 s, a plain one is gone by 4 s', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast());
    act(() => {
      result.current.showToast('Deleted A', { label: 'Undo', onClick: vi.fn() });
      result.current.showToast('Saved');
    });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(result.current.toasts.map(t => t.message)).toEqual(['Deleted A']);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current.toasts.map(t => t.message)).toEqual(['Deleted A']);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current.toasts).toEqual([]);
    vi.useRealTimers();
  });

  it('keeps at most three and each leaves on its own timer', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast());
    act(() => {
      result.current.showToast('one');
      result.current.showToast('two');
      result.current.showToast('three');
      result.current.showToast('four', { label: 'Try again', onClick: vi.fn() }, { tone: 'error' });
    });
    expect(result.current.toasts.map(t => t.message)).toEqual(['four', 'three', 'two']);
    act(() => { vi.advanceTimersByTime(4000); });
    expect(result.current.toasts.map(t => t.message)).toEqual(['four']);
    act(() => { result.current.dismissToast(result.current.toasts[0].id); });
    expect(result.current.toasts).toEqual([]);
    vi.useRealTimers();
  });
});
