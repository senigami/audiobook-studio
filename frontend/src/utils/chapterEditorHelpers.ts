import { firstStartReason } from '@/utils/firstStart';
import type { TtsEngine, SpeakerProfile } from '@/types';
import { getDefaultVoiceProfileName, getVoiceProfileEngine, formatVoiceEngineLabel } from '@/utils/voiceProfiles';

/**
 * Resolves the engine status and availability message for a given voice.
 */
export const resolveVoiceEngineStatus = (
  voiceName: string | null | undefined,
  engines: TtsEngine[],
  speakerProfiles: SpeakerProfile[]
) => {
  const targetVoice = (voiceName || '').trim();
  if (!targetVoice) {
    return {
      profileName: null as string | null,
      engineId: null as string | null,
      engineLabel: null as string | null,
      enabled: true,
      message: null as string | null,
    };
  }

  if (!engines || engines.length === 0) {
    return {
      profileName: targetVoice,
      engineId: null,
      engineLabel: null,
      enabled: true,
      message: null as string | null,
    };
  }

  const profile = speakerProfiles.find(p => p.name === targetVoice);
  const engineId = getVoiceProfileEngine(profile);
  const engineLabel = formatVoiceEngineLabel(engineId);
  
  if (!profile || !engineId) {
    return {
      profileName: targetVoice,
      engineId: null,
      engineLabel,
      enabled: false,
      missing: !profile && speakerProfiles.length > 0,
      message: `${targetVoice} is unavailable. Choose an available voice or enable its engine on the Engines page.`,
    };
  }

  const engine = engines.find(e => e.engine_id === engineId);
  const enabled = Boolean(engine?.enabled && engine.status === 'ready');

  let message: string | null = null;
  if (!enabled) {
    const waiting = firstStartReason(engine);
    if (waiting) {
      message = waiting;
    } else if (!engine) {
      // The profile names an engine this install does not have (for example one that installs from the Engines page).
      message = `${targetVoice} is a ${engineLabel} voice, but ${engineLabel} is not installed. Install it from the Engines page, or choose an available voice.`;
    } else if (engine.enabled && engine.status === 'unverified') {
      message = `${targetVoice} is a ${engineLabel} voice, but ${engineLabel} needs to be verified. Open the Engines page and press Verify, or choose an available voice.`;
    } else if (engine.enabled) {
      message = `${targetVoice} is a ${engineLabel} voice, but ${engineLabel} is not ready. Open the Engines page to finish its setup, or choose an available voice.`;
    } else {
      message = `${targetVoice} is a ${engineLabel} voice, but ${engineLabel} is turned off. Turn it on from the Engines page, or choose an available voice.`;
    }
  }

  return {
    profileName: targetVoice,
    engineId,
    engineLabel,
    enabled,
    message,
  };
};

/**
 * Downloads a blob as a file.
 */
export const downloadBlob = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};

/**
 * Resolves the default variant name for a character.
 */
export const resolveDefaultVariantName = (
  characterId: string | null,
  characters: import('@/types').Character[],
  speakers: import('@/types').Speaker[],
  speakerProfiles: SpeakerProfile[]
) => {
  if (!characterId || characterId === 'CLEAR_ASSIGNMENT') return null;
  const character = characters.find(c => c.id === characterId);
  if (!character?.speaker_profile_name) return null;
  const speaker = speakers.find(s => s.name === character.speaker_profile_name);
  if (!speaker) return null;
  const variants = (speakerProfiles || []).filter(p => p.speaker_id === speaker.id);
  return getDefaultVoiceProfileName(variants);
};

/**
 * Formats a chapter title for file export.
 */
export const formatExportFilename = (title: string, chapterId: string): string => {
    return title
        .trim()
        .replace(/[^\w.-]+/g, '_')
        .replace(/^_+|_+$/g, '') || `chapter-${chapterId}`;
};
