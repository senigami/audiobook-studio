import { describe, expect, it, vi } from 'vitest';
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
});
