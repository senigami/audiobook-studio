import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/index';

describe('api.saveScriptAssignments', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as any;
  });

  it.each([[1, true], [3000, false]])('lets a save of %i lines outlive the page when a browser allows it', async (lines, keepalive) => {
    const span_ids = Array.from({ length: lines }, (_, i) => `segment-${i}-0123456789`);
    await api.saveScriptAssignments('c1', { assignments: [{ span_ids, character_id: null, speaker_profile_name: null }] } as never);
    expect((global.fetch as any).mock.calls[0][1].keepalive).toBe(keepalive);
  });
});
