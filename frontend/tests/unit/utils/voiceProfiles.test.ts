import { describe, it, expect } from 'vitest';
import { buildVoiceOptions, getDefaultEngineId, getDefaultVoiceProfileName, getVoiceDefaultProfile, isDefaultVoiceProfile, resolveBookDefaultVoice } from '@/utils/voiceProfiles';
import type { SpeakerProfile, Speaker, Character, TtsEngine } from '@/types';

describe('voiceProfiles - buildVoiceOptions grouping', () => {
  const mockProfiles: SpeakerProfile[] = [
    { name: 'V1', speaker_id: 's1', is_default: true } as any,
    { name: 'V2', speaker_id: 's2', is_default: false } as any,
    { name: 'Orphan1' } as any,
  ];

  const mockSpeakers: Speaker[] = [
    { id: 's1', name: 'Speaker 1' } as any,
    { id: 's2', name: 'Speaker 2' } as any,
  ];

  const mockEngines: TtsEngine[] = [
    { engine_id: 'xtts', enabled: true, status: 'ready' } as any,
  ];

  it('returns a flat list when no characters are provided', () => {
    const options = buildVoiceOptions(mockProfiles, mockSpeakers, mockEngines);
    // Should have 3 options: Speaker 1, Speaker 2, Orphan1
    expect(options.length).toBe(3);
    expect(options.map(o => o.name)).toContain('Speaker 1');
    expect(options.map(o => o.name)).toContain('Speaker 2');
    expect(options.map(o => o.name)).toContain('Orphan1');
    // No separator
    expect(options.find(o => o.id === 'separator-line')).toBeUndefined();
  });

  it('prioritizes character-assigned voices and adds a separator', () => {
    const characters: Character[] = [
      { name: 'Wizard', speaker_profile_name: 'V2' } as any,
    ];

    const options = buildVoiceOptions(mockProfiles, mockSpeakers, mockEngines, characters);

    // Order should be: Speaker 2, Separator, Speaker 1, Orphan1
    expect(options.length).toBe(4);
    expect(options[0].name).toBe('Wizard');
    expect(options[1].id).toBe('separator-line');
    expect(options[2].name).toBe('Speaker 1');
    expect(options[3].name).toBe('Orphan1');
  });

  it('works with orphan voices assigned to characters', () => {
    const characters: Character[] = [
      { name: 'Narrator', speaker_profile_name: 'Orphan1' } as any,
    ];

    const options = buildVoiceOptions(mockProfiles, mockSpeakers, mockEngines, characters);

    // Order should be: Orphan1, Separator, Speaker 1, Speaker 2
    expect(options.length).toBe(4);
    expect(options[0].name).toBe('Narrator');
    expect(options[1].id).toBe('separator-line');
    expect(options[2].name).toBe('Speaker 1');
    expect(options[3].name).toBe('Speaker 2');
  });

  it('shows no separator if all voices are assigned', () => {
    const characters: Character[] = [
      { name: 'Wizard', speaker_profile_name: 'V1' } as any,
      { name: 'Witch', speaker_profile_name: 'V2' } as any,
      { name: 'Elf', speaker_profile_name: 'Orphan1' } as any,
    ];

    const options = buildVoiceOptions(mockProfiles, mockSpeakers, mockEngines, characters);

    expect(options.length).toBe(3);
    expect(options.find(o => o.id === 'separator-line')).toBeUndefined();
  });

  it('shows no separator if no voices are assigned', () => {
    const characters: Character[] = [
      { name: 'Wizard', speaker_profile_name: 'Unknown' } as any,
    ];

    const options = buildVoiceOptions(mockProfiles, mockSpeakers, mockEngines, characters);

    expect(options.length).toBe(3);
    expect(options.find(o => o.id === 'separator-line')).toBeUndefined();
  });

  it('keeps an unusable assigned voice name clean and says why beside it', () => {
    const characters: Character[] = [
      { name: 'Wizard', speaker_profile_name: 'V1' } as any,
    ];
    // Disable all engines so V1 becomes disabled
    const disabledEngines: TtsEngine[] = [
      { engine_id: 'xtts', enabled: false, status: 'ready' } as any,
    ];
    
    const options = buildVoiceOptions(mockProfiles, mockSpeakers, disabledEngines, characters);
    
    expect(options[0].name).toBe('Wizard');
    expect(options[0].disabled_label).toBe('Engine off');
    expect(options[0].disabled).toBe(true);
  });
});

describe('getDefaultVoiceProfileName', () => {
  it('returns default profile name when it exists', () => {
    const profiles: SpeakerProfile[] = [
      { name: 'V1 - Custom', speaker_id: 's1', is_default: false } as any,
      { name: 'V2', speaker_id: 's2', is_default: true } as any,
    ];
    expect(getDefaultVoiceProfileName(profiles)).toBe('V2');
  });

  it('filters out profiles associated with disabled engines when engines list is provided', () => {
    const profiles: SpeakerProfile[] = [
      { name: 'V1', speaker_id: 's1', is_default: true, engine: 'voxtral' } as any,
      { name: 'V2', speaker_id: 's2', is_default: false, engine: 'xtts' } as any,
    ];

    const engines: TtsEngine[] = [
      { engine_id: 'voxtral', enabled: false, status: 'ready' } as any,
      { engine_id: 'xtts', enabled: true, status: 'ready' } as any,
    ];

    // V1 (default) is disabled, so it should resolve to V2 (first selectable profile)
    expect(getDefaultVoiceProfileName(profiles, engines)).toBe('V2');
  });

  it('returns null if all selectable profiles belong to disabled engines', () => {
    const profiles: SpeakerProfile[] = [
      { name: 'V1', speaker_id: 's1', is_default: true, engine: 'voxtral' } as any,
      { name: 'V2', speaker_id: 's2', is_default: false, engine: 'voxtral' } as any,
    ];

    const engines: TtsEngine[] = [
      { engine_id: 'voxtral', enabled: false, status: 'ready' } as any,
    ];

    expect(getDefaultVoiceProfileName(profiles, engines)).toBeNull();
  });
});

describe('getDefaultEngineId', () => {
  it('ignores disabled or non-ready engines instead of falling back to the first entry', () => {
    const engines: TtsEngine[] = [
      { engine_id: 'voxtral', enabled: false, status: 'needs_setup' } as any,
      { engine_id: 'xtts', enabled: true, status: 'ready' } as any,
    ];

    expect(getDefaultEngineId(engines)).toBe('xtts');
  });

  it('returns an empty string when no enabled ready engine exists', () => {
    const engines: TtsEngine[] = [
      { engine_id: 'voxtral', enabled: false, status: 'needs_setup' } as any,
    ];

    expect(getDefaultEngineId(engines)).toBe('');
  });
});

describe('book default voice', () => {
  // Real shapes from /api/speaker-profiles: Bella first in the list and not the default.
  const profiles = [
    { name: 'Bella', speaker_id: 's1', variant_name: null, is_default: false, engine: 'elevenlabs' },
    { name: 'Dark Fantasy', speaker_id: 's2', variant_name: null, is_default: true, engine: 'xtts' },
  ] as unknown as SpeakerProfile[];

  it('picks the profile the API flags as default, not the first name without a dash', () => {
    expect(getDefaultVoiceProfileName(profiles)).toBe('Dark Fantasy');
  });

  it("keeps a speaker's base profile as its default variant when it is not the app default", () => {
    // Per-speaker variant lists (NarratorCard, CastPalette, AddVoiceSheet) and
    // VariantEditor's rename branch ask "is this the speaker's own default",
    // not "is this the app-wide default voice".
    const variants = [
      { name: 'Bella - Angry', speaker_id: 's1', variant_name: 'Angry', is_default: false, engine: 'xtts' },
      { name: 'Bella', speaker_id: 's1', variant_name: null, is_default: false, engine: 'xtts' },
    ] as unknown as SpeakerProfile[];
    expect(isDefaultVoiceProfile(variants[1])).toBe(true);
    expect(isDefaultVoiceProfile(variants[0])).toBe(false);
    expect(getDefaultVoiceProfileName(variants)).toBe('Bella');
  });

  it('resolves the project voice, then the global setting, else nothing', () => {
    expect(resolveBookDefaultVoice('Bella', 'Dark Fantasy')).toBe('Bella');
    expect(resolveBookDefaultVoice('', 'Dark Fantasy')).toBe('Dark Fantasy');
    expect(resolveBookDefaultVoice(null, null)).toBe('');
  });
});

describe('getVoiceDefaultProfile', () => {
    const p = (name: string, extra: object = {}) => ({ name, wav_count: 1, speed: 1, is_default: false, preview_url: null, ...extra }) as SpeakerProfile;

    it('prefers the variant marked as the voice default, then the base variant, then the first', () => {
        expect(getVoiceDefaultProfile([p('A - Warm'), p('A - Loud', { is_variant_default: true })])?.name).toBe('A - Loud');
        expect(getVoiceDefaultProfile([p('A - Warm', { variant_name: 'Warm' }), p('A', { variant_name: 'Default' })])?.name).toBe('A');
        expect(getVoiceDefaultProfile([p('A - Warm', { variant_name: 'Warm' }), p('A - Loud', { variant_name: 'Loud' })])?.name).toBe('A - Warm');
        expect(getVoiceDefaultProfile([])).toBeUndefined();
    });
});

describe('voiceProfiles - why a voice cannot be used', () => {
  const profiles = [{ name: 'V1', speaker_id: 's1' } as any, { name: 'Lone' } as any];
  const speakers = [{ id: 's1', name: 'Speaker 1' } as any];
  const engine = (over: Partial<TtsEngine>) => ({
    engine_id: 'alpha', display_name: 'Alpha', enabled: true, status: 'ready',
    settings_schema: { properties: { api_key: { type: 'string', secret: true } } },
    behavior: { required_settings: [{ name: 'api_key' }] }, current_settings: { api_key: '***' },
    ...over,
  }) as unknown as TtsEngine;
  const named = profiles.map((p) => ({ ...p, engine: 'alpha' }));

  it.each([
    ['Engine off', { enabled: false }],
    ['Needs a key', { status: 'needs_setup', current_settings: { api_key: '' } }],
    ['Needs setup', { status: 'needs_setup' }],
    ['Check failed', { enabled: false, first_start: { version: 1, state: 'failed', error: null } }],
  ] as const)('says %s', (word, over) => {
    const options = buildVoiceOptions(named, speakers, [engine(over as any)]);
    expect(options.map((o) => o.disabled_label)).toEqual([word, word]);
  });

  it('says Not installed when the engine is gone', () => {
    const options = buildVoiceOptions(named, speakers, [engine({ engine_id: 'beta' })]);
    expect(options[0].disabled_label).toBe('Not installed');
  });

  it('says nothing per voice while the first check runs, and names the engine once for the list', () => {
    const waiting = engine({ enabled: false, first_start: { version: 1, state: 'checking', error: null } });
    const options = buildVoiceOptions(named, speakers, [waiting]);
    expect(options.map((o) => [o.disabled_label, o.waiting_on])).toEqual([[undefined, 'Alpha'], [undefined, 'Alpha']]);
  });

  it('never puts the no-entry sign in a voice name', () => {
    const characters = [{ name: 'Wizard', speaker_profile_name: 'V1' } as any];
    const options = buildVoiceOptions(named, speakers, [engine({ enabled: false })], characters);
    expect(options.map((o) => o.name).join(' ')).not.toContain('\u{1F6AB}');
  });
});
