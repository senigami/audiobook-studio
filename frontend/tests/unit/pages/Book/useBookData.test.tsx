import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { api } from '@/api';
import { useBookData } from '@/pages/Book';
import type { Chapter, Project, SpeakerProfile, TtsEngine } from '@/types';

vi.mock('@/api', () => ({
  api: {
    fetchProject: vi.fn(),
    fetchChapters: vi.fn(),
    fetchCharacters: vi.fn(),
    fetchProjectAudiobooks: vi.fn(),
    createChapter: vi.fn(),
    updateProject: vi.fn(),
    deleteChapter: vi.fn().mockResolvedValue(undefined),
  },
}));

const project: Project = {
  id: 'book-1',
  name: 'Book One',
  series: null,
  series_position: null,
  author: null,
  speaker_profile_name: null,
  cover_image_path: null,
  created_at: 1,
  updated_at: 1,
};

const chapter: Chapter = {
  id: 'chapter-1',
  project_id: 'book-1',
  title: 'Chapter 1',
  text_content: 'Chapter text',
  speaker_profile_name: null,
  sort_order: 0,
  audio_status: 'unprocessed',
  audio_file_path: null,
  text_last_modified: null,
  audio_generated_at: null,
  char_count: 250,
  word_count: 40,
  sent_count: 2,
  predicted_audio_length: 10,
  audio_length_seconds: 0,
};

const profiles: SpeakerProfile[] = [
  {
    name: 'Narrator',
    wav_count: 1,
    speed: 1,
    is_default: true,
    engine: 'xtts',
  },
];

const engines: TtsEngine[] = [
  {
    engine_id: 'xtts',
    display_name: 'XTTS',
    status: 'ready',
    verified: true,
    enabled: true,
    version: '1',
    local: true,
    cloud: false,
    network: false,
    languages: ['en'],
    capabilities: [],
    resource: {},
    author: '',
    homepage: '',
    settings_schema: {},
  },
];

describe('useBookData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchProject).mockResolvedValue(project);
    vi.mocked(api.fetchChapters).mockResolvedValue([chapter]);
    vi.mocked(api.fetchCharacters).mockResolvedValue([{ id: 'char-1', project_id: 'book-1', name: 'Alice', speaker_profile_name: null, default_emotion: null, color: '#fff' }]);
    vi.mocked(api.fetchProjectAudiobooks).mockResolvedValue([{ filename: 'book.mp3' }]);
    vi.mocked(api.updateProject).mockResolvedValue({ status: 'ok', project });
  });

  describe('overlapping reloads', () => {
    const deferred = () => {
      let resolve!: (chapters: Chapter[]) => void;
      let reject!: (error: Error) => void;
      const promise = new Promise<Chapter[]>((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    };
    const render = () => renderHook(
      ({ bookId, refreshTrigger }) => useBookData({ bookId, refreshTrigger, speakerProfiles: profiles, speakers: [], engines }),
      { initialProps: { bookId: 'book-1', refreshTrigger: 0 } },
    );

    it('keeps the newer answer when an older one arrives last', async () => {
      const { result, rerender } = render();
      await waitFor(() => expect(result.current.chapters).toHaveLength(1));
      const older = deferred();
      const newer = deferred();
      vi.mocked(api.fetchChapters).mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
      rerender({ bookId: 'book-1', refreshTrigger: 1 });
      rerender({ bookId: 'book-1', refreshTrigger: 2 });

      await act(async () => { newer.resolve([{ ...chapter, audio_status: 'unprocessed' }]); });
      await act(async () => { older.resolve([{ ...chapter, audio_status: 'processing' }]); });

      expect(result.current.chapters[0].audio_status).toBe('unprocessed');
    });

    it('still shows the older answer when the newer reload fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { result, rerender } = render();
      await waitFor(() => expect(result.current.chapters).toHaveLength(1));
      const older = deferred();
      const newer = deferred();
      vi.mocked(api.fetchChapters).mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
      rerender({ bookId: 'book-1', refreshTrigger: 1 });
      rerender({ bookId: 'book-1', refreshTrigger: 2 });

      await act(async () => { newer.reject(new Error('offline')); });
      await act(async () => { older.resolve([{ ...chapter, audio_status: 'done' }]); });

      expect(result.current.chapters[0].audio_status).toBe('done');
    });

    it('never shows the chapters of a book that was left', async () => {
      const oldBook = deferred();
      const newBook = deferred();
      vi.mocked(api.fetchChapters).mockReturnValueOnce(oldBook.promise).mockReturnValueOnce(newBook.promise);
      const { result, rerender } = render();
      rerender({ bookId: 'book-2', refreshTrigger: 0 });

      await act(async () => { oldBook.resolve([chapter]); });

      expect(result.current.chapters).toEqual([]);
      expect(result.current.loading).toBe(true);
      await act(async () => { newBook.resolve([{ ...chapter, id: 'chapter-2' }]); });
      expect(result.current.chapters[0].id).toBe('chapter-2');
    });
  });

  it('loads the book by itself once Studio answers', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      vi.mocked(api.fetchChapters).mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const { result } = renderHook(() => useBookData({ bookId: 'book-1', speakerProfiles: profiles, speakers: [], engines }));
      await act(async () => {});
      expect(result.current.loading).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(result.current.chapters).toEqual([chapter]);
      expect(result.current.loading).toBe(false);
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(api.fetchChapters).toHaveBeenCalledTimes(2);
    } finally {
      consoleErrorSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('still asks again after a failed reload when an older answer lands late', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { result, rerender } = renderHook(
        ({ refreshTrigger }) => useBookData({ bookId: 'book-1', refreshTrigger, speakerProfiles: profiles, speakers: [], engines }),
        { initialProps: { refreshTrigger: 0 } },
      );
      await act(async () => {});
      let answerOlder!: (chapters: Chapter[]) => void;
      vi.mocked(api.fetchChapters)
        .mockReturnValueOnce(new Promise((resolve) => { answerOlder = resolve; }))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValue([{ ...chapter, audio_status: 'done' }]);
      rerender({ refreshTrigger: 1 });
      rerender({ refreshTrigger: 2 });
      await act(async () => {});
      await act(async () => { answerOlder([{ ...chapter, audio_status: 'processing' }]); });
      expect(result.current.chapters[0].audio_status).toBe('processing');
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(result.current.chapters[0].audio_status).toBe('done');
    } finally {
      consoleErrorSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('stops asking for a deleted book, and after leaving', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const open = () => renderHook(() => useBookData({ bookId: 'book-1', speakerProfiles: profiles, speakers: [], engines }));
    try {
      vi.mocked(api.fetchProject).mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));
      const deleted = open();
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(api.fetchProject).toHaveBeenCalledTimes(1);
      expect(deleted.result.current.loading).toBe(false);
      deleted.unmount();

      vi.mocked(api.fetchProject).mockRejectedValue(new TypeError('Failed to fetch'));
      const left = open();
      await act(async () => {});
      left.unmount();
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(api.fetchProject).toHaveBeenCalledTimes(2);
    } finally {
      consoleErrorSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('hydrates book data from the existing project endpoints', async () => {
    const { result } = renderHook(() =>
      useBookData({
        bookId: 'book-1',
        speakerProfiles: profiles,
        speakers: [],
        settings: { default_speaker_profile: 'Narrator' } as any,
        engines,
      }),
    );

    expect(result.current.loading).toBe(true);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(api.fetchProject).toHaveBeenCalledWith('book-1');
    expect(api.fetchChapters).toHaveBeenCalledWith('book-1');
    expect(api.fetchCharacters).toHaveBeenCalledWith('book-1');
    expect(api.fetchProjectAudiobooks).toHaveBeenCalledWith('book-1');
    expect(result.current.project).toEqual(project);
    expect(result.current.chapters).toEqual([chapter]);
    expect(result.current.characters).toHaveLength(1);
    expect(result.current.availableAudiobooks).toEqual([{ filename: 'book.mp3' }]);
  });

  it('reloads when refreshTrigger changes', async () => {
    const { result, rerender } = renderHook(
      ({ refreshTrigger }) =>
        useBookData({
          bookId: 'book-1',
          speakerProfiles: profiles,
          speakers: [],
          settings: {},
          engines,
          refreshTrigger,
        }),
      { initialProps: { refreshTrigger: 0 } },
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    rerender({ refreshTrigger: 1 });

    await waitFor(() => {
      expect(api.fetchProject).toHaveBeenCalledTimes(2);
    });
  });

  it('uses the project voice before other fallbacks', async () => {
    vi.mocked(api.fetchProject).mockResolvedValue({ ...project, speaker_profile_name: 'Project Voice' });

    const { result } = renderHook(() =>
      useBookData({
        bookId: 'book-1',
        speakerProfiles: profiles,
        speakers: [],
        settings: { default_speaker_profile: 'Narrator' } as any,
        engines,
      }),
    );

    await waitFor(() => {
      expect(result.current.effectiveProjectVoice).toBe('Project Voice');
    });
  });

  it('uses settings before the profile fallback for the effective project voice', async () => {
    const { result } = renderHook(() =>
      useBookData({
        bookId: 'book-1',
        speakerProfiles: profiles,
        speakers: [],
        settings: { default_speaker_profile: 'Settings Voice' } as any,
        engines,
      }),
    );

    await waitFor(() => {
      expect(result.current.effectiveProjectVoice).toBe('Settings Voice');
    });
  });

  it('leaves the book voice unset when neither the project nor the settings name one', async () => {
    const { result } = renderHook(() =>
      useBookData({
        bookId: 'book-1',
        speakerProfiles: profiles,
        speakers: [],
        settings: {},
        engines,
      }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.effectiveProjectVoice).toBe('');
    expect(result.current.projectDefaultVoiceLabel).toBe('Default Speaker');
  });

  it('exposes derived runtime values and project actions', async () => {
    vi.mocked(api.fetchChapters).mockResolvedValue([
      { ...chapter, audio_status: 'done', audio_length_seconds: 30, char_count: 100 },
      { ...chapter, id: 'chapter-2', title: 'Chapter 2', audio_status: 'unprocessed', audio_length_seconds: 0, char_count: 200 },
    ]);
    vi.mocked(api.createChapter).mockResolvedValue({ status: 'ok', chapter });

    const { result } = renderHook(() =>
      useBookData({
        bookId: 'book-1',
        speakerProfiles: profiles,
        speakers: [],
        settings: {},
        engines: [{ ...engines[0], calibrated_cps: 20 }],
      }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.totalRuntime).toBe(30);
    expect(result.current.totalPredicted).toBe(40);
    expect(result.current.hasUnrendered).toBe(true);
    await result.current.actions.handleCreateChapter('New chapter', 'Text', null, 2);
    expect(api.createChapter).toHaveBeenCalledWith('book-1', {
      title: 'New chapter',
      text_content: 'Text',
      sort_order: 2,
      file: undefined,
    });
  });

  it('updates the project default voice through the shared book action', async () => {
    const { result } = renderHook(() =>
      useBookData({
        bookId: 'book-1',
        speakerProfiles: profiles,
        speakers: [],
        settings: {},
        engines,
      }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await act(async () => {
      await result.current.actions.handleProjectVoiceChange('Narrator');
    });

    expect(api.updateProject).toHaveBeenCalledWith('book-1', {
      speaker_profile_name: 'Narrator',
    });
    expect(result.current.selectedVoice).toBe('Narrator');
  });

  it('leaves a chapter in its delete-undo window out of the list and the runtime total', async () => {
    const rendered: Chapter = { ...chapter, id: 'chapter-2', title: 'Chapter 2', audio_status: 'done', audio_length_seconds: 120 };
    const other: Chapter = { ...chapter, id: 'chapter-3', title: 'Chapter 3', audio_status: 'done', audio_length_seconds: 30 };
    vi.mocked(api.fetchChapters).mockResolvedValue([rendered, other]);
    const { result } = renderHook(() =>
      useBookData({ bookId: 'book-1', speakerProfiles: profiles, speakers: [], settings: {}, engines }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.totalRuntime).toBe(150);

    act(() => { void result.current.actions.handleDeleteChapter('chapter-2', 'Chapter 2'); });

    expect(result.current.chapters.map((c) => c.id)).toEqual(['chapter-3']);
    expect(result.current.totalRuntime).toBe(30);
  });
});
