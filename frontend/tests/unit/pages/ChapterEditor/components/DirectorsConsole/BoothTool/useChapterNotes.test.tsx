import { StrictMode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChapterNotes } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/useChapterNotes';
import { getAnnotations, saveAnnotation } from '@/store/annotations';

const server = vi.hoisted(() => ({ notes: [] as Array<{ id: string; segment_id: string; text: string }>, add: vi.fn() }));

vi.mock('@/api', () => ({
  api: {
    fetchChapterNotes: async () => [...server.notes],
    addChapterNote: (...args: unknown[]) => server.add(...args),
  },
}));

describe('useChapterNotes', () => {
  beforeEach(() => {
    localStorage.clear();
    server.notes = [];
    server.add = vi.fn(async (_chapterId: string, body: { segment_id: string; text: string }) => {
      const note = { id: `n${server.notes.length + 1}`, ...body };
      server.notes.push(note);
      return note;
    });
  });

  it('hands a browser note over once when the hook mounts twice', async () => {
    saveAnnotation('chap-1', 's1', 'Old browser note');

    const { result } = renderHook(() => useChapterNotes('chap-1'), { wrapper: StrictMode });

    await waitFor(() => expect(getAnnotations('chap-1')).toEqual([]));
    await waitFor(() => expect(result.current.notes.map((note) => note.text)).toEqual(['Old browser note']));
    expect(server.add).toHaveBeenCalledTimes(1);
  });
});
