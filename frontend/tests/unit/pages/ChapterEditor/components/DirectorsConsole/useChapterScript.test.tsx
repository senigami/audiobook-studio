import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterScript } from '@/pages/ChapterEditor/components/DirectorsConsole/useChapterScript';
import { leftSaving } from '@/utils/paintsLeftSaving';

vi.mock('@/api', () => ({ api: { fetchScriptView: vi.fn().mockResolvedValue({ spans: [] }) } }));

describe('useChapterScript with Cast paints still saving', () => {
  it('reads the chapter once they are saved', async () => {
    let done!: () => void;
    leftSaving('c9', new Promise<void>((resolve) => { done = resolve; }));
    const { result } = renderHook(() => useChapterScript('c9'));
    await act(async () => {});
    expect(api.fetchScriptView).not.toHaveBeenCalled();
    await act(async () => { done(); });
    expect(result.current.script).toEqual({ spans: [] });
  });
});
