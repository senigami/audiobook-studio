import type { Chapter, SpeakerProfile, TtsEngine } from '@/types';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';
import { deriveChapterLifecycle } from '@/pages/Book/lib/chapterLifecycle';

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

/** What the confirm asks before a rebuild; Cast's useStudioChapter asks the same. */
export const REBUILD_CONFIRM = {
  title: 'Requeue Completed Chapter',
  message: 'All audio for this chapter is already complete. Rebuilding will delete the existing final render and regenerate from the current segments. Continue?',
  confirmText: 'Yes, Rebuild It',
} as const;

/** Characters above which a render asks first (#619); the same in every mode. */
export const LARGE_CHAPTER_CHAR_THRESHOLD = 50_000;

export function isLargeChapter(charCount: number | null | undefined): boolean {
  return (charCount ?? 0) > LARGE_CHAPTER_CHAR_THRESHOLD;
}

/** Cast's Large Chapter Warning; Write, Revise and Listen ask the same (#619). */
export function largeChapterConfirm(charCount: number) {
  return {
    title: 'Large Chapter Warning',
    message: `Chapter is long (${charCount.toLocaleString()} chars). Queue anyway?`,
    confirmText: 'Yes, Queue It',
  } as const;
}

/**
 * True when a render would only repeat the audio the chapter already has, so
 * the Render button can stay quiet. A chapter changed or failed since its
 * render is not up to date.
 */
export function isRenderUpToDate(chapter: Chapter | null | undefined): boolean {
  return Boolean(chapter) && deriveChapterLifecycle(chapter!) === 'Rendered';
}

export interface HostRenderState {
  label: string;
  /** The chapter already has its final render, so rendering means a rebuild that asks first. */
  rebuild: boolean;
}

type ChapterRenderFields = Partial<Pick<Chapter, 'audio_file_path' | 'done_segments_count' | 'has_wav' | 'has_mp3' | 'has_m4a'>>;

/**
 * The Render button for the modes that do not report their own (#608). Uses
 * the same states and words as Cast: a chapter with its final render reads
 * "Re-render chapter" and rebuilds after a confirm, one with some rendered
 * lines reads "Complete render", any other "Render chapter".
 */
export function hostRenderState(chapter: ChapterRenderFields | null | undefined): HostRenderState {
  const hasRenderedOutput = Boolean(chapter?.audio_file_path || chapter?.has_wav || chapter?.has_mp3 || chapter?.has_m4a);
  const queueLabel = hasRenderedOutput ? 'Rebuild' : (chapter?.done_segments_count ?? 0) > 0 ? 'Complete' : 'Queue';
  return { label: castRenderAction(queueLabel, '').label, rebuild: hasRenderedOutput };
}
