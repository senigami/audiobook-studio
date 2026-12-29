import { describe, expect, it, vi } from 'vitest';
import { STEP_MS } from '@/demo/sampleServer/renders';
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
