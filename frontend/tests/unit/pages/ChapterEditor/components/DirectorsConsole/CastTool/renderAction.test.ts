import { describe, expect, it } from 'vitest';
import { NO_READY_ENGINE_REASON, castRenderAction, hostRenderBlockedReason, hostRenderState, isRenderUpToDate } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/renderAction';
import type { Chapter, SpeakerProfile, TtsEngine } from '@/types';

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

// #608: modes without their own render use the same words as Cast.
describe('hostRenderState', () => {
  it('matches Cast: final render means Re-render chapter with a confirm', () => {
    expect(hostRenderState({ audio_file_path: 'c1.wav' })).toEqual({ label: 'Re-render chapter', rebuild: true });
    expect(hostRenderState({ audio_file_path: null, has_mp3: true })).toEqual({ label: 'Re-render chapter', rebuild: true });
  });

  it('reads Complete render with some lines rendered, Render chapter with none', () => {
    expect(hostRenderState({ audio_file_path: null, done_segments_count: 3 })).toEqual({ label: 'Complete render', rebuild: false });
    expect(hostRenderState({ audio_file_path: null, done_segments_count: 0 })).toEqual({ label: 'Render chapter', rebuild: false });
    expect(hostRenderState(null)).toEqual({ label: 'Render chapter', rebuild: false });
  });
});

describe('isRenderUpToDate', () => {
  const rendered = { audio_status: 'done', has_wav: true, audio_generated_at: 20, text_last_modified: 10, char_count: 5 } as Chapter;

  it('is true only for a render nothing has changed since', () => {
    expect(isRenderUpToDate(rendered)).toBe(true);
    expect(isRenderUpToDate({ ...rendered, text_last_modified: 30 })).toBe(false);
    expect(isRenderUpToDate({ ...rendered, audio_status: 'error' })).toBe(false);
    expect(isRenderUpToDate({ ...rendered, audio_status: 'unprocessed', has_wav: false })).toBe(false);
    expect(isRenderUpToDate(undefined)).toBe(false);
  });
});
