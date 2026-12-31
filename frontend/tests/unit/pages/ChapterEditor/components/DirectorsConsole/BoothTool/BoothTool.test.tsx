import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { BoothTool } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool';
import { resetLineFlagsForTests } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/LineFlags';
import { getSnapshot, reportTime, resetPlayerBusForTests, notifyEnded } from '@/store/playerBus';
import { saveAnnotation } from '@/store/annotations';
import type { ScriptSpan, ScriptViewResponse } from '@/types';

const BoothToolBody = BoothTool.component;

// Boundaries only: the network (api) and the book context provider. The
// player bus, pins store and annotations store run for real.
let mockFetchScriptView = vi.fn();
const mockGenerateSegments = vi.fn().mockResolvedValue({ status: 'ok' });
vi.mock('@/api', () => ({
  api: {
    get fetchScriptView() {
      return mockFetchScriptView;
    },
    get generateSegments() {
      return mockGenerateSegments;
    },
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
    saveAnnotation('chap-1', 's3', 'Too fast here');
    renderListen();
    await screen.findByText('Hello there.');
    expect(screen.getByTestId('gutter-glyph-stage-stage')).toBeInTheDocument();
    expect(screen.getByTestId('gutter-glyph-note-s3')).toBeInTheDocument();
    expect(screen.getByText('Too fast here')).toBeInTheDocument();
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
