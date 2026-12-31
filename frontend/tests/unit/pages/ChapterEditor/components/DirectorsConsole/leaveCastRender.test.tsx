/**
 * Leaving Cast with the real console and editor hooks; only the API is faked.
 * Cast unmounts before its last render request goes out, which a mocked
 * `useStudioChapter` cannot show.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const server = vi.hoisted(() => ({
  spans: [] as any[],
  /** The lines the server answers with after each word paint. */
  afterWordPaint: [] as any[][],
  rendered: [] as string[][],
  queue: (async () => ({ status: 'ok' })) as () => Promise<any>,
  beforeSave: null as Promise<void> | null,
  book: null as any,
  /** What the next saves answer with, in order: an error, or nothing to save. */
  saves: [] as ({ status: number } | null)[],
  readError: null as { status: number } | null,
  /** The lines a read-back finds, when the text was changed meanwhile. */
  readSpans: null as any[] | null,
}));

vi.mock('@/api', () => {
  const script = () => ({
    chapter_id: 'c1', base_revision_id: 'r', paragraphs: [], spans: server.spans.map((s) => ({ ...s })), render_batches: [], audio_groups: [],
  });
  const routes: Record<string, unknown> = {
    fetchChapter: async () => ({ id: 'c1', project_id: 'b1', title: 'T', text_content: 'x', text_revision: 'r1', audio_status: 'unprocessed', char_count: 1 }),
    fetchSegments: async () => server.spans.map((s) => ({
      id: s.id, chapter_id: 'c1', segment_order: 0, text_content: s.id, sanitized_text: s.id, character_id: s.character_id,
      speaker_profile_name: s.speaker_profile_name, audio_status: 'unprocessed', audio_file_path: null, audio_generated_at: null,
    })),
    fetchCharacters: async () => [{ id: 'char-1', name: 'C', speaker_profile_name: 'P', color: '#111111' }],
    fetchScriptView: async () => {
      if (server.readError) throw Object.assign(new Error('unreadable'), server.readError);
      return server.readSpans ? { ...script(), base_revision_id: 'later', spans: server.readSpans } : script();
    },
    saveScriptAssignments: async (_chapter: string, body: any) => {
      await server.beforeSave;
      const refusal = server.saves.shift();
      if (refusal) throw Object.assign(new Error('refused'), refusal);
      if (body.range_assignments?.length) server.spans = server.afterWordPaint.shift()!;
      for (const entry of body.assignments) {
        server.spans = server.spans.map((s) => (entry.span_ids.includes(s.id)
          ? { ...s, character_id: entry.character_id, speaker_profile_name: entry.speaker_profile_name } : s));
      }
      return script();
    },
    generateSegments: async (ids: string[]) => { server.rendered.push(ids); return { status: 'success' }; },
    addProcessingQueue: () => server.queue(),
  };
  return { api: new Proxy(routes, { get: (target, key: string) => target[key] ?? (async () => ({})) }) };
});
vi.mock('@/pages/Book/BookDataContext', () => ({ useBookDataContext: () => server.book }));
vi.mock('@/pages/Book/studio/CastPalette', () => ({
  CLEAR_ASSIGNMENT: 'CLEAR_ASSIGNMENT',
  CastPalette: ({ setSelectedCharacterId, setSelectedProfileName, onToolChange }: any) => (
    <button type="button" onClick={() => { setSelectedCharacterId('char-1'); setSelectedProfileName('P'); onToolChange?.('voice'); }}>arm</button>
  ),
}));
vi.mock('@/pages/ChapterEditor/components/ScriptView', () => ({
  ScriptView: ({ onPaintTarget, data }: any) => (data?.spans ?? []).map((s: any) => (
    <div key={s.id}>
      <button type="button" onClick={() => onPaintTarget?.({ kind: 'spans', spanIds: [s.id], anchorSpanId: s.id }, null)}>{`paint ${s.id}`}</button>
      <button
        type="button"
        onClick={() => onPaintTarget?.({ kind: 'range', range: { start_span_id: s.id, start_offset: 0, end_span_id: s.id, end_offset: 1 }, anchorSpanId: s.id }, null)}
      >{`word ${s.id}`}</button>
    </div>
  )),
}));
vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/registry', async () => {
  const { CastTool } = await import('@/pages/ChapterEditor/components/DirectorsConsole/CastTool');
  return { directorsConsoleTools: [CastTool, { id: 'booth', label: 'Listen', icon: () => null, component: () => <div>listening</div>, shortcut: 'E' }] };
});

import { DirectorsConsole } from '@/pages/ChapterEditor/components/DirectorsConsole';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
const paint = async (id: string) => { fireEvent.click(screen.getByText(`paint ${id}`)); await settle(); };
const renderChapter = async () => { fireEvent.click(screen.getByTestId('render-chapter')); await settle(); };
const leave = async () => { fireEvent.keyDown(window, { key: 'e' }); await screen.findByText('listening'); await settle(); };

describe('leaving Cast, real hooks', () => {
  beforeEach(async () => {
    server.rendered = [];
    server.beforeSave = null;
    server.saves = [];
    server.readError = null;
    server.readSpans = null;
    server.queue = async () => ({ status: 'ok' });
    server.spans = ['a', 'b'].map((id, i) => ({
      id, order_index: i, text: id, sanitized_text: id, character_id: null, speaker_profile_name: null, status: 'draft',
      audio_file_path: null, audio_generated_at: null, char_count: 1, sanitized_char_count: 1,
    }));
    server.book = {
      bookId: 'b1', chapters: [{ id: 'c1', project_id: 'b1', title: 'T', audio_status: 'unprocessed', char_count: 1 }], jobs: {}, segmentProgress: {},
      selectedVoice: 'P', speakerProfiles: [], speakers: [], engines: [], effectiveProjectVoice: 'P', globalDefaultVoice: 'P',
      projectVoiceStatus: { enabled: true, message: '' },
    };
    render(
      <MemoryRouter initialEntries={['/book/b1/chapter/c1']}>
        <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<DirectorsConsole initialToolId="cast" chapterId="c1" />} /></Routes>
      </MemoryRouter>,
    );
    await screen.findByText('paint a');
    fireEvent.click(screen.getByText('arm'));
    await settle();
  });

  it('renders a line cast and not yet rendered', async () => {
    await paint('a');
    await leave();
    await waitFor(() => expect(server.rendered).toEqual([['a']]));
  });

  it('renders a line whose paint is still being saved', async () => {
    const save = deferred<void>();
    server.beforeSave = save.promise;
    await paint('a');
    await leave();
    save.resolve();
    await waitFor(() => expect(server.rendered).toEqual([['a']]));
  });

  const comeBack = async () => { fireEvent.keyDown(window, { key: 'Escape' }); await settle(); };

  it('renders once, after the last waiting paint is saved', async () => {
    const save = deferred<void>();
    server.beforeSave = save.promise;
    server.afterWordPaint = [[line('a', 'a b', null), line('b2', 'c', null)]];
    await paint('a');
    await word('b');
    await leave();
    expect(server.rendered).toEqual([]);
    await act(async () => save.resolve());
    await waitFor(() => expect(server.rendered).toEqual([['a', 'b2']]));
    await settle();
    expect(server.rendered).toHaveLength(1);
  });

  it('shows the saved lines when Cast is opened again while the paints still save', async () => {
    const save = deferred<void>();
    server.beforeSave = save.promise;
    server.afterWordPaint = [[line('a', 'a', null), line('b9', 'b', 'char-1')]];
    await word('b');
    await leave();
    await comeBack();
    expect(screen.queryByText('word b9')).toBeNull();
    await act(async () => save.resolve());
    await screen.findByText('word b9');
  });

  /** Both paints wait, then the saves answer in the given order after Cast closed. */
  const paintAndLeave = async (saves: typeof server.saves, readError: typeof server.readError, paints: (() => Promise<void>)[]) => {
    const save = deferred<void>();
    server.beforeSave = save.promise;
    server.afterWordPaint = [[server.spans[0], line('b', 'b', 'char-1')]];
    for (const one of paints) await one();
    await leave();
    server.saves = saves;
    server.readError = readError;
    await act(async () => save.resolve());
    await settle();
  };
  const refused = { status: 500 };

  it.each([
    ['the only line paint fails', [refused], null, [() => paint('a')], []],
    ['the only word paint fails', [refused], null, [() => word('b')], []],
    ['the later paint fails', [null, refused], null, [() => paint('a'), () => word('b')], [['a']]],
    ['the chapter cannot be read after a failure', [null, refused], { status: 500 }, [() => paint('a'), () => word('b')], [['a']]],
    ['the chapter is gone', [{ status: 404 }], { status: 404 }, [() => paint('a'), () => word('b')], []],
  ])('renders only what was saved when %s', async (_name, saves, readError, paints, rendered) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await paintAndLeave([...saves], readError, paints);
    expect(server.rendered).toEqual(rendered);
  });

  const stale = { status: 409, base_revision_id: 'later' };

  it.each([
    ['one line was reworded and two added', [['b', 'b reworded'], ['c', 'new'], ['d', 'newer']]],
    ['a long text was pasted in', Array.from({ length: 60 }, (_, i) => [`p${i}`, `pasted ${i}`])],
  ])('renders only the painted, saved line when %s in Write', async (_name, written) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = deferred<void>();
    server.beforeSave = save.promise;
    server.afterWordPaint = [[line('a', 'a', null), line('b', 'b', 'char-1')]];
    await paint('a');
    await word('b');
    await leave();
    server.saves = [null, stale];
    server.readSpans = [line('a', 'a', 'char-1'), ...written.map(([id, text]) => line(id, text, null))];
    await act(async () => save.resolve());
    await settle();
    expect(server.rendered).toEqual([['a']]);
  });

  it('renders only the line cast after the chapter render went out, when that is accepted later', async () => {
    const answer = deferred<any>();
    server.queue = () => answer.promise;
    await paint('a');
    await renderChapter();
    await paint('b');
    await leave();
    expect(server.rendered).toEqual([]);
    answer.resolve({ status: 'ok' });
    await waitFor(() => expect(server.rendered).toEqual([['b']]));
  });

  const line = (id: string, text: string, character_id: string | null) => ({
    ...server.spans[0], id, text, sanitized_text: text, character_id, speaker_profile_name: character_id ? 'P' : null,
  });
  const word = async (id: string) => { fireEvent.click(screen.getByText(`word ${id}`)); await settle(); };

  it('renders a line that grew when a painted word joined it', async () => {
    server.afterWordPaint = [[line('a', 'a b', null), line('b2', 'c', null)]];
    await word('b');
    await leave();
    await waitFor(() => expect(server.rendered).toEqual([['a', 'b2']]));
  });

  it('renders a line whose word was painted and painted back', async () => {
    server.afterWordPaint = [[line('a', 'a', 'char-1'), line('a2', ' rest', null), line('b', 'b', null)], server.spans];
    await word('a');
    await word('a');
    await leave();
    await waitFor(() => expect(server.rendered).toEqual([['a']]));
  });

  it('does not render painted words again after a chapter render', async () => {
    server.afterWordPaint = [[line('a', 'a b', null), line('b2', 'c', null)]];
    await word('b');
    await renderChapter();
    await leave();
    expect(server.rendered).toEqual([]);
  });

  it('renders the cast line when the chapter render is refused after leaving', async () => {
    const answer = deferred<any>();
    server.queue = () => answer.promise;
    await paint('a');
    await renderChapter();
    await leave();
    answer.reject(new Error('refused'));
    await waitFor(() => expect(server.rendered).toEqual([['a']]));
  });
});
