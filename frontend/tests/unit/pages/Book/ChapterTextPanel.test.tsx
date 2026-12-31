import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { ChapterTextPanel, type ChapterEditorHandle } from '@/pages/Book/components/ChapterTextPanel';
import type { Chapter } from '@/types';
import { APP_TOAST_EVENT } from '@/utils/toast';

vi.mock('@/api', () => ({
  api: {
    fetchChapter: vi.fn(),
    updateChapter: vi.fn(),
    previewSourceTextResync: vi.fn(),
    addProcessingQueue: vi.fn(),
    fetchSegments: vi.fn(),
  },
}));

vi.mock('framer-motion', async () => {
  const actual = await vi.importActual<typeof import('framer-motion')>('framer-motion');
  return {
    ...actual,
    motion: {
      ...actual.motion,
      div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
    },
  };
});

const draftChapter: Chapter = {
  id: 'chapter-draft',
  project_id: 'book-1',
  title: 'Draft Chapter',
  text_content: 'Original draft text',
  text_revision: 'rev-0',
  speaker_profile_name: null,
  sort_order: 0,
  audio_status: 'unprocessed',
  audio_file_path: null,
  text_last_modified: null,
  audio_generated_at: null,
  char_count: 19,
  word_count: 3,
  sent_count: 1,
  predicted_audio_length: 3,
  audio_length_seconds: 0,
  total_segments_count: 1,
  done_segments_count: 0,
};

const producedChapter: Chapter = {
  ...draftChapter,
  id: 'chapter-rendered',
  title: 'Rendered Chapter',
  audio_status: 'done',
  has_wav: true,
  text_content: 'Original rendered text',
};

describe('ChapterTextPanel', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(api.fetchChapter).mockImplementation(async (chapterId) => (
      chapterId === producedChapter.id ? producedChapter : draftChapter
    ));
    vi.mocked(api.updateChapter).mockImplementation(async (chapterId, data) => ({
      status: 'ok',
      chapter: {
        ...(chapterId === producedChapter.id ? producedChapter : draftChapter),
        text_content: data.text_content ?? '',
      },
    }));
    vi.mocked(api.previewSourceTextResync).mockResolvedValue({
      total_segments_before: 2,
      total_segments_after: 3,
      preserved_assignments_count: 1,
      lost_assignments_count: 0,
      affected_character_names: [],
      is_destructive: false,
    });
    vi.mocked(api.addProcessingQueue).mockResolvedValue({ status: 'ok' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['locks the text', 19, true, /You can edit once the chapter loads/],
    ['still takes typing in a blank chapter', 0, false, /your text saves once it answers/],
  ])('says it is waiting while Studio is down and %s', async (_name, charCount, readOnly, message) => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const chapter = { ...draftChapter, char_count: charCount, text_content: charCount ? 'Original draft text' : '' };
    vi.mocked(api.fetchChapter).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(chapter);
    render(<ChapterTextPanel chapter={chapter} variant="immediate" />);
    await act(async () => {});
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText<HTMLTextAreaElement>('Chapter manuscript text').readOnly).toBe(readOnly);

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(screen.getByLabelText<HTMLTextAreaElement>('Chapter manuscript text').readOnly).toBe(false);
    consoleErrorSpy.mockRestore();
  });

  it('autosaves draft and ready chapter text after the debounce', async () => {
    vi.useFakeTimers();
    const onSaved = vi.fn();
    render(<ChapterTextPanel chapter={draftChapter} onSaved={onSaved} />);

    await act(async () => {});
    expect(api.fetchChapter).toHaveBeenCalledWith('chapter-draft', 'book-1');
    expect(screen.getByText('Analysis')).toBeInTheDocument();
    expect(screen.getByText('Chars')).toBeInTheDocument();
    expect(screen.getByText('Words')).toBeInTheDocument();
    expect(screen.getByText('Sentences')).toBeInTheDocument();
    expect(screen.getByText('Segments')).toBeInTheDocument();
    expect(screen.getByText('3s')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), {
      target: { value: 'Updated draft text' },
    });

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(api.updateChapter).toHaveBeenCalledWith('chapter-draft', {
      text_content: 'Updated draft text',
      base_revision: 'rev-0',
    });
    expect(onSaved).toHaveBeenCalled();
    expect(screen.getByText(/autosaved/i)).toBeInTheDocument();
  });

  it('locks produced chapters until explicitly unlocked and previews resync before commit', async () => {
    render(<ChapterTextPanel chapter={producedChapter} />);

    await waitFor(() => {
      expect(screen.getByText('Original rendered text')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Chapter manuscript text')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Editing re-analyzes this chapter');

    fireEvent.click(screen.getByRole('button', { name: 'Edit anyway' }));
    fireEvent.change(await screen.findByLabelText('Chapter manuscript text'), {
      target: { value: 'Updated rendered text' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Commit changes' }));

    await waitFor(() => {
      expect(api.previewSourceTextResync).toHaveBeenCalledWith('chapter-rendered', 'Updated rendered text');
    });
    expect(await screen.findByRole('dialog', { name: 'Commit These Changes?' })).toBeInTheDocument();
  });

  it('reports dirty via onDirtyChange while a produced chapter has an uncommitted edit, and clears it on commit', async () => {
    const onDirtyChange = vi.fn();
    render(<ChapterTextPanel chapter={producedChapter} onDirtyChange={onDirtyChange} />);

    await waitFor(() => {
      expect(screen.getByText('Original rendered text')).toBeInTheDocument();
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit anyway' }));

    fireEvent.change(await screen.findByLabelText('Chapter manuscript text'), {
      target: { value: 'Updated rendered text' },
    });
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Commit changes' }));
    await waitFor(() => {
      expect(api.previewSourceTextResync).toHaveBeenCalled();
    });
    const dialog = await screen.findByRole('dialog', { name: 'Commit These Changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Commit and Queue' }));

    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    });
  });

  it('reports dirty while a draft edit is refused as a conflict, so leaving is guarded', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.updateChapter).mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }));
    const onDirtyChange = vi.fn();
    render(<ChapterTextPanel chapter={draftChapter} onDirtyChange={onDirtyChange} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), {
      target: { value: 'Edit the server refused' },
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByText('Not saved: changed elsewhere')).toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  async function openResyncDialog() {
    render(<ChapterTextPanel chapter={producedChapter} />);
    await waitFor(() => {
      expect(screen.getByText('Original rendered text')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit anyway' }));
    fireEvent.change(await screen.findByLabelText('Chapter manuscript text'), {
      target: { value: 'Updated rendered text' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Commit changes' }));
    return screen.findByRole('dialog', { name: 'Commit These Changes?' });
  }

  it('Commit and Queue saves the text, then queues the chapter without force so only changed lines render (#424)', async () => {
    const dialog = await openResyncDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Commit and Queue' }));

    await waitFor(() => {
      expect(api.addProcessingQueue).toHaveBeenCalledTimes(1);
    });
    expect(api.updateChapter).toHaveBeenCalledWith('chapter-rendered', { text_content: 'Updated rendered text', base_revision: 'rev-0' });
    expect(api.addProcessingQueue).toHaveBeenCalledWith('book-1', 'chapter-rendered', 0, undefined, false);
    expect(vi.mocked(api.updateChapter).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(api.addProcessingQueue).mock.invocationCallOrder[0]);
  });

  it('Commit Only saves the text without queueing a render (#424)', async () => {
    const dialog = await openResyncDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Commit Only' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Commit These Changes?' })).not.toBeInTheDocument();
    });
    expect(api.updateChapter).toHaveBeenCalledWith('chapter-rendered', { text_content: 'Updated rendered text', base_revision: 'rev-0' });
    expect(api.addProcessingQueue).toHaveBeenCalledTimes(0);
  });

  it('discards an in-flight produced-chapter edit back to the original text and re-locks', async () => {
    render(<ChapterTextPanel chapter={producedChapter} />);

    await waitFor(() => {
      expect(screen.getByText('Original rendered text')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit anyway' }));
    fireEvent.change(await screen.findByLabelText('Chapter manuscript text'), {
      target: { value: 'Updated rendered text' },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));

    // Discard re-locks the gated variant, matching the pre-edit read-only view.
    expect(screen.queryByLabelText('Chapter manuscript text')).not.toBeInTheDocument();
    expect(screen.getByText('Original rendered text')).toBeInTheDocument();
  });

  it('disables Discard and Commit Changes while there are no uncommitted changes', async () => {
    render(<ChapterTextPanel chapter={producedChapter} />);

    await waitFor(() => {
      expect(screen.getByText('Original rendered text')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit anyway' }));

    expect(await screen.findByRole('button', { name: 'Discard' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Commit changes' })).toBeDisabled();
  });

  it('Write mode (variant="immediate") skips the Edit Text/Edit Anyway click-through for a produced chapter', async () => {
    render(<ChapterTextPanel chapter={producedChapter} variant="immediate" />);

    await waitFor(() => {
      expect(screen.getByLabelText('Chapter manuscript text')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Edit text' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Chapter manuscript text')).not.toBeDisabled());
    expect(screen.queryByText(/Editing the full source/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), {
      target: { value: 'Updated rendered text' },
    });
    expect(await screen.findByText(/Editing the full source\. Committing re-syncs voice assignments/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Commit changes' }));

    await waitFor(() => {
      expect(api.previewSourceTextResync).toHaveBeenCalledWith('chapter-rendered', 'Updated rendered text');
    });
  });

  it('never reports dirty for a draft chapter (autosave, not the commit flow, owns those edits)', async () => {
    vi.useFakeTimers();
    const onDirtyChange = vi.fn();
    render(<ChapterTextPanel chapter={draftChapter} onDirtyChange={onDirtyChange} />);

    await act(async () => {});
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), {
      target: { value: 'Updated draft text' },
    });

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  describe('Write mode lock (gated variant)', () => {
    const readyChapter: Chapter = { ...draftChapter, id: 'chapter-ready', char_count: 19, total_segments_count: 2 };
    const castChapter: Chapter = { ...draftChapter, id: 'chapter-cast', audio_status: 'processing', done_segments_count: 1, total_segments_count: 2 };

    it.each([
      ['Draft', draftChapter],
      ['Ready', readyChapter],
    ])('%s chapters open editable with no lock', async (_label, chapter) => {
      vi.mocked(api.fetchChapter).mockResolvedValue(chapter);
      render(<ChapterTextPanel chapter={chapter} variant="gated" />);
      expect(await screen.findByLabelText('Chapter manuscript text')).toBeInTheDocument();
      expect(screen.queryByTestId('write-lock')).not.toBeInTheDocument();
    });

    it.each([
      ['Cast', castChapter],
      ['Rendered', producedChapter],
    ])('%s chapters open read-only; Edit Text warns that assignments may be lost before unlocking', async (_label, chapter) => {
      vi.mocked(api.fetchChapter).mockResolvedValue(chapter);
      render(<ChapterTextPanel chapter={chapter} variant="gated" />);
      const lock = await screen.findByTestId('write-lock');
      expect(screen.queryByLabelText('Chapter manuscript text')).not.toBeInTheDocument();

      fireEvent.click(lock);
      expect(await screen.findByRole('alert')).toHaveTextContent('Voice assignments are matched best-effort');
      expect(screen.queryByLabelText('Chapter manuscript text')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Edit anyway' }));
      expect(await screen.findByLabelText('Chapter manuscript text')).toBeInTheDocument();
    });
  });
});

// Write's Play saves through the panel's save(); a plain button stands in for it.
describe('ChapterTextPanel save for Play', () => {
  const typed = 'Updated draft text';
  const answer = (lost: number) => ({
    total_segments_before: 2, total_segments_after: 2, preserved_assignments_count: 0,
    lost_assignments_count: lost, affected_character_names: [], is_destructive: lost > 0,
  });
  const PlayStandIn = ({ save }: ChapterEditorHandle) => <button type="button" onClick={() => void save()}>Play it</button>;
  const sent = () => vi.mocked(api.updateChapter).mock.calls.map(([, data]) => data);

  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(api.fetchChapter).mockResolvedValue(draftChapter);
    vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => ({
      status: 'ok', chapter: { ...draftChapter, text_content: data.text_content ?? '', text_revision: 'rev-1' },
    }));
    vi.mocked(api.previewSourceTextResync).mockResolvedValue(answer(1));
    vi.mocked(api.fetchSegments).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function typeAndPlay(value = typed, chapter = draftChapter) {
    const view = render(<ChapterTextPanel chapter={chapter} variant="immediate" EditorAside={PlayStandIn} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), { target: { value } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play it' })); });
    return view;
  }

  const closeTab = () => act(async () => { window.dispatchEvent(new Event('pagehide')); });

  it('saves the edit when the screen is left with the dialog open', async () => {
    const view = await typeAndPlay();
    expect(screen.getByRole('button', { name: 'Commit and Play' })).toBeInTheDocument();
    view.unmount();
    await act(async () => {});

    expect(sent()).toEqual([{ text_content: typed, base_revision: 'rev-0' }]);
  });

  it('saves the edit when the tab is closed with the dialog open', async () => {
    const view = await typeAndPlay();
    await closeTab();
    view.unmount();
    await act(async () => {});

    expect(sent()).toEqual([{ text_content: typed, base_revision: 'rev-0' }]);
    expect(vi.mocked(api.updateChapter).mock.calls[0][2]).toEqual({ keepalive: true });
  });

  it.each(['left', 'closed'])('saves the edit of a chapter with audio when it is %s with the dialog open', async (how) => {
    const rendered: Chapter = { ...draftChapter, audio_status: 'done', has_wav: true, audio_generated_at: 5 };
    vi.mocked(api.fetchChapter).mockResolvedValue(rendered);
    const view = await typeAndPlay(typed, rendered);
    expect(screen.getByRole('button', { name: 'Commit and Play' })).toBeInTheDocument();
    if (how === 'closed') await closeTab();
    view.unmount();
    await act(async () => {});

    expect(sent()).toEqual([{ text_content: typed, base_revision: 'rev-0' }]);
  });

  describe('when leaving drops a character', () => {
    type Segments = Awaited<ReturnType<typeof api.fetchSegments>>;
    const line = (id: string, text_content: string, character_name?: string) => (
      { id, text_content, character_id: character_name && 'c1', character_name }
    );
    // The stand-in server: a landed save replaces the voiced line, so its id goes.
    let stored: { text: string; lines: Segments };
    const land = (text: string, lost = 1) => {
      stored.text = text;
      if (lost) stored.lines = [line('s1', 'One.'), line('s3', 'The bell sang.')] as Segments;
      return { status: 'ok', chapter: { ...draftChapter, text_content: text, text_revision: 'rev-1' }, lost_assignments_count: lost };
    };
    const toasts: { message: string; detail?: string }[] = [];
    const listen = (event: Event) => { toasts.push((event as CustomEvent).detail); };

    beforeEach(() => {
      toasts.length = 0;
      window.localStorage.clear();
      stored = { text: 'Original draft text', lines: [line('s1', 'One.'), line('s2', 'The bell rang.', 'Mira')] as Segments };
      vi.mocked(api.fetchSegments).mockImplementation(async () => stored.lines);
      vi.mocked(api.fetchChapter).mockImplementation(async () => ({ ...draftChapter, text_content: stored.text }));
      vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => land(data.text_content ?? ''));
      window.addEventListener(APP_TOAST_EVENT, listen);
    });
    afterEach(() => window.removeEventListener(APP_TOAST_EVENT, listen));

    const told = expect.objectContaining({
      message: 'Saved your words in Draft Chapter. 1 line lost its character.',
      detail: 'Set it again in Cast. Mira: “The bell rang.”',
    });

    it('says so after leaving with the dialog open', async () => {
      const view = await typeAndPlay();
      view.unmount();
      await act(async () => {});
      expect(toasts).toEqual([told]);
    });

    const reopen = async () => {
      const view = render(<ChapterTextPanel chapter={draftChapter} variant="immediate" />);
      await act(async () => {});
      view.unmount();
    };
    // A closed tab never hears back, whatever the server did with the save.
    const closeWhile = async (serverDoes: (text: string) => void) => {
      vi.mocked(api.updateChapter).mockImplementationOnce((_id, data) => {
        serverDoes(data.text_content ?? '');
        return new Promise(() => undefined);
      });
      const view = await typeAndPlay();
      await closeTab();
      view.unmount();
      await act(async () => {});
      expect(toasts).toEqual([]);
    };

    it('goes by the save, not by a check that is late or wrong', async () => {
      let finish: (value: ReturnType<typeof answer>) => void = () => undefined;
      vi.mocked(api.previewSourceTextResync).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
      const view = await typeAndPlay();
      view.unmount();
      await act(async () => finish(answer(0)));
      expect(sent()).toHaveLength(1);
      expect(toasts).toEqual([told]);
    });

    it.each(['answered', 'on its way'])('says so once, when the chapter opens again, after the tab was closed with the check %s', async (check) => {
      if (check === 'on its way') vi.mocked(api.previewSourceTextResync).mockReturnValue(new Promise(() => undefined));
      await closeWhile(land);
      await reopen();
      expect(toasts).toEqual([told]);
      await reopen();
      expect(toasts).toHaveLength(1);
    });

    it('offers the words, and claims no lost character, when the closing save was refused', async () => {
      await closeWhile(() => { stored.text = 'Changed elsewhere'; });
      await reopen();
      expect(toasts).toEqual([expect.objectContaining({ message: 'Your unsaved words are back.' })]);
    });

    it('claims no save when the reopened text is not the text it sent', async () => {
      await closeWhile((text) => { land(text); stored.text = 'Edited again elsewhere'; });
      await reopen();
      expect(toasts).toContainEqual(expect.objectContaining({ message: '1 line in Draft Chapter lost its character.' }));
      expect(toasts).not.toContainEqual(told);
    });

    it('says nothing when the page hears that the closing save was refused', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.mocked(api.updateChapter).mockRejectedValueOnce(new Error('offline'));
      await typeAndPlay();
      await closeTab();
      expect(window.localStorage.getItem('studio-lost-character:chapter-draft')).toBeNull();
      expect(toasts).toEqual([]);
    });

    it('says nothing when the save kept every character, though the check expected a loss', async () => {
      vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => land(data.text_content ?? '', 0));
      (await typeAndPlay()).unmount();
      await act(async () => {});
      expect(sent()).toHaveLength(1);
      expect(toasts).toEqual([]);
    });

    it('says nothing after Commit and Play', async () => {
      const view = await typeAndPlay();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Commit and Play' })); });
      view.unmount();
      await act(async () => {});
      expect(sent()).toHaveLength(1);
      expect(toasts).toEqual([]);
    });
  });

  it('checks the newest text when typing goes on during the check', async () => {
    let finish: (value: ReturnType<typeof answer>) => void = () => undefined;
    vi.mocked(api.previewSourceTextResync)
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValue(answer(1));
    await typeAndPlay();
    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), { target: { value: `${typed} and more` } });
    await act(async () => finish(answer(0)));

    expect(vi.mocked(api.previewSourceTextResync).mock.calls.at(-1)?.[1]).toBe(`${typed} and more`);
    expect(screen.getByRole('button', { name: 'Commit and Play' })).toBeInTheDocument();
    expect(sent()).toEqual([]);
  });

  it('saves once when the screen is left before the preview answers', async () => {
    let finish: (value: ReturnType<typeof answer>) => void = () => undefined;
    vi.mocked(api.previewSourceTextResync).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const view = await typeAndPlay();
    view.unmount();
    await act(async () => finish(answer(1)));

    expect(sent()).toEqual([{ text_content: typed, base_revision: 'rev-0' }]);
  });

  it('does not save again on leaving after Play saved', async () => {
    const view = await typeAndPlay();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Commit and Play' })); });
    await closeTab();
    view.unmount();
    await act(async () => {});

    expect(sent()).toHaveLength(1);
  });

  it('does not autosave typing while Play checks what would change', async () => {
    vi.useFakeTimers();
    let finish: (value: ReturnType<typeof answer>) => void = () => undefined;
    vi.mocked(api.previewSourceTextResync).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await typeAndPlay();
    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), { target: { value: `${typed} and more` } });
    await act(async () => { vi.advanceTimersByTime(1600); });
    expect(sent()).toEqual([]);

    await act(async () => finish(answer(1)));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Commit and Play' })); });
    expect(sent()).toEqual([{ text_content: `${typed} and more`, base_revision: 'rev-0' }]);
  });

  it('does not save after Cancel, not even on leaving, and shows the words again on coming back', async () => {
    vi.useFakeTimers();
    const view = await typeAndPlay();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(sent()).toEqual([]);
    window.dispatchEvent(new Event('pagehide'));
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(sent()).toEqual([]);

    render(<ChapterTextPanel chapter={draftChapter} variant="immediate" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByLabelText('Chapter manuscript text')).toHaveValue(typed);
    expect(sent()).toEqual([]);
  });

  it('autosaves again after a Play save that failed', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(api.previewSourceTextResync).mockResolvedValue(answer(0));
    vi.mocked(api.updateChapter).mockRejectedValueOnce(new Error('offline'));
    await typeAndPlay();
    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), { target: { value: `${typed} and more` } });
    await act(async () => { vi.advanceTimersByTime(1600); });

    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toEqual({ text_content: `${typed} and more`, base_revision: 'rev-0' });
  });

  it('holds autosave while Play is saving, then saves the newer text', async () => {
    vi.useFakeTimers();
    vi.mocked(api.previewSourceTextResync).mockResolvedValue(answer(0));
    let finish: () => void = () => undefined;
    vi.mocked(api.updateChapter).mockImplementationOnce((_id, data) => new Promise((resolve) => {
      finish = () => resolve({ status: 'ok', chapter: { ...draftChapter, text_content: data.text_content ?? '', text_revision: 'rev-1' } });
    }));
    await typeAndPlay();
    fireEvent.change(screen.getByLabelText('Chapter manuscript text'), { target: { value: `${typed} and more` } });
    await act(async () => { vi.advanceTimersByTime(1600); });
    expect(sent()).toHaveLength(1);

    await act(async () => finish());
    await act(async () => { vi.advanceTimersByTime(1600); });
    expect(sent()[1]).toEqual({ text_content: `${typed} and more`, base_revision: 'rev-1' });
    expect(sent()).toHaveLength(2);
  });
});


describe('ChapterTextPanel while the chapter loads', () => {
  const blank = { id: 'chapter-blank', project_id: 'book-1', title: 'New', text_content: '', char_count: 0, audio_status: 'unprocessed' } as never;

  it('takes typing into a blank chapter at once and keeps it when the load lands', async () => {
    let land: (chapter: never) => void = () => {};
    vi.mocked(api.fetchChapter).mockReturnValue(new Promise((resolve) => { land = resolve; }));
    render(<ChapterTextPanel chapter={blank} variant="immediate" />);
    const box = screen.getByLabelText('Chapter manuscript text');

    expect(box).toHaveFocus();
    expect(box).not.toHaveAttribute('readonly');
    expect(box).toBeEnabled();
    fireEvent.change(box, { target: { value: 'The night train was late' } });
    await act(async () => { land(blank); });

    expect(box).toHaveValue('The night train was late');
  });

  it('keeps a written chapter focusable while it loads', () => {
    vi.mocked(api.fetchChapter).mockReturnValue(new Promise(() => {}));
    render(<ChapterTextPanel chapter={{ ...(blank as object), id: 'c2', char_count: 4, text_content: 'Text' } as never} variant="immediate" />);
    const box = screen.getByLabelText('Chapter manuscript text');

    expect(box).toHaveAttribute('readonly');
    expect(box).toBeEnabled();
  });
});

describe('ChapterTextPanel on a chapter whose error is lifted', () => {
  it('stops saying Render error without a reload', async () => {
    const failed = { id: 'c-err', project_id: 'book-1', title: 'Rain', text_content: 'Text', char_count: 4, audio_status: 'error' } as never;
    vi.mocked(api.fetchChapter).mockResolvedValue(failed);
    const { rerender } = render(<ChapterTextPanel chapter={failed} variant="immediate" />);
    expect(await screen.findByText('Render error')).toBeInTheDocument();

    const lifted = { ...(failed as object), audio_status: 'unprocessed', done_segments_count: 1, total_segments_count: 1 } as never;
    vi.mocked(api.fetchChapter).mockResolvedValue(lifted);
    rerender(<ChapterTextPanel chapter={failed} variant="immediate" updateTick={1} />);

    await waitFor(() => expect(screen.queryByText('Render error')).not.toBeInTheDocument());
  });
});
