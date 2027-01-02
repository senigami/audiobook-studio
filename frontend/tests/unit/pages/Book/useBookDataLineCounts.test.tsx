import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useBookData } from '@/pages/Book/useBookData';
import type { Chapter, Project } from '@/types';

const chapter = (id: string, done: number): Chapter => ({
  id,
  project_id: 'book-1',
  title: id,
  text_content: '',
  speaker_profile_name: null,
  sort_order: 0,
  audio_status: 'processing',
  audio_file_path: null,
  text_last_modified: null,
  audio_generated_at: null,
  char_count: 100,
  word_count: 20,
  sent_count: 4,
  predicted_audio_length: 10,
  audio_length_seconds: 0,
  total_segments_count: 4,
  done_segments_count: done,
});

const countsOf = (chapters: Chapter[]) => chapters.map((c) => `${c.id}:${c.done_segments_count}/${c.total_segments_count}`);

describe('useBookData line counts during a render (#770)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, 'fetchProject').mockResolvedValue({ id: 'book-1', name: 'Book' } as Project);
    vi.spyOn(api, 'fetchCharacters').mockResolvedValue([]);
    vi.spyOn(api, 'fetchProjectAudiobooks').mockResolvedValue([]);
    vi.spyOn(api, 'fetchChapters').mockResolvedValue([chapter('ch-1', 1), chapter('ch-2', 0)]);
  });

  const mount = () => renderHook(
    (props: { segmentUpdate?: { chapterId: string; tick: number } }) => useBookData({
      bookId: 'book-1',
      speakerProfiles: [],
      speakers: [],
      segmentUpdate: props.segmentUpdate,
    }),
    { initialProps: {} },
  );

  it('refreshes one chapter\'s finished-line counts when one of its lines changes', async () => {
    const fetchChapter = vi.spyOn(api, 'fetchChapter').mockResolvedValue({ ...chapter('ch-1', 3), title: 'ignored' });
    const { result, rerender } = mount();
    await waitFor(() => expect(countsOf(result.current.chapters)).toEqual(['ch-1:1/4', 'ch-2:0/4']));

    rerender({ segmentUpdate: { chapterId: 'ch-1', tick: 1 } });

    await waitFor(() => expect(countsOf(result.current.chapters)).toEqual(['ch-1:3/4', 'ch-2:0/4']));
    expect(fetchChapter).toHaveBeenCalledWith('ch-1', 'book-1');
    // Only the counts move; the rest of the row waits for the reload at job end.
    expect(result.current.chapters[0].title).toBe('ch-1');
    expect(api.fetchChapters).toHaveBeenCalledTimes(1);
  });

  it('asks once more, not once per line, when lines finish while a refresh is in flight', async () => {
    let finishFirst: (value: Chapter) => void = () => undefined;
    const fetchChapter = vi.spyOn(api, 'fetchChapter')
      .mockImplementationOnce(() => new Promise<Chapter>((resolve) => { finishFirst = resolve; }))
      .mockResolvedValue(chapter('ch-1', 4));
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.chapters).toHaveLength(2));

    rerender({ segmentUpdate: { chapterId: 'ch-1', tick: 1 } });
    rerender({ segmentUpdate: { chapterId: 'ch-1', tick: 2 } });
    rerender({ segmentUpdate: { chapterId: 'ch-1', tick: 3 } });
    expect(fetchChapter).toHaveBeenCalledTimes(1);

    await act(async () => { finishFirst(chapter('ch-1', 2)); });

    await waitFor(() => expect(countsOf(result.current.chapters)[0]).toBe('ch-1:4/4'));
    expect(fetchChapter).toHaveBeenCalledTimes(2);
  });

  it('ignores a line change in a chapter of another book', async () => {
    const fetchChapter = vi.spyOn(api, 'fetchChapter').mockResolvedValue(chapter('other', 4));
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.chapters).toHaveLength(2));

    rerender({ segmentUpdate: { chapterId: 'other', tick: 1 } });

    expect(fetchChapter).not.toHaveBeenCalled();
  });
});
