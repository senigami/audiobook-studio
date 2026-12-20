import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureProfileForVoice } from '@/pages/Book/studio/addVoiceActions';
import { onHomeDataRefreshRequest } from '@/utils/homeDataRefresh';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ensureProfileForVoice', () => {
  it('a stock voice is added to the library and the shared voice lists are asked to reload', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ profile_name: 'Rachel' }) })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const refresh = vi.fn();
    const stop = onHomeDataRefreshRequest(refresh);

    const name = await ensureProfileForVoice({ kind: 'stock', engineId: 'elevenlabs', voiceId: 'v1', name: 'Rachel', engineLabel: 'ElevenLabs', previewUrl: null });
    stop();

    expect(name).toBe('Rachel');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([1, 2])('deletes the created profile when setup step %i fails', async (failedStep) => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ profile_name: 'Rachel' }) });
    if (failedStep === 2) fetchMock.mockResolvedValueOnce({ ok: true });
    fetchMock.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await expect(ensureProfileForVoice({ kind: 'stock', engineId: 'e', voiceId: 'v', name: 'Rachel', engineLabel: 'E', previewUrl: null })).rejects.toThrow();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/speaker-profiles/Rachel', { method: 'DELETE' });
  });

  it('a library voice needs no request and no reload', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const refresh = vi.fn();
    const stop = onHomeDataRefreshRequest(refresh);
    const name = await ensureProfileForVoice({ kind: 'library', profileName: 'Elena', name: 'Elena', engineLabel: 'XTTS', previewUrl: null });
    stop();
    expect(name).toBe('Elena');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
