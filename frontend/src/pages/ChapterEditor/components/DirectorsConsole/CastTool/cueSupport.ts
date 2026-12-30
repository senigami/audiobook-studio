import type { Character, ScriptSpan, Speaker, SpeakerProfile, TtsEngine } from '@/types';
import type { PerformanceAnnotation } from '@/types/performanceScript';
import { getDefaultEngineId, getVoiceProfileEngine } from '@/utils/voiceProfiles';

/** The profile the render would read for a stored voice name, which may name no variant. */
function profileForName(name: string, profiles: SpeakerProfile[], speakers: Speaker[]): SpeakerProfile | undefined {
  const named = (wanted: string) => profiles.find((candidate) => candidate.name === wanted);
  const exact = named(name);
  if (exact) return exact;
  const speaker = speakers.find((candidate) => candidate.id === name || candidate.name === name);
  const prefix = `${speaker?.name ?? name} - `;
  return (speaker?.default_profile_name ? named(speaker.default_profile_name) : undefined)
    ?? profiles.filter((candidate) => candidate.name.startsWith(prefix)).sort((a, b) => a.name.localeCompare(b.name))[0];
}

/** A voice's own saved value overrides the engine's on every render, even an empty one. */
function withVoiceSetting(engine: TtsEngine | null, profile: SpeakerProfile | undefined): TtsEngine | null {
  const support = engine?.cue_support;
  const key = support?.setting;
  if (!engine || !support || !key || !profile?.settings || !(key in profile.settings)) return engine;
  const current = String(profile.settings[key] || support.default || '');
  return {
    ...engine,
    cue_support: {
      ...support,
      status: support.values?.includes(current) ? 'acts' : 'needs_setting',
      current,
      current_label: support.labels?.[current] || current,
      voice: profile.name,
    },
  };
}

/**
 * The engine that will read a line (its own voice, else its character's, else
 * the chapter's), with cue support as that voice is set up.
 */
export function engineForSpan(
  span: ScriptSpan,
  characters: Character[],
  speakerProfiles: SpeakerProfile[],
  fallbackVoice: string | null | undefined,
  engines: TtsEngine[],
  speakers: Speaker[],
): TtsEngine | null {
  const name = span.speaker_profile_name
    || characters.find((character) => character.id === span.character_id)?.speaker_profile_name
    || fallbackVoice;
  const profile = name ? profileForName(name, speakerProfiles, speakers) : undefined;
  const engineId = getVoiceProfileEngine(profile) || getDefaultEngineId(engines);
  return withVoiceSetting(engines.find((engine) => engine.engine_id === engineId) ?? null, profile);
}

const FIELD_NAMES: Record<string, string> = {
  pace: 'pace',
  pitch: 'pitch',
  volume: 'that volume',
  emotion: 'that emotion',
  acting_note: 'the acting note',
  pause_before_ms: 'pauses',
  pause_after_ms: 'pauses',
  intensity: 'the intensity',
};

const DEFAULT_INTENSITY = 0.5;
const PLAIN_SPEED = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)\s*[x%]*\s*$/i;

/** A speed that changes nothing, so no direction is sent for it. A bare number from 10 up is a percent. */
function isNormalSpeed(value: string): boolean {
  const raw = value.trim();
  const number = parseFloat(raw);
  const percent = raw.endsWith('%') || (!/x$/i.test(raw) && Math.abs(number) >= 10);
  if (!percent) return number === 1;
  return /^[+-]/.test(raw) ? number === 0 : number === 100;
}

/** Typed text no engine can turn into a direction: no letters, or a speed mixed with words. */
function saysNothing(name: string, value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (name === 'pace' && /\d/.test(value)) return !PLAIN_SPEED.test(value) || isNormalSpeed(value);
  return ['pace', 'volume', 'emotion', 'acting_note'].includes(name) && !/\p{L}|\d/u.test(value)
    || name === 'acting_note' && !/\p{L}/u.test(value);
}

/** The cue's set fields, split by whether the engine declares it can act them. */
function splitCue(performance: PerformanceAnnotation | null | undefined, unsupported: string[]) {
  const delivery = performance?.delivery;
  const fields = {
    pace: delivery?.pace,
    pitch: delivery?.pitch,
    volume: delivery?.volume,
    pause_before_ms: delivery?.pause_before_ms,
    pause_after_ms: delivery?.pause_after_ms,
    emotion: performance?.emotion?.primary,
    acting_note: performance?.acting_note,
    // The editor writes the default with every emotion; only a chosen value is worth a note.
    intensity: performance?.emotion?.intensity === DEFAULT_INTENSITY ? undefined : performance?.emotion?.intensity,
  };
  const dropped: string[] = [];
  let acted = 0;
  for (const [name, value] of Object.entries(fields)) {
    if (value == null || value === '') continue;
    const empty = saysNothing(name, value);
    if (empty || unsupported.includes(name) || (unsupported.includes(`${name}_number`) && /\d/.test(String(value)))) {
      dropped.push(empty && name === 'pace' ? 'that pace' : FIELD_NAMES[name]);
    } else if (name !== 'intensity') acted += 1;
  }
  return { dropped: [...new Set(dropped)].join(' or '), acted };
}

/** Why nothing in this cue will be acted, or null when some of it is (or the engine has not said). */
export function cueIgnoredReason(engine: TtsEngine | null, performance: PerformanceAnnotation | null | undefined): string | null {
  const support = engine?.cue_support;
  if (!engine || !support) return null;
  if (support.status === 'needs_setting' && support.voice) {
    return `This voice is set to ${support.current_label}, which can\u2019t act cues, so this line will read normally.`;
  }
  if (support.status !== 'acts') {
    const subject = support.status === 'needs_setting' ? support.current_label : engine.display_name;
    return `${subject} can\u2019t act cues, so this line will read normally.`;
  }
  const { dropped, acted } = splitCue(performance, support.unsupported ?? []);
  if (!dropped || acted) return null;
  return `${support.current_label || engine.display_name} can\u2019t act ${dropped}, so this line will read normally.`;
}

/** The part of an otherwise acted cue that will be ignored, or null. */
export function cuePartialNote(engine: TtsEngine | null, performance: PerformanceAnnotation | null | undefined): string | null {
  const support = engine?.cue_support;
  if (!engine || support?.status !== 'acts') return null;
  const { dropped, acted } = splitCue(performance, support.unsupported ?? []);
  if (!dropped || !acted) return null;
  return `${support.current_label || engine.display_name} can\u2019t act ${dropped}, so that part is ignored.`;
}

export function cueNotReadyNote(engine: TtsEngine | null): string | null {
  if (!engine || (engine.enabled !== false && (!engine.status || engine.status === 'ready'))) return null;
  return `${engine.display_name} isn\u2019t ready, so this line can\u2019t be rendered yet. Check the Engines page.`;
}

interface SwitchCalls {
  updateEngineSettings: (engineId: string, settings: Record<string, string>) => Promise<{ verification_cleared?: boolean }>;
  verifyEngine: (engineId: string) => Promise<{ ok?: boolean }>;
  updateVoiceSettings: (voiceName: string, settings: Record<string, string>) => Promise<unknown>;
  fetchEngineBusy: (engineId: string) => Promise<boolean>;
}

export const BUSY_NOTE = 'Wait for the renders in the queue to finish, or cancel them, before switching.';

/**
 * Switches to the recommended value: on the voice alone when its own saved value
 * is in the way, else on the engine, verified as the Engines page does. When the
 * engine does not verify, the old value goes back so nobody is left unable to render.
 */
export async function switchCueSetting(calls: SwitchCalls, engine: TtsEngine): Promise<void> {
  const support = engine.cue_support;
  if (!support?.setting || !support.recommended) return;
  const { setting, recommended, recommended_label: wanted, current, current_label: before, voice } = support;
  if (voice) {
    await calls.updateVoiceSettings(voice, { [setting]: recommended }).catch(() => {
      throw new Error('Could not save this voice\u2019s model. Nothing changed.');
    });
    return;
  }
  // Saving clears verification until the check passes, and waiting lines would fail meanwhile.
  if (await calls.fetchEngineBusy(engine.engine_id)) throw new Error(BUSY_NOTE);
  const save = async (value: string) => {
    const saved = await calls.updateEngineSettings(engine.engine_id, { [setting]: value });
    if (!saved?.verification_cleared) return true;
    return calls.verifyEngine(engine.engine_id).then((result) => Boolean(result?.ok), () => false);
  };
  if (await save(recommended)) return;
  const restored = await save(current ?? '').catch(() => false);
  throw new Error(restored
    ? `${wanted} didn\u2019t work with this key. Still using ${before}.`
    : `${wanted} didn\u2019t work with this key, and ${before} could not be checked again. Check the Engines page.`);
}
