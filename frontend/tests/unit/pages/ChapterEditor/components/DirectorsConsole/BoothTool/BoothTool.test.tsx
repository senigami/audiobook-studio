import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { BoothTool } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool';
import { resetLineFlagsForTests } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/LineFlags';
import { getSnapshot, reportTime, resetPlayerBusForTests, notifyEnded } from '@/store/playerBus';
import { getAnnotations, saveAnnotation } from '@/store/annotations';
import type { ScriptSpan, ScriptViewResponse } from '@/types';
import type { ChapterNote } from '@/api';
import { APP_TOAST_EVENT, TOAST_UNDO_MS, type ToastAction } from '@/utils/toast';

const BoothToolBody = BoothTool.component;

// Boundaries only: the network (api) and the book context provider. The
// player bus, pins store and notes hook run for real.
let mockFetchScriptView = vi.fn();
const mockGenerateSegments = vi.fn().mockResolvedValue({ status: 'ok' });
// Stands in for Studio's notes routes: what was added is what is listed.
let serverNotes: ChapterNote[] = [];
const notesApi = {
  fetchChapterNotes: vi.fn(),
  addChapterNote: vi.fn(),
  deleteChapterNote: vi.fn(),
  rerenderChapterNote: vi.fn(),
};
function resetNotesApi() {
  serverNotes = [];
  notesApi.fetchChapterNotes = vi.fn(async () => serverNotes.map((item) => ({ ...item })));
  notesApi.addChapterNote = vi.fn(async (chapterId: string, body: { segment_id: string; text: string; position_seconds: number | null }) => {
    const added: ChapterNote = {
      id: `n${serverNotes.length + 1}`, chapter_id: chapterId, created_at: 1, rerender_job_id: null, rerender_requested_at: null, ...body,
    };
    serverNotes.push(added);
    return added;
  });
  notesApi.deleteChapterNote = vi.fn(async (_chapterId: string, noteId: string) => {
    serverNotes = serverNotes.filter((item) => item.id !== noteId);
  });
  notesApi.rerenderChapterNote = vi.fn(async (_chapterId: string, noteId: string) => {
    const found = serverNotes.find((item) => item.id === noteId)!;
    found.rerender_job_id = 'job-1';
    found.rerender_requested_at = 2;
    return found;
  });
}
vi.mock('@/api', () => ({
  api: {
    get fetchScriptView() {
      return mockFetchScriptView;
    },
    get generateSegments() {
      return mockGenerateSegments;
    },
    fetchChapterNotes: (...args: unknown[]) => notesApi.fetchChapterNotes(...args),
    addChapterNote: (...args: unknown[]) => notesApi.addChapterNote(...args),
    deleteChapterNote: (...args: unknown[]) => notesApi.deleteChapterNote(...args),
    rerenderChapterNote: (...args: unknown[]) => notesApi.rerenderChapterNote(...args),
  },
}));

let mockChapters: any[] = [];
const mockCharacters = [
  { id: 'marcus', project_id: 'proj-123', name: 'Marcus', speaker_profile_name: 'Marcus Reed', default_emotion: null, color: '#7f77dd', chapter_id: null },
];
vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: () => ({
    bookId: 'proj-123',
    get chapters() {
      return mockChapters;
    },
    characters: mockCharacters,
  }),
}));

function span(id: string, text: string, extra: Partial<ScriptSpan> = {}): ScriptSpan {
  return {
    id, order_index: 0, text, sanitized_text: text, character_id: null, speaker_profile_name: null, status: 'done',
    audio_file_path: null, audio_generated_at: null, char_count: text.length, sanitized_char_count: text.length, ...extra,
  };
}

// s1 and s3 are 12 characters each; the stage direction between them has no
// audio. Counting it would put 55% of the render on the stage direction.
const SCRIPT: ScriptViewResponse = {
  chapter_id: 'chap-1',
  base_revision_id: 'r1',
  paragraphs: [
    { id: 'p1', span_ids: ['s1', 'stage'] },
    { id: 'p2', span_ids: ['s3'] },
  ],
  spans: [
    span('s1', 'Hello there.'),
    span('stage', 'She turns.', { performance_data: { kind: 'stage_direction', rendering: {} } }),
    span('s3', 'Goodbye now.', { character_id: 'marcus' }),
  ],
  render_batches: [],
  audio_groups: [],
};

const AUDIO_URL = '/api/projects/proj-123/chapters/chap-1/assets/audio?filename=chap1.wav';

function renderListen() {
  return render(
    <MemoryRouter initialEntries={['/book/proj-123/chapter/chap-1']}>
      <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<BoothToolBody />} /></Routes>
    </MemoryRouter>,
  );
}

// The text shows on the commit that loads the script; the effect that puts
// the first track on the player bus runs after it. RTL's findBy only drains
// one tick, and a busy runner can run React's effect task later than that,
// so a test that touches the bus straight away raced the load (#555). Wait
// for the track itself.
async function renderListenLoaded() {
  const view = renderListen();
  await screen.findByText('Hello there.');
  await waitFor(() => expect(getSnapshot().audioUrl).not.toBeNull());
  return view;
}

const line = (id: string) => screen.getByTestId(`line-${id}`);

describe('Listen', () => {
  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    resetPlayerBusForTests();
    resetLineFlagsForTests();
    resetNotesApi();
    mockChapters = [{ id: 'chap-1', title: 'Chapter 1', audio_status: 'done', audio_file_path: 'chap1.wav' }];
    mockFetchScriptView = vi.fn().mockResolvedValue(SCRIPT);
  });

  afterEach(() => {
    resetPlayerBusForTests();
  });

  // #583: the chapter route is the one source. A stale ?chapter= naming
  // another chapter is ignored, and there is no first-chapter fallback.
  it.each([
    ['/book/proj-123/chapter/chap-9?chapter=chap-1'],
    ['/book/proj-123/chapter/chap-9'],
  ])('loads the route chapter only (%s)', async (entry) => {
    render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<BoothToolBody />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(mockFetchScriptView).toHaveBeenCalled());
    expect(mockFetchScriptView.mock.calls.map((call) => call[0])).toEqual(['chap-9']);
  });

  it('keeps the later chapter when an earlier response arrives after a chapter switch', async () => {
    const resolvers: Record<string, (value: ScriptViewResponse) => void> = {};
    mockFetchScriptView = vi.fn((id: string) => new Promise<ScriptViewResponse>((resolve) => { resolvers[id] = resolve; }));
    function Switcher() {
      const navigate = useNavigate();
      return <><button onClick={() => navigate('/book/proj-123/chapter/chap-2')}>Next chapter</button><BoothToolBody /></>;
    }
    render(
      <MemoryRouter initialEntries={['/book/proj-123/chapter/chap-1']}>
        <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<Switcher />} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await act(async () => resolvers['chap-2']({ ...SCRIPT, chapter_id: 'chap-2', spans: [span('later', 'Later chapter.')], paragraphs: [{ id: 'p2', span_ids: ['later'] }] }));
    expect(await screen.findByText('Later chapter.')).toBeInTheDocument();
    await act(async () => resolvers['chap-1'](SCRIPT));
    expect(screen.getByText('Later chapter.')).toBeInTheDocument();
  });

  it('loads the chapter render ready to play without starting it', async () => {
    await renderListenLoaded();
    const bus = getSnapshot();
    expect(bus.audioUrl).toBe(AUDIO_URL);
    expect(bus.playing).toBe(false);
  });

  it('loads rendered lines paused and advances past stage directions', async () => {
    mockChapters = [{ id: 'chap-1', title: 'Chapter 1', audio_file_path: null }];
    mockFetchScriptView = vi.fn().mockResolvedValue({ ...SCRIPT, spans: SCRIPT.spans.map(s => s.id === 's1' || s.id === 's3' ? { ...s, audio_file_path: `${s.id}.wav`, status: 'rendered' } : s) });
    await renderListenLoaded();
    expect(getSnapshot().audioUrl).toContain('filename=s1.wav');
    expect(getSnapshot().playing).toBe(false);
    act(() => notifyEnded());
    expect(getSnapshot().audioUrl).toContain('filename=s3.wav');
    expect(line('s3')).toHaveAttribute('aria-current', 'true');
    fireEvent.click(line('s1'));
    expect(getSnapshot().audioUrl).toContain('filename=s1.wav');
    expect(getSnapshot().playing).toBe(true);
  });

  it('plays cued dialogue while skipping non-spoken stage directions', async () => {
    mockChapters = [{ id: 'chap-1', title: 'Chapter 1', audio_file_path: null }];
    mockFetchScriptView = vi.fn().mockResolvedValue({ ...SCRIPT, spans: SCRIPT.spans.map((item) => item.id === 's3'
      ? { ...item, audio_file_path: 'cue.wav', performance_data: { kind: 'dialogue', rendering: {}, performance: { acting_note: 'quietly' } } }
      : item.id === 's1' ? { ...item, audio_file_path: 'first.wav' } : item) });
    await renderListenLoaded();
    act(() => notifyEnded());
    expect(getSnapshot().audioUrl).toContain('filename=cue.wav');
  });

  it('seeks within a shared rendered audio group after loading it', async () => {
    mockChapters = [{ id: 'chap-1', title: 'Chapter 1', audio_file_path: null }];
    // Lines rendered together each carry the shared file's name.
    mockFetchScriptView = vi.fn().mockResolvedValue({ ...SCRIPT, spans: SCRIPT.spans.map((s) => (s.id === 's1' || s.id === 's3' ? { ...s, audio_file_path: 'group.wav', status: 'rendered' } : s)) });
    await renderListenLoaded();
    fireEvent.click(line('s3'));
    act(() => reportTime(0, 10));
    expect(getSnapshot().position).toBe(5);
    expect(line('s3')).toHaveAttribute('aria-current', 'true');
  });

  it('focuses the current note with N', async () => {
    await renderListenLoaded();
    fireEvent.click(line('s1'));
    fireEvent.keyDown(window, { key: 'n' });
    expect(await screen.findByPlaceholderText('Add a note for this line')).toHaveFocus();
  });

  it('highlights the playing line in the canvas and the playhead skips the stage direction', async () => {
    await renderListenLoaded();
    act(() => reportTime(0.55 * 10, 10));
    expect(line('s3')).toHaveAttribute('aria-current', 'true');
    expect(line('s3')).toHaveClass('chapter-lines__line--playing');
    expect(line('stage')).not.toHaveAttribute('aria-current');
    expect(screen.queryByTestId('now-playing')).not.toBeInTheDocument();
  });

  it('each line carries data-span-id, so the failed-lines list can scroll to it in Listen', async () => {
    renderListen();
    await screen.findByText('Hello there.');
    expect(document.querySelector('[data-span-id="s3"]')).toBe(line('s3'));
  });

  it('clicking a line seeks the render to that line; a stage direction is not a seek target', async () => {
    await renderListenLoaded();
    act(() => reportTime(0, 10));
    fireEvent.click(line('s3'));
    // s3 starts halfway through the spoken text.
    expect(getSnapshot().position).toBe(5);
    expect(line('stage')).not.toHaveAttribute('role');
    fireEvent.click(line('stage'));
    expect(getSnapshot().position).toBe(5);
  });

  it('the lines are one tab stop; arrow keys move past the stage direction and Enter seeks', async () => {
    await renderListenLoaded();
    act(() => reportTime(0, 10));
    const group = screen.getByRole('group', { name: /Chapter text/ });
    const stops = within(group).getAllByRole('button').filter((el) => el.tabIndex === 0);
    expect(stops).toHaveLength(1);
    line('s1').focus();
    fireEvent.keyDown(line('s1'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(line('s3'));
    fireEvent.keyDown(line('s3'), { key: 'Enter' });
    expect(getSnapshot().position).toBe(5);
  });

  it('F pins the playing line in the margin and the pin list; F while typing does not', async () => {
    const view = await renderListenLoaded();
    act(() => reportTime(1, 10));
    fireEvent.keyDown(window, { key: 'f' });
    expect(await screen.findByTestId('gutter-glyph-pin-s1')).toBeInTheDocument();
    expect(within(screen.getByTestId('pin-list')).getByText('Line 1 · Narrator')).toBeInTheDocument();

    const field = screen.getByPlaceholderText('Add a note for this line');
    fireEvent.keyDown(field, { key: 'f' });
    expect(await screen.findByTestId('gutter-glyph-pin-s1')).toBeInTheDocument();

    // Pins outlive leaving the mode (the body unmounts) within the session.
    view.unmount();
    renderListen();
    await screen.findByTestId('line-s1');
    expect(screen.getByTestId('gutter-glyph-pin-s1')).toBeInTheDocument();
  });

  it('shows annotation glyphs: stage directions and saved notes', async () => {
    serverNotes = [{ id: 'n1', chapter_id: 'chap-1', segment_id: 's3', position_seconds: 7, text: 'Too fast here', created_at: 1, rerender_job_id: null, rerender_requested_at: null }];
    renderListen();
    await screen.findByText('Hello there.');
    expect(screen.getByTestId('gutter-glyph-stage-stage')).toBeInTheDocument();
    expect(await screen.findByTestId('gutter-glyph-note-s3')).toBeInTheDocument();
    expect(screen.getByText('Too fast here')).toBeInTheDocument();
    expect(notesApi.fetchChapterNotes).toHaveBeenCalledWith('chap-1');
  });

  it('a note written while listening is kept by Studio with the playing line and the time', async () => {
    await renderListenLoaded();
    // 6 of 10 seconds: the second spoken line is playing.
    act(() => reportTime(6, 10));
    const field = screen.getByPlaceholderText('Add a note for this line');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'Rushed goodbye' } });
    act(() => reportTime(9, 10));
    fireEvent.click(await screen.findByRole('button', { name: 'Save note' }));

    await waitFor(() => expect(notesApi.addChapterNote).toHaveBeenCalledWith(
      'chap-1', { segment_id: 's3', text: 'Rushed goodbye', position_seconds: 6 },
    ));
    expect(await screen.findByText('Line 2 · 0:06')).toBeInTheDocument();
    expect(await screen.findByTestId('gutter-glyph-note-s3')).toBeInTheDocument();
  });

  it('choosing a note marks its sentence and jumps the audio there; Escape lets go', async () => {
    serverNotes = [{ id: 'n1', chapter_id: 'chap-1', segment_id: 's3', position_seconds: 7, text: 'Too fast here', created_at: 1, rerender_job_id: null, rerender_requested_at: null }];
    await renderListenLoaded();
    const card = await screen.findByRole('button', { name: /Too fast here/ });
    expect(line('s3')).toHaveClass('chapter-lines__line--noted');
    expect(line('s3')).toHaveAccessibleName(/, has a note$/);
    expect(line('s3')).not.toHaveClass('chapter-lines__line--chosen');

    fireEvent.click(card);

    await waitFor(() => expect(line('s3')).toHaveClass('chapter-lines__line--chosen'));
    expect(line('s3')).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(card, { key: 'Escape' });
    await waitFor(() => expect(line('s3')).not.toHaveClass('chapter-lines__line--chosen'));
    expect(screen.queryByRole('button', { name: /^Done/ })).not.toBeInTheDocument();
  });

  it('a note sends only its own line to render, through the note route, and then says so', async () => {
    serverNotes = [{ id: 'n1', chapter_id: 'chap-1', segment_id: 's3', position_seconds: 7, text: 'Again', created_at: 1, rerender_job_id: null, rerender_requested_at: null }];
    await renderListenLoaded();

    fireEvent.click(await screen.findByRole('button', { name: /Again/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Render line 2 again' }));

    expect(await screen.findByText('Sent to render')).toBeInTheDocument();
    expect(notesApi.rerenderChapterNote.mock.calls).toEqual([['chap-1', 'n1']]);
    expect(mockGenerateSegments).not.toHaveBeenCalled();
  });

  it('says why when a line could not be sent to render, and leaves the button', async () => {
    serverNotes = [{ id: 'n1', chapter_id: 'chap-1', segment_id: 's3', position_seconds: null, text: 'Again', created_at: 1, rerender_job_id: null, rerender_requested_at: null }];
    notesApi.rerenderChapterNote = vi.fn().mockRejectedValue(new Error('No voice available'));
    await renderListenLoaded();

    fireEvent.click(await screen.findByRole('button', { name: /Again/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Render line 2 again' }));

    expect(await screen.findByText('No voice available')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Render line 2 again' })).toBeInTheDocument();
  });

  const doneOnLineTwo = async () => {
    serverNotes = [{ id: 'n1', chapter_id: 'chap-1', segment_id: 's3', position_seconds: 7, text: 'Too fast here', created_at: 1, rerender_job_id: null, rerender_requested_at: null }];
    await renderListenLoaded();
    const toasts: Array<{ message: string; action?: ToastAction }> = [];
    const onToast = (event: Event) => { toasts.push((event as CustomEvent).detail); };
    window.addEventListener(APP_TOAST_EVENT, onToast);
    fireEvent.click(await screen.findByRole('button', { name: /Too fast here/ }));
    const done = await screen.findByRole('button', { name: 'Done, remove the note on line 2' });
    vi.useFakeTimers();
    fireEvent.click(done);
    window.removeEventListener(APP_TOAST_EVENT, onToast);
    return toasts;
  };

  it('Done removes the note at once and Undo brings back the same note', async () => {
    const toasts = await doneOnLineTwo();
    expect(screen.queryByText('Too fast here')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gutter-glyph-note-s3')).not.toBeInTheDocument();
    expect(toasts.map((toast) => [toast.message, toast.action?.label])).toEqual([['Removed the note on line 2', 'Undo']]);

    act(() => toasts[0].action!.onClick());
    await act(async () => { await vi.advanceTimersByTimeAsync(TOAST_UNDO_MS); });

    expect(screen.getByText('Too fast here')).toBeInTheDocument();
    expect(screen.getByText('Line 2 · 0:07')).toBeInTheDocument();
    expect(screen.getByTestId('gutter-glyph-note-s3')).toBeInTheDocument();
    expect(notesApi.deleteChapterNote).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('Done deletes the note once the Undo window closes', async () => {
    await doneOnLineTwo();
    await act(async () => { await vi.advanceTimersByTimeAsync(TOAST_UNDO_MS); });

    expect(notesApi.deleteChapterNote.mock.calls).toEqual([['chap-1', 'n1']]);
    expect(screen.queryByText('Too fast here')).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('hands notes from this browser over to Studio once, and keeps one Studio refused', async () => {
    saveAnnotation('chap-1', 's1', 'Old browser note');
    saveAnnotation('chap-1', 'gone', 'Its line is gone');
    const add = notesApi.addChapterNote;
    notesApi.addChapterNote = vi.fn(async (chapterId: string, body: { segment_id: string; text: string; position_seconds: number | null }) => {
      if (body.segment_id === 'gone') throw new Error('Choose a line of this chapter for the note.');
      return add(chapterId, body);
    });
    renderListen();

    expect(await screen.findByText('Old browser note')).toBeInTheDocument();
    expect(serverNotes.map((item) => [item.segment_id, item.text, item.position_seconds])).toEqual([['s1', 'Old browser note', null]]);
    expect(getAnnotations('chap-1').map((item) => item.notes)).toEqual(['Its line is gone']);
  });

  it('without audio, a clicked line is still selected for notes and pins', async () => {
    mockChapters = [{ id: 'chap-1', title: 'Chapter 1', audio_status: 'unprocessed', audio_file_path: null }];
    renderListen();
    await screen.findByText('Hello there.');
    expect(getSnapshot().audioUrl).toBeNull();
    fireEvent.click(line('s3'));
    expect(line('s3')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByText('Nothing to play yet. Render this chapter to listen.')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('pin-line'));
    expect(await screen.findByTestId('gutter-glyph-pin-s3')).toBeInTheDocument();
  });
});
