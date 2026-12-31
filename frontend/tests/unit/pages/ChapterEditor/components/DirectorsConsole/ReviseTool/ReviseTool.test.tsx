import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { ReviseTool } from '@/pages/ChapterEditor/components/DirectorsConsole/ReviseTool';
import type { ScriptSpan, ScriptViewResponse } from '@/types';
import { getSnapshot, resetPlayerBusForTests, notifyError } from '@/store/playerBus';

const ReviseToolBody = ReviseTool.component;

// Boundaries only: the network (api), the book context provider and the
// workspace's dirty guard. SegmentSplitter runs for real.
let mockFetchScriptView = vi.fn();
let mockUpdateSegment = vi.fn();
let mockGenerateSegments = vi.fn();
let mockSplitSegment = vi.fn();
vi.mock('@/api', () => ({
  api: {
    get fetchScriptView() { return mockFetchScriptView; },
    get updateSegment() { return mockUpdateSegment; },
    get generateSegments() { return mockGenerateSegments; },
    get splitSegment() { return mockSplitSegment; },
  },
}));

const mockReloadBook = vi.fn();
let mockJobs: Record<string, { status: string }> = {};
vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: () => ({
    reload: mockReloadBook,
    bookId: 'proj-123',
    chapters: [{ id: 'chap-1', title: 'Chapter 1' }],
    jobs: mockJobs,
    characters: [{ id: 'marcus', project_id: 'proj-123', name: 'Marcus', speaker_profile_name: 'Marcus Reed', default_emotion: null, color: '#7f77dd', chapter_id: null }],
  }),
}));

const mockSetDirty = vi.fn();
vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/DirtyGuardContext', () => ({
  useDirtyGuard: () => ({ setDirty: mockSetDirty }),
}));

const CUE = { kind: 'dialogue' as const, rendering: {}, performance: { acting_note: 'quietly' } };

function span(id: string, text: string, extra: Partial<ScriptSpan> = {}): ScriptSpan {
  return {
    id, order_index: 0, text, sanitized_text: text, character_id: null, speaker_profile_name: null, status: 'done',
    audio_file_path: null, audio_generated_at: null, char_count: text.length, sanitized_char_count: text.length, ...extra,
  };
}

function script(spans: ScriptSpan[]): ScriptViewResponse {
  return {
    chapter_id: 'chap-1',
    base_revision_id: 'r1',
    paragraphs: [{ id: 'p1', span_ids: spans.map((s) => s.id) }],
    spans,
    render_batches: [],
    audio_groups: [],
  };
}

const FIRST = 'The first line.';
const SECOND = 'Marcus said hello.';
const BASE = script([
  span('s1', FIRST),
  span('s2', SECOND, { character_id: 'marcus', speaker_profile_name: 'Marcus Reed', performance_data: CUE }),
]);

// Two sentences, each well over the 80 character floor, together past 500.
const SENTENCE_A = `${'Alpha bravo charlie delta echo foxtrot golf hotel india juliet. '.repeat(4).trim()}`;
const SENTENCE_B = `${'Kilo lima mike november oscar papa quebec romeo sierra tango. '.repeat(5).trim()}`;
const LONG_WITH_BREAK = `${SENTENCE_A} ${SENTENCE_B}`;
const LONG_NO_BREAK = 'word '.repeat(130).trim();

function renderRevise() {
  return render(
    <MemoryRouter initialEntries={['/book/proj-123/chapter/chap-1']}>
      <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<ReviseToolBody />} /></Routes>
    </MemoryRouter>,
  );
}

const line = (id: string) => screen.getByTestId(`line-${id}`);

describe('Revise', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchScriptView = vi.fn().mockResolvedValue(BASE);
    mockUpdateSegment = vi.fn().mockResolvedValue({ status: 'ok' });
    mockGenerateSegments = vi.fn().mockResolvedValue({ status: 'ok' });
    mockSplitSegment = vi.fn();
  });

  // #583: the chapter route is the one source. A stale ?chapter= naming
  // another chapter is ignored, and there is no first-chapter fallback.
  it.each([
    ['/book/proj-123/chapter/chap-9?chapter=chap-1'],
    ['/book/proj-123/chapter/chap-9'],
  ])('loads the route chapter only (%s)', async (entry) => {
    render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<ReviseToolBody />} /></Routes>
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
      return <><button onClick={() => navigate('/book/proj-123/chapter/chap-2')}>Next chapter</button><ReviseToolBody /></>;
    }
    render(
      <MemoryRouter initialEntries={['/book/proj-123/chapter/chap-1']}>
        <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<Switcher />} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await act(async () => resolvers['chap-2']({ ...script([span('later', 'Later chapter.')]), chapter_id: 'chap-2' }));
    expect(await screen.findByText('Later chapter.')).toBeInTheDocument();
    await act(async () => resolvers['chap-1'](BASE));
    expect(screen.getByText('Later chapter.')).toBeInTheDocument();
  });

  it('clicking a line opens an inline editor with Done and Cancel; other lines are inert while it is open', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    const editor = await screen.findByTestId('line-editor-s1');
    expect(within(editor).getByRole('textbox', { name: 'Edit line text' })).toHaveValue(FIRST);
    expect(within(editor).getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(within(editor).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(line('s2')).not.toHaveAttribute('role');
    fireEvent.click(line('s2'));
    expect(screen.queryByTestId('line-editor-s2')).toBeNull();
  });

  it('Done saves only that line’s text; voices and performance data stay on every line', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: 'The fixed line.' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));

    await screen.findByText('The fixed line.');
    expect(mockUpdateSegment).toHaveBeenCalledTimes(1);
    // Text only: no character, voice or performance field is sent.
    expect(mockUpdateSegment).toHaveBeenCalledWith('s1', { text_content: 'The fixed line.', audio_status: 'unprocessed' });
    expect(mockGenerateSegments).toHaveBeenCalledWith(['s1']);
    expect(mockSplitSegment).not.toHaveBeenCalled();
    // The untouched line still reads in Marcus's color with its cue.
    expect(line('s2')).toHaveClass('chapter-lines__line--character');
    expect(within(line('s2')).getByText(/quietly/)).toBeInTheDocument();
  });

  it('Cancel and Esc close the editor without saving anything', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: 'Changed.' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('line-editor-s1')).toBeNull();
    expect(line('s1')).toHaveTextContent(FIRST);

    fireEvent.click(line('s2'));
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Edit line text' }), { key: 'Escape' });
    expect(screen.queryByTestId('line-editor-s2')).toBeNull();
    expect(mockUpdateSegment).not.toHaveBeenCalled();
    expect(mockGenerateSegments).not.toHaveBeenCalled();
  });

  it('a long edit with a sentence break is split in two through the split endpoint, keeping the voice', async () => {
    const offset = SENTENCE_A.length + 1;
    mockSplitSegment = vi.fn().mockResolvedValue({ segments: [{ id: 's2' }, { id: 's2b' }] });
    renderRevise();
    await screen.findByText(FIRST);
    mockFetchScriptView.mockResolvedValue(script([
      span('s1', FIRST),
      span('s2', SENTENCE_A, { character_id: 'marcus' }),
      span('s2b', SENTENCE_B, { character_id: 'marcus' }),
    ]));

    fireEvent.click(line('s2'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: LONG_WITH_BREAK } });
    expect(await screen.findByText(/Done splits it in two/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.getByTestId('line-s2b')).toBeInTheDocument());
    expect(mockUpdateSegment).toHaveBeenCalledWith('s2', { text_content: LONG_WITH_BREAK, audio_status: 'unprocessed' });
    expect(mockSplitSegment).toHaveBeenCalledWith('s2', offset);
    expect(LONG_WITH_BREAK.slice(offset)).toBe(SENTENCE_B);
    expect(mockGenerateSegments).toHaveBeenCalledWith(['s2', 's2b']);
    expect(line('s2b')).toHaveClass('chapter-lines__line--character');
  });

  it('a long edit with no clean break is saved whole and marked as running long', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: LONG_NO_BREAK } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.queryByTestId('line-editor-s1')).toBeNull());
    expect(mockSplitSegment).not.toHaveBeenCalled();
    expect(mockGenerateSegments).toHaveBeenCalledWith(['s1']);
    expect(within(line('s1')).getByLabelText('Runs long')).toBeInTheDocument();
  });

  it('keeps the editor open and shows an error when updating a segment fails', async () => {
    mockUpdateSegment = vi.fn().mockRejectedValue(new Error('write failed'));
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: 'Changed words' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed');
    expect(screen.getByRole('textbox', { name: 'Edit line text' })).toHaveValue('Changed words');
    expect(mockGenerateSegments).not.toHaveBeenCalled();
  });

  it('a failed split shows an error and leaves the editor usable', async () => {
    mockSplitSegment = vi.fn().mockRejectedValue(new Error('boom'));
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: LONG_WITH_BREAK } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed');
    expect(screen.getByRole('button', { name: 'Done' })).not.toBeDisabled();
  });

  it('does not split again when rendering fails after a successful split', async () => {
    mockSplitSegment = vi.fn().mockResolvedValue({ segments: [{ id: 's1' }, { id: 's1b' }] });
    mockGenerateSegments = vi.fn().mockRejectedValueOnce(new Error('queue failed')).mockResolvedValue({});
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: LONG_WITH_BREAK } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mockGenerateSegments).toHaveBeenCalledTimes(2));
    expect(mockSplitSegment).toHaveBeenCalledTimes(1);
    expect(mockGenerateSegments).toHaveBeenLastCalledWith(['s1', 's1b']);
  });

  it('underlines only lines that carry a voice colour; narrator lines read plain', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    expect(line('s1')).not.toHaveClass('chapter-lines__line--voiced');
    expect(line('s2')).toHaveClass('chapter-lines__line--voiced');
  });

  it('the inspector quotes the selected line', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    act(() => line('s2').focus());
    expect(screen.getByTestId('revise-selected-text')).toHaveTextContent(SECOND);
  });

  it('the inspector splits a long line picked with the keyboard', async () => {
    mockFetchScriptView = vi.fn().mockResolvedValue(script([span('s1', FIRST), span('s2', LONG_WITH_BREAK, { character_id: 'marcus' })]));
    mockSplitSegment = vi.fn().mockResolvedValue({ segments: [{ id: 's2' }, { id: 's2b' }] });
    renderRevise();
    await screen.findByText(FIRST);
    act(() => line('s2').focus());
    fireEvent.click(within(screen.getByTestId('revise-split')).getByRole('button', { name: 'Split in two' }));
    await waitFor(() => expect(mockSplitSegment).toHaveBeenCalledWith('s2', SENTENCE_A.length + 1));
    expect(mockUpdateSegment).not.toHaveBeenCalled();
  });

  // The server slices Python strings (code points); an emoji is two UTF-16
  // units in the browser but one code point there.
  const EMOJI_A = `\u{1F389}\u{1F680} ${SENTENCE_A}`;
  const LONG_EMOJI = `${EMOJI_A} ${SENTENCE_B}`;
  const EMOJI_SPLIT_CODE_POINTS = SENTENCE_A.length + 4;

  it('splits an edited line with emoji at the code-point offset the server counts', async () => {
    mockSplitSegment = vi.fn().mockResolvedValue({ segments: [{ id: 's1' }, { id: 's1b' }] });
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: LONG_EMOJI } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mockSplitSegment).toHaveBeenCalledWith('s1', EMOJI_SPLIT_CODE_POINTS));
  });

  it('the inspector splits a saved line with emoji at the code-point offset', async () => {
    mockFetchScriptView = vi.fn().mockResolvedValue(script([span('s1', FIRST), span('s2', LONG_EMOJI)]));
    mockSplitSegment = vi.fn().mockResolvedValue({ segments: [{ id: 's2' }, { id: 's2b' }] });
    renderRevise();
    await screen.findByText(FIRST);
    act(() => line('s2').focus());
    fireEvent.click(within(screen.getByTestId('revise-split')).getByRole('button', { name: 'Split in two' }));
    await waitFor(() => expect(mockSplitSegment).toHaveBeenCalledWith('s2', EMOJI_SPLIT_CODE_POINTS));
  });

  it('a saved text edit refreshes the book so its word and character counts follow', async () => {
    mockReloadBook.mockClear();
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: 'Changed words' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mockReloadBook).toHaveBeenCalledTimes(1));
  });

  it('a cancelled edit does not refresh the book', async () => {
    mockReloadBook.mockClear();
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: 'Changed words' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('line-editor-s1')).toBeNull());
    expect(mockReloadBook).not.toHaveBeenCalled();
  });

  it('the lines are one tab stop; arrow keys move and Enter opens the editor', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    const group = screen.getByRole('group', { name: /Chapter text/ });
    // One stop: the current line and its Play button.
    expect(within(group).getAllByRole('button').filter((el) => el.tabIndex === 0))
      .toEqual([screen.getByRole('button', { name: 'Play line 1' }), line('s1')]);
    line('s1').focus();
    fireEvent.keyDown(line('s1'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(line('s2'));
    fireEvent.keyDown(line('s2'), { key: 'Enter' });
    expect(await screen.findByTestId('line-editor-s2')).toBeInTheDocument();
  });

  it('edits the words only and keeps the line’s trailing paragraph break on save', async () => {
    mockFetchScriptView = vi.fn().mockResolvedValue(script([span('s1', 'Ends a paragraph.\r\n\r\n'), span('s2', SECOND)]));
    renderRevise();
    await screen.findByText(/Ends a paragraph\./);
    fireEvent.click(line('s1'));
    const field = await screen.findByRole('textbox', { name: 'Edit line text' });
    expect(field).toHaveValue('Ends a paragraph.');
    fireEvent.change(field, { target: { value: 'Ends the paragraph.' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mockUpdateSegment).toHaveBeenCalledWith('s1', { text_content: 'Ends the paragraph.\r\n\r\n', audio_status: 'unprocessed' }));
  });

  it('reports an open, changed edit as unsaved work', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit line text' }), { target: { value: 'Different.' } });
    expect(mockSetDirty).toHaveBeenLastCalledWith(true, 'Unsaved line edit');
  });
});

describe('Revise Play', () => {
  const done = (id: string, text: string, extra: Partial<ScriptSpan> = {}) =>
    span(id, text, { status: 'rendered', audio_file_path: `${id}.wav`, audio_generated_at: 1, ...extra });

  // The server's copy: a save leaves the line without audio, a render gives it back.
  let server: ScriptSpan[];

  beforeEach(() => {
    vi.clearAllMocks();
    resetPlayerBusForTests();
    mockJobs = {};
    server = [done('s1', FIRST), done('s2', SECOND)];
    mockFetchScriptView = vi.fn(async () => script(server));
    mockUpdateSegment = vi.fn(async (id: string, patch: { text_content: string }) => {
      server = server.map((item) => (item.id === id ? { ...item, text: patch.text_content, status: 'draft', audio_file_path: null } : item));
    });
    mockGenerateSegments = vi.fn(async (ids: string[]) => {
      server = server.map((item) => (ids.includes(item.id) ? done(item.id, item.text, { audio_generated_at: 2 }) : item));
      return { status: 'success', job_id: 'job-1' };
    });
  });

  it('plays a line with current audio without rendering, and a second press stops', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(screen.getByRole('button', { name: 'Play line 2' }));

    expect(await screen.findByRole('button', { name: 'Pause line 2' })).toBeInTheDocument();
    expect(getSnapshot().audioUrl).toContain('filename=s2.wav');
    expect(getSnapshot().playing).toBe(true);
    expect(mockGenerateSegments).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Pause line 2' }));
    await waitFor(() => expect(getSnapshot().playing).toBe(false));
  });

  it('saves, renders only that line, then plays it with the editor still open', async () => {
    let finishRender: () => void = () => undefined;
    const render = mockGenerateSegments;
    mockGenerateSegments = vi.fn(async (ids: string[]) => {
      await new Promise<void>((resolve) => { finishRender = resolve; });
      return render(ids);
    });
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    const editor = await screen.findByTestId('line-editor-s1');
    expect(within(editor).getByRole('status')).toHaveTextContent('Ready to play');
    fireEvent.change(within(editor).getByRole('textbox'), { target: { value: 'A new first line.' } });
    await waitFor(() => expect(within(editor).getByRole('status')).toHaveTextContent('Changed. Play renders it first.'));

    fireEvent.click(within(editor).getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(within(editor).getByRole('status')).toHaveTextContent('Rendering this line…'));
    expect(mockUpdateSegment).toHaveBeenCalledWith('s1', { text_content: 'A new first line.', audio_status: 'unprocessed' });
    expect(mockGenerateSegments).toHaveBeenCalledWith(['s1']);
    await act(async () => finishRender());

    await waitFor(() => expect(within(editor).getByRole('status')).toHaveTextContent('Playing'));
    expect(getSnapshot().audioUrl).toContain('filename=s1.wav');
    expect(within(editor).getByRole('textbox', { name: 'Edit line text' })).toHaveValue('A new first line.');
  });

  it('plays on Option+Space from the open editor and from a focused line', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    act(() => line('s2').focus());
    // False: the default was prevented, so nothing is typed.
    expect(fireEvent.keyDown(line('s2'), { key: '\u00a0', code: 'Space', altKey: true })).toBe(false);
    await waitFor(() => expect(getSnapshot().audioUrl).toContain('filename=s2.wav'));
    expect(screen.queryByTestId('line-editor-s2')).not.toBeInTheDocument();

    fireEvent.click(line('s1'));
    const field = await screen.findByRole('textbox', { name: 'Edit line text' });
    expect(fireEvent.keyDown(field, { key: '\u00a0', code: 'Space', altKey: true })).toBe(false);
    await waitFor(() => expect(getSnapshot().audioUrl).toContain('filename=s1.wav'));
  });

  it('ignores a held Option+Space', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    act(() => line('s2').focus());
    fireEvent.keyDown(line('s2'), { code: 'Space', altKey: true });
    await waitFor(() => expect(getSnapshot().playing).toBe(true));

    expect(fireEvent.keyDown(line('s2'), { code: 'Space', altKey: true, repeat: true })).toBe(false);
    expect(getSnapshot().playing).toBe(true);
  });

  it('says a line is not rendered when its audio file has gone', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue({ status: 404 } as Response);
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    const editor = await screen.findByTestId('line-editor-s1');
    fireEvent.click(within(editor).getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(getSnapshot().playing).toBe(true));
    await act(async () => notifyError());

    await waitFor(() => expect(within(editor).getByRole('alert')).toHaveTextContent("This line's audio file is missing. Play renders it again."));
    // It takes the status's place, so the lines below stay put.
    expect(within(editor).getByRole('alert').closest('.revise-editor__actions')).not.toBeNull();
    fetchSpy.mockRestore();
  });

  it('keeps the editor writable and focused while Play saves', async () => {
    let finishSave: () => void = () => undefined;
    const save = mockUpdateSegment;
    mockUpdateSegment = vi.fn(async (id: string, patch: { text_content: string }) => {
      await new Promise<void>((resolve) => { finishSave = resolve; });
      return save(id, patch);
    });
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    const field = await screen.findByRole('textbox', { name: 'Edit line text' });
    fireEvent.change(field, { target: { value: 'A new first line.' } });
    fireEvent.keyDown(field, { key: '\u00a0', code: 'Space', altKey: true });

    await waitFor(() => expect(field).toHaveAttribute('aria-busy', 'true'));
    expect(field).not.toBeDisabled();
    expect(field).not.toHaveAttribute('readonly');
    expect(field).toHaveFocus();
    await act(async () => finishSave());
    await waitFor(() => expect(getSnapshot().audioUrl).toContain('filename=s1.wav'));
    expect(field).toHaveFocus();
  });

  it("shows the server's own words when it refuses an edit", async () => {
    const message = 'This line no longer matches the chapter text. Open Write, check the text and save it, then try again.';
    mockUpdateSegment = vi.fn(async () => { throw Object.assign(new Error(message), { status: 409 }); });
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    const field = await screen.findByRole('textbox', { name: 'Edit line text' });
    fireEvent.change(field, { target: { value: 'A new first line.' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(mockGenerateSegments).not.toHaveBeenCalled();
  });

  it('stops the audio as soon as the playing line is edited', async () => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    const editor = await screen.findByTestId('line-editor-s1');
    fireEvent.click(within(editor).getByRole('button', { name: 'Play' }));
    await within(editor).findByRole('button', { name: 'Pause' });

    fireEvent.change(within(editor).getByRole('textbox'), { target: { value: 'Changed words.' } });

    await waitFor(() => expect(getSnapshot().playing).toBe(false));
    expect(within(editor).getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(within(editor).getByRole('status')).toHaveTextContent('Changed. Play renders it first.');
  });

  it.each([
    ['Escape', (field: HTMLElement) => fireEvent.keyDown(field, { key: 'Escape' })],
    ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Done', () => fireEvent.click(screen.getByRole('button', { name: 'Done' }))],
  ])('puts the focus back on the line when %s closes the editor', async (_name, close) => {
    renderRevise();
    await screen.findByText(FIRST);
    fireEvent.click(line('s1'));
    const field = await screen.findByRole('textbox', { name: 'Edit line text' });
    fireEvent.change(field, { target: { value: 'A new first line.' } });
    close(field);

    await waitFor(() => expect(line('s1')).toHaveFocus());
  });
});
