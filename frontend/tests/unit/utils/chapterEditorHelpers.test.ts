import { describe, expect, it } from 'vitest';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';
import type { SpeakerProfile, TtsEngine } from '@/types';

const profiles = [{ name: 'Mara', engine: 'xtts' }] as unknown as SpeakerProfile[];

function engine(overrides: Partial<TtsEngine>): TtsEngine {
  return {
    engine_id: 'xtts',
    display_name: 'XTTS',
    status: 'ready',
    verified: true,
    enabled: true,
    ...overrides,
  } as TtsEngine;
}

describe('resolveVoiceEngineStatus wording', () => {
  it('sends a turned-off engine to the Engines page', () => {
    const result = resolveVoiceEngineStatus('Mara', [engine({ enabled: false })], profiles);
    expect(result.enabled).toBe(false);
    expect(result.message).toContain('Engines page');
    expect(result.message).not.toContain('Settings');
  });

  it('asks for verification when an enabled engine lost it', () => {
    const result = resolveVoiceEngineStatus(
      'Mara',
      [engine({ status: 'unverified', verified: false })],
      profiles,
    );
    expect(result.enabled).toBe(false);
    expect(result.message).toContain('verif');
    expect(result.message).toContain('Engines page');
    expect(result.message).not.toContain('Settings');
  });

  it('sends a voice without an engine to the Engines page', () => {
    const result = resolveVoiceEngineStatus('Ghost', [engine({})], profiles);
    expect(result.message).toContain('Engines page');
    expect(result.message).not.toContain('Settings');
  });

  it('says an engine is not installed, and where to install it, when the profile names one this install lacks', () => {
    const cloudProfiles = [{ name: 'Mara', engine: 'cloudvoice' }] as unknown as SpeakerProfile[];
    const result = resolveVoiceEngineStatus('Mara', [engine({})], cloudProfiles);
    expect(result.enabled).toBe(false);
    expect(result.message).toContain('not installed');
    expect(result.message).toContain('Install it from the Engines page');
    expect(result.message).not.toContain('turned off');
  });
});
