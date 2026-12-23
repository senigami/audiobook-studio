import type { SpeakerProfile, TtsEngine } from '@/types';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';

/**
 * Maps the chapter's queue state (useStudioChapter's queueButtonLabel and
 * queueButtonTitle) to the status bar's Render button. A blocked render keeps
 * its verb ("Render chapter"), is disabled, and carries the reason for the
 * banner above the text (M3); the label never names a state such as
 * "Disabled".
 */
export interface CastRenderAction {
  label: string;
  blockedReason?: string;
}


// Covers engines that are off and engines that are on but not yet ready
// (unverified, still installing), which the same check counts.
export const NO_READY_ENGINE_REASON = 'No voice engine is on and ready. Open Engines to turn one on or finish setting it up.';

export function castRenderAction(queueButtonLabel: string, queueButtonTitle: string): CastRenderAction {
  switch (queueButtonLabel) {
    case 'Rebuild':
      return { label: 'Re-render chapter' };
    case 'Complete':
      return { label: 'Complete render' };
    case 'Queue':
      return { label: 'Render chapter' };
    case 'Disabled':
      return { label: 'Render chapter', blockedReason: NO_READY_ENGINE_REASON };
    case 'Unavailable':
      return { label: 'Render chapter', blockedReason: queueButtonTitle || 'The chapter voice is unavailable.' };
    default:
      return { label: queueButtonLabel };
  }
}

interface HostRenderInputs {
  engines: TtsEngine[];
  speakerProfiles: SpeakerProfile[];
  /** The book voice's engine status (useBookData's projectVoiceStatus). */
  projectVoiceStatus: { enabled: boolean; message: string | null };
  /** The chapter's own voice, when it overrides the book voice. */
  chapterVoice: string | null | undefined;
}

/**
 * Why the chapter cannot render, for the modes that do not work it out
 * themselves (Cast does, through useStudioChapter). Same rules: no ready
 * engine first, then the voice the chapter renders with, which is its own
 * voice when it has one and the book voice otherwise.
 */
export function hostRenderBlockedReason({ engines, speakerProfiles, projectVoiceStatus, chapterVoice }: HostRenderInputs): string | undefined {
  if (engines.length > 0 && !engines.some((engine) => engine.enabled && engine.status === 'ready')) {
    return NO_READY_ENGINE_REASON;
  }
  if (chapterVoice) {
    const status = resolveVoiceEngineStatus(chapterVoice, engines, speakerProfiles);
    return status.enabled ? undefined : status.message || 'The chapter voice is unavailable.';
  }
  return projectVoiceStatus.enabled ? undefined : projectVoiceStatus.message || undefined;
}
