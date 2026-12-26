import { describe, it, expect, vi, afterEach } from 'vitest';
import { api } from '@/api';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('api error handling — unchecked res.ok', () => {
  it('fetchProjects rejects on 503 rather than returning the error body as data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ status: 'error', message: 'Service Unavailable' }),
      })
    );

    await expect(api.fetchProjects()).rejects.toThrow('Service Unavailable');
  });

  it('getProcessingQueue rejects on 503 rather than returning the error body as data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ status: 'error', message: 'Queue unavailable' }),
      })
    );

    await expect(api.getProcessingQueue()).rejects.toThrow('Queue unavailable');
  });

  it('fetchProject rejects on 404 with a thrown error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ status: 'error', message: 'Project not found' }),
      })
    );

    await expect(api.fetchProject('missing-id')).rejects.toThrow('Project not found');
  });

  it('rejects with the HTTP status, not a JSON parser message, when an error body is HTML', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError("Unexpected token '<', \"<html>\" is not valid JSON");
        },
      })
    );

    const failure = await api.fetchProjects().catch((error: Error & { status?: number }) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('Request failed');
    expect((failure as Error & { status?: number }).status).toBe(502);
  });

  it('rejects a 200 whose body is not JSON with a plain message and the status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected end of JSON input');
        },
      })
    );

    const failure = await api.fetchProjects().catch((error: Error & { status?: number }) => error);
    expect((failure as Error).message).toBe('Unexpected response from the server');
    expect((failure as Error & { status?: number }).status).toBe(200);
  });

  it.each([
    ['saveParallelCap', () => api.saveParallelCap(2)],
    ['saveEngineCap', () => api.saveEngineCap('xtts', 2)],
  ])('%s rejects a 200 body that reports an error instead of resolving it as data', async (_name, call) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ status: 'error', message: 'Cap not saved' }),
      })
    );

    await expect(call()).rejects.toThrow('Cap not saved');
  });
});
