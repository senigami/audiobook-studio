/**
 * The words each screen uses for a voice whose engine is on its first check,
 * failed it, or needs a key. Entries are the server's engine shapes.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { VoiceProfileSelect } from '@/pages/ChapterEditor/components/VoiceProfileSelect';
import { GeneralSettingsPanel } from '@/pages/Settings/components/GeneralSettingsPanel';
import { engineStatus } from '@/pages/VoiceLab/components/VoiceSoundSection';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';
import { unusableVoiceWord } from '@/utils/firstStart';
import { blockedVoiceWord, buildVoiceOptions } from '@/utils/voiceProfiles';
import type { TtsEngine } from '@/types';

vi.mock('@/api', () => ({ api: { listVoicesWithMetadata: vi.fn(() => Promise.resolve([])) } }));

const engine = (over: Record<string, unknown> = {}) => ({
  engine_id: 'alpha', display_name: 'Alpha (Local)', enabled: false, verified: false,
  status: 'unverified', resource: {}, behavior: {}, ...over,
}) as unknown as TtsEngine;
const checking = engine({ first_start: { version: 1, state: 'checking', error: null } });
const failed = engine({ first_start: { version: 1, state: 'failed', error: 'x' } });
const profiles = [{ name: 'Aria', speaker_id: 's1', engine: 'alpha', variant_name: 'Default' }] as never[];
const speakers = [{ id: 's1', name: 'Aria' }] as never[];

describe('a missing key', () => {
  const cloud = engine({
    status: 'needs_setup', current_settings: {},
    settings_schema: { required: ['api_key'], properties: { api_key: { secret: true } } },
  });

  it('is named before "off", since the engine cannot be on without it', () => {
    expect(unusableVoiceWord(cloud)).toBe('Needs a key');
    expect(unusableVoiceWord(engine())).toBe('Engine off');
  });

  it.each([[{}], ['api_key'], [5], [true], [null]])('a plugin that declares its required settings as %o breaks nothing', (shape) => {
    const odd = engine({
      behavior: { required_settings: shape },
      settings_schema: { required: shape, properties: { api_key: { secret: true } } },
    });
    expect(buildVoiceOptions(profiles, speakers, [odd])[0].disabled_label).toBe('Engine off');
  });

  it('is named in voice details and in the Settings tooltip too', () => {
    expect(engineStatus('alpha', cloud).label).toBe('Needs a key');
    expect(engineStatus('alpha', engine()).label).toBe('Off');
    expect(buildVoiceOptions(profiles, speakers, [cloud])[0].disabled_reason)
      .toBe('Alpha (Local) needs a key. Add it on the Engines page.');
  });
});

describe('the words for a first check', () => {
  it.each([
    [checking, 'Getting ready', 'Alpha (Local) is getting ready. Voices turn on by themselves.'],
    [failed, 'Check failed', "Alpha (Local) couldn't get ready. Voices can't speak yet."],
  ])('are the same on voice rows, voice details and the book voice', (entry, word, sentence) => {
    expect(blockedVoiceWord({ profiles }, [entry])).toBe(word);
    expect(engineStatus('alpha', entry).label).toBe(word);
    expect(resolveVoiceEngineStatus('Aria', [entry], profiles).message).toBe(sentence);
    expect(buildVoiceOptions(profiles, speakers, [entry])[0].disabled_reason).toBe(sentence);
  });
});

describe('the voice list while the check runs', () => {
  it('has one waiting line and no word on each voice', async () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={buildVoiceOptions(profiles, speakers, [checking])} />);
    fireEvent.click(screen.getByRole('combobox'));

    expect(await screen.findByRole('status')).toHaveTextContent('Alpha (Local) is getting ready. Voices turn on by themselves.');
    expect(within(screen.getByRole('listbox')).queryByText(/Engine off|Getting ready/)).toBeNull();
  });
});

describe('Settings, Default voice', () => {
  const settings = (entry: TtsEngine) => render(
    <GeneralSettingsPanel
      settings={{ safe_mode: true } as never}
      speakerProfiles={profiles}
      speakers={speakers}
      engines={[entry]}
      onRefresh={vi.fn()}
      onShowNotification={vi.fn()}
    />,
  );

  it('says the engine is getting ready under the setting', () => {
    settings(checking);
    expect(screen.getByText(/Alpha \(Local\) is getting ready\. Voices turn on by themselves\./)).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Aria' })).toBeTruthy();
  });

  it('says why in brackets after a voice that cannot be chosen', () => {
    settings(failed);
    expect(screen.getByRole('option', { name: 'Aria (Check failed)' })).toBeTruthy();
  });
});
