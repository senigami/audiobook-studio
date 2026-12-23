import { describe, expect, it } from 'vitest';
import { NO_READY_ENGINE_REASON, castRenderAction, hostRenderBlockedReason } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/renderAction';
import type { SpeakerProfile, TtsEngine } from '@/types';

describe('castRenderAction', () => {
  it('names the action for each render state', () => {
    expect(castRenderAction('Queue', 'Queue Chapter')).toEqual({ label: 'Render chapter' });
    expect(castRenderAction('Rebuild', '')).toEqual({ label: 'Re-render chapter' });
    expect(castRenderAction('Complete', '')).toEqual({ label: 'Complete render' });
  });

  it('keeps the Render chapter verb when no engine is on and ready, and gives the reason', () => {
    expect(castRenderAction('Disabled', 'whatever')).toEqual({ label: 'Render chapter', blockedReason: NO_READY_ENGINE_REASON });
  });

  it('keeps the verb when the chapter voice is unavailable, with the hook’s reason or a plain fallback', () => {
    expect(castRenderAction('Unavailable', 'XTTS is turned off.')).toEqual({ label: 'Render chapter', blockedReason: 'XTTS is turned off.' });
    expect(castRenderAction('Unavailable', '')).toEqual({ label: 'Render chapter', blockedReason: 'The chapter voice is unavailable.' });
  });
});

describe('hostRenderBlockedReason', () => {
  const ready = { engine_id: 'xtts', enabled: true, status: 'ready' } as TtsEngine;
  const off = { engine_id: 'voxtral', enabled: false, status: 'ready' } as TtsEngine;
  const profiles = [
    { name: 'Cora', engine: 'xtts' },
    { name: 'Bram', engine: 'voxtral' },
  ] as SpeakerProfile[];

  it('names no ready engine first', () => {
    expect(hostRenderBlockedReason({ engines: [off], speakerProfiles: profiles, projectVoiceStatus: { enabled: true, message: null }, chapterVoice: null }))
      .toBe(NO_READY_ENGINE_REASON);
  });

  it('checks the book voice when the chapter has none', () => {
    expect(hostRenderBlockedReason({ engines: [ready, off], speakerProfiles: profiles, projectVoiceStatus: { enabled: false, message: 'Bram is off.' }, chapterVoice: null }))
      .toBe('Bram is off.');
  });

  it('checks the chapter’s own voice when it has one, whatever the book voice is', () => {
    const reason = hostRenderBlockedReason({ engines: [ready, off], speakerProfiles: profiles, projectVoiceStatus: { enabled: true, message: null }, chapterVoice: 'Bram' });
    expect(reason).toBeTruthy();
    expect(hostRenderBlockedReason({ engines: [ready, off], speakerProfiles: profiles, projectVoiceStatus: { enabled: false, message: 'Bram is off.' }, chapterVoice: 'Cora' }))
      .toBeUndefined();
  });
});
