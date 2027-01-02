import { describe, expect, it, vi } from 'vitest';
import { STEP_MS } from '@/demo/sampleServer/renders';
import { addressOf, NO_SOUND, soundOf } from '@/demo/sampleServer/clips';
import { createSampleServer } from '@/demo/sampleServer/server';

describe('sample server', () => {
  it('refuses a write it does not know, says so, and changes nothing', () => {
    const server = createSampleServer();
    const blocked = vi.fn();
    window.addEventListener('demo-blocked-action', blocked);
    const before = server.handle('GET', '/api/projects').body;

    const reply = server.handle('DELETE', '/api/projects/book-vale');

    expect(reply.status).toBe(403);
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(server.handle('GET', '/api/projects').body).toEqual(before);
    window.removeEventListener('demo-blocked-action', blocked);
  });

  it('answers an engine allowance lookup quietly, with nothing to report', () => {
    const server = createSampleServer();

    const reply = server.handle('GET', '/api/engines/elevenlabs/usage?refresh=true');

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ engine_id: 'elevenlabs', usage: null });
    expect(window.__demoMisses).toEqual([]);
  });

  it('has no engine updates, and says so without a "switched off" notice', () => {
    const server = createSampleServer();
    const blocked = vi.fn();
    window.addEventListener('demo-blocked-action', blocked);

    const opened = server.handle('POST', '/api/engines/updates/check', { force: false });
    const listed = server.handle('GET', '/api/engines/updates');

    expect(opened.status).toBe(200);
    expect(opened.body.updates).toEqual([]);
    expect(listed.body).toEqual({ status_version: 1, updates: [], checked_at: null, last_check_failed: false });
    expect(blocked).not.toHaveBeenCalled();
    expect(window.__demoMisses).toEqual([]);
    window.removeEventListener('demo-blocked-action', blocked);
  });

  it('adds Insights up from the sample library, with no render history to report', () => {
    const server = createSampleServer();
    const projects = Object.values(server.handle('GET', '/api/projects').body) as Array<{ id: string }>;
    const chapters = projects.flatMap((project) => server.handle('GET', `/api/projects/${project.id}/chapters`).body as Array<Record<string, any>>);
    const done = chapters.filter((chapter) => chapter.audio_status === 'done');

    const { library, render_speed, voices } = server.handle('GET', '/api/system/insights').body;

    expect(projects.length).toBeGreaterThan(0);
    expect(library.books).toBe(projects.length);
    expect(library.chapters).toBe(chapters.length);
    expect(library.chapters_rendered).toBe(done.length);
    expect(library.words_rendered).toBe(done.reduce((sum, chapter) => sum + (chapter.word_count ?? 0), 0));
    expect(render_speed).toEqual([]);
    expect(voices).toEqual([]);
  });

  it.each([
    '/api/projects/book-vale/finishing',
    '/api/projects/book-vale/chapters/any-chapter/assets/loudness',
  ])('has no answer for %s and does not count it as a missing one', (path) => {
    const server = createSampleServer();

    const reply = server.handle('GET', path);

    expect(reply.status).toBe(404);
    expect(window.__demoMisses).toEqual([]);
  });

  it.each([
    ['/api/audition', { text: 'A line.', voices: ['A', 'B'] }],
    ['/api/projects/book-vale/lexicon/preview', { text: 'ROH-an' }],
    ['/api/projects/book-vale/template', { name: 'Saga' }],
  ])('switches %s off and says so', (path, body) => {
    const server = createSampleServer();
    const blocked = vi.fn();
    window.addEventListener('demo-blocked-action', blocked);

    const reply = server.handle('POST', path, body);

    expect(reply.status).toBe(403);
    expect(reply.body.message).toContain('demo');
    expect(blocked).toHaveBeenCalledTimes(1);
    window.removeEventListener('demo-blocked-action', blocked);
  });

  it('holds no interrupted jobs, so the resume-or-discard dialog never opens', () => {
    const server = createSampleServer();

    const reply = server.handle('GET', '/api/processing_queue/interrupted');

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ jobs: [] });
    expect(window.__demoMisses).toEqual([]);
  });

  it('answers a chapter\'s listening notes with none, and refuses a new one', () => {
    const server = createSampleServer();

    const reply = server.handle('GET', '/api/chapters/any-chapter/notes');

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ version: 1, notes: [] });
    expect(window.__demoMisses).toEqual([]);
    expect(server.handle('POST', '/api/chapters/any-chapter/notes', { segment_id: 's', text: 'x' }).status).toBe(403);
  });

  it('answers Casting Call with no suggestions, and refuses an accept', () => {
    const server = createSampleServer();

    const reply = server.handle('GET', '/api/chapters/any-chapter/casting-suggestions');

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ version: 2, characters: [], lines: [] });
    expect(window.__demoMisses).toEqual([]);
    expect(server.handle('POST', '/api/chapters/any-chapter/casting-suggestions/accept', { suggestion_ids: ['a'] }).status).toBe(403);
  });

  it('refuses a voice export and says so, instead of counting it as a missing answer', () => {
    const server = createSampleServer();
    const blocked = vi.fn();
    window.addEventListener('demo-blocked-action', blocked);

    const reply = server.handle('GET', '/api/voices/Mara%20Bright/bundle/download?include_source_wavs=false');

    expect(reply.status).toBe(403);
    expect(reply.body.message).toContain('demo');
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(window.__demoMisses).toEqual([]);
    window.removeEventListener('demo-blocked-action', blocked);
  });

  it('gives a rendered line its recording, and a changed line none', () => {
    vi.useFakeTimers();
    const server = createSampleServer();
    const span = () => server.handle('GET', '/api/chapters/ch-thread-1/script-view').body.spans[0];
    const render = () => {
      server.handle('POST', '/api/segments/generate', { segment_ids: 'seg-thread-1-01' });
      vi.advanceTimersByTime(STEP_MS * 5);
    };

    render();
    expect(span().status).toBe('rendered');
    expect(server.clipsOf('ch-thread-1')).toEqual([span().audio_file_path]);
    expect(addressOf(span().audio_file_path)).toBeTruthy();

    server.handle('PUT', '/api/segments/seg-thread-1-01', { text_content: 'Her aunt kept it.', audio_status: 'unprocessed' });
    render();
    expect(span()).toMatchObject({ status: 'rendered', audio_file_path: NO_SOUND });
    expect(server.handle('GET', '/api/chapters/ch-thread-1').body.text_content).toBe('Her aunt kept it.');
    vi.useRealTimers();
  });

  it('keeps text typed in Write, and cuts the chapter into lines again', () => {
    const server = createSampleServer();
    const blocked = vi.fn();
    window.addEventListener('demo-blocked-action', blocked);
    const chapter = () => server.handle('GET', '/api/chapters/ch-vale-1').body;
    const lines = () => server.handle('GET', '/api/chapters/ch-vale-1/segments').body.segments;
    const kept = lines()[1];
    const text = `${chapter().text_content} The hinge sang.`;

    const reply = server.handle('PUT', '/api/chapters/ch-vale-1', { text_content: text, base_revision: chapter().text_revision });

    expect(reply.status).toBe(200);
    expect(blocked).not.toHaveBeenCalled();
    expect(chapter().text_content).toBe(text);
    expect(lines().map((line: any) => line.text_content).join('')).toBe(text);
    expect(lines().at(-1)).toMatchObject({ text_content: 'The hinge sang.', audio_status: 'unprocessed' });
    // A line that was not touched keeps its recording.
    expect(lines()[1]).toMatchObject({ id: kept.id, audio_status: 'done', audio_file_path: kept.audio_file_path });
    const view = server.handle('GET', '/api/chapters/ch-vale-1/script-view').body;
    expect(view.spans.map((span: any) => span.id)).toEqual(lines().map((line: any) => line.id));
    expect(server.handle('GET', '/api/projects/book-vale/chapters').body.find((item: any) => item.id === 'ch-vale-1'))
      .toMatchObject({ text_content: text, total_segments_count: 5, done_segments_count: 4, audio_status: 'unprocessed' });
    window.removeEventListener('demo-blocked-action', blocked);
  });

  it('refuses a text save made from older text, as the real server does', () => {
    const server = createSampleServer();
    const old = server.handle('GET', '/api/chapters/ch-vale-1').body.text_revision;
    server.handle('PUT', '/api/chapters/ch-vale-1', { text_content: 'One.', base_revision: old });

    expect(server.handle('PUT', '/api/chapters/ch-vale-1', { text_content: 'Two.', base_revision: old }).status).toBe(409);
    expect(server.handle('GET', '/api/chapters/ch-vale-1').body.text_content).toBe('One.');
  });

  it('still refuses a chapter change that is not a text save', () => {
    const server = createSampleServer();
    expect(server.handle('PUT', '/api/chapters/ch-vale-1', { title: 'Other' }).status).toBe(403);
  });

  it('has a recording of every line it shows, in every voice', () => {
    const server = createSampleServer();
    const books: string[] = server.handle('GET', '/api/projects').body.map((book: any) => book.id);
    const chapters = books.flatMap(id => server.handle('GET', `/api/projects/${id}/chapters`).body.map((chapter: any) => chapter.id));
    for (const id of chapters) {
      for (const line of server.handle('GET', `/api/chapters/${id}/segments`).body.segments) {
        for (const voice of ['Warm Narrator', 'Mara Bright', 'Old Tom']) {
          expect(addressOf(soundOf({ ...line, speaker_profile_name: voice })), `${voice}: ${line.text_content}`).toBeTruthy();
        }
      }
    }
  });

  it('renders the job dragged to the top first, even when the other was queued earlier', () => {
    vi.useFakeTimers();
    const server = createSampleServer();
    server.handle('POST', '/api/generation/pause');
    const queue = (chapter: string) => server.handle('POST', '/api/processing_queue', { project_id: 'book-vale', chapter_id: chapter }).body.queue_id;
    const earlier = queue('ch-vale-2');
    vi.advanceTimersByTime(5);
    const later = queue('ch-vale-3');
    server.handle('PUT', '/api/processing_queue/reorder', { queue_ids: [later, earlier] });
    server.handle('POST', '/api/generation/resume');

    vi.advanceTimersByTime(STEP_MS);

    const status = (id: string) => server.handle('GET', '/api/processing_queue').body.find((row: any) => row.id === id).status;
    expect([status(later), status(earlier)]).toEqual(['preparing', 'queued']);
    vi.useRealTimers();
  });

  it('takes no longer to render however often the scene is paused', () => {
    vi.useFakeTimers();
    const server = createSampleServer();
    const id = server.handle('POST', '/api/processing_queue', { project_id: 'book-vale', chapter_id: 'ch-vale-2' }).body.queue_id;
    const status = () => server.handle('GET', '/api/processing_queue').body.find((row: any) => row.id === id).status;

    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(STEP_MS / 4 - 1);
      server.hold(true);
      vi.advanceTimersByTime(STEP_MS * 5);
      server.hold(false);
    }
    expect(status()).toBe('queued');
    vi.advanceTimersByTime(4);

    expect(status()).toBe('preparing');
    vi.useRealTimers();
  });

  it('gives a new job a whole step after the one that was held is cancelled', () => {
    vi.useFakeTimers();
    const server = createSampleServer();
    const queue = (chapter: string) => server.handle('POST', '/api/processing_queue', { project_id: 'book-vale', chapter_id: chapter }).body.queue_id;
    const cancelled = queue('ch-vale-2');
    vi.advanceTimersByTime(STEP_MS - 10);
    server.hold(true);
    server.handle('DELETE', `/api/processing_queue/${cancelled}`);
    server.hold(false);

    const next = queue('ch-vale-3');
    vi.advanceTimersByTime(STEP_MS - 10);

    expect(server.handle('GET', '/api/processing_queue').body.find((row: any) => row.id === next).status).toBe('queued');
    vi.useRealTimers();
  });
});
