import type { Character, ScriptSpan, SpeakerProfile, TtsEngine } from '@/types';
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

/** Why this engine will ignore a cue, or null when it acts it (or has not said). */
export function cueIgnoredReason(engine: TtsEngine | null): string | null {
  const support = engine?.cue_support;
  if (!engine || !support || support.status === 'acts') return null;
  const subject = support.status === 'needs_setting' ? support.current_label : engine.display_name;
  return `${subject} can\u2019t act cues, so this line will read normally.`;
}
