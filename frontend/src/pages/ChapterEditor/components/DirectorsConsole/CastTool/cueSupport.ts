import type { Character, ScriptSpan, SpeakerProfile, TtsEngine } from '@/types';
import type { PerformanceAnnotation } from '@/types/performanceScript';
import { getDefaultEngineId, getVoiceProfileEngine } from '@/utils/voiceProfiles';

/** The engine that will read a line: its own voice, else its character's, else the chapter's. */
export function engineForSpan(
  span: ScriptSpan,
  characters: Character[],
  speakerProfiles: SpeakerProfile[],
  fallbackVoice: string | null | undefined,
  engines: TtsEngine[],
): TtsEngine | null {
  const name = span.speaker_profile_name
    || characters.find((character) => character.id === span.character_id)?.speaker_profile_name
    || fallbackVoice;
  const profile = speakerProfiles.find((candidate) => candidate.name === name);
  const engineId = getVoiceProfileEngine(profile) || getDefaultEngineId(engines);
  return engines.find((engine) => engine.engine_id === engineId) ?? null;
}

const FIELD_NAMES: Record<string, string> = {
  pace: 'pace',
  pitch: 'pitch',
  volume: 'that volume',
  emotion: 'that emotion',
  acting_note: 'the acting note',
  pause_before_ms: 'pauses',
  pause_after_ms: 'pauses',
};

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
  };
  const dropped: string[] = [];
  let acted = 0;
  for (const [name, value] of Object.entries(fields)) {
    if (!value) continue;
    if (unsupported.includes(name) || (unsupported.includes(`${name}_number`) && /\d/.test(String(value)))) {
      dropped.push(FIELD_NAMES[name]);
    } else acted += 1;
  }
  return { dropped: [...new Set(dropped)].join(' or '), acted };
}

/** Why nothing in this cue will be acted, or null when some of it is (or the engine has not said). */
export function cueIgnoredReason(engine: TtsEngine | null, performance: PerformanceAnnotation | null | undefined): string | null {
  const support = engine?.cue_support;
  if (!engine || !support) return null;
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
}

/**
 * Saves the recommended setting and verifies it, as the Engines page does. When
 * it does not verify, the old value goes back so nobody is left unable to render.
 */
export async function switchCueSetting(calls: SwitchCalls, engine: TtsEngine): Promise<void> {
  const support = engine.cue_support;
  if (!support?.setting || !support.recommended) return;
  const { setting, recommended, recommended_label: wanted, current, current_label: before } = support;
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
