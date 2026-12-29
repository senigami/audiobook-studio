import type { PerformanceAnnotation } from '@/types/performanceScript';

/**
 * Performance cue vocabulary and its one-line display, e.g.
 * `[slowly · low | voice catches]`: delivery on the left, emotion and the
 * acting note on the right. Pure functions; the Cue Editor and the canvas
 * capsule both read from here so the two never disagree.
 */

export interface CuePreset {
  value: string;
  label: string;
  /** How the preset reads inside the capsule. */
  phrase: string;
}

export const PACE_PRESETS: CuePreset[] = [
  { value: 'slow', label: 'Slow', phrase: 'slowly' },
  { value: 'fast', label: 'Fast', phrase: 'quickly' },
];

export const PITCH_PRESETS: CuePreset[] = [
  { value: 'low', label: 'Low', phrase: 'low' },
  { value: 'high', label: 'High', phrase: 'high' },
];

export const VOLUME_PRESETS: CuePreset[] = [
  { value: 'whisper', label: 'Whisper', phrase: 'whispered' },
  { value: 'soft', label: 'Soft', phrase: 'softly' },
  { value: 'loud', label: 'Loud', phrase: 'loudly' },
  { value: 'shout', label: 'Shout', phrase: 'shouted' },
];

export const EMOTION_PRESETS = ['calm', 'happy', 'sad', 'angry', 'afraid', 'surprised', 'tender', 'tense'];

/**
 * A preset value reads as its phrase; anything typed under Other is shown
 * verbatim, since it may be an engine token (0.8x, +15%) that has no phrase.
 */
function phraseFor(value: string | null | undefined, presets: CuePreset[]): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return presets.find((preset) => preset.value === trimmed)?.phrase ?? trimmed;
}

export function isPresetValue(value: string | null | undefined, presets: CuePreset[]): boolean {
  return !value || presets.some((preset) => preset.value === value);
}

export function formatDelivery(performance: PerformanceAnnotation | null | undefined): string {
  const delivery = performance?.delivery;
  if (!delivery) return '';
  const parts = [
    phraseFor(delivery.pace, PACE_PRESETS),
    phraseFor(delivery.pitch, PITCH_PRESETS),
    phraseFor(delivery.volume, VOLUME_PRESETS),
  ];
  if (delivery.pause_before_ms) parts.push(`pause ${delivery.pause_before_ms} ms before`);
  if (delivery.pause_after_ms) parts.push(`pause ${delivery.pause_after_ms} ms after`);
  return parts.filter((part): part is string => Boolean(part)).join(' · ');
}

export function formatDirection(performance: PerformanceAnnotation | null | undefined): string {
  if (!performance) return '';
  return [performance.emotion?.primary?.trim(), performance.acting_note?.trim()]
    .filter((part): part is string => Boolean(part))
    .join(', ');
}

/** `[slowly · low | voice catches]`, `[slowly · low]`, `[voice catches]`, or '' for no cue. */
export function formatCueDisplay(performance: PerformanceAnnotation | null | undefined): string {
  const delivery = formatDelivery(performance);
  const direction = formatDirection(performance);
  if (!delivery && !direction) return '';
  if (delivery && direction) return `[${delivery} | ${direction}]`;
  return `[${delivery || direction}]`;
}

/** Editor field values, flat and string-typed for form inputs. */
export interface CueFormValues {
  emotion: string;
  intensity: number;
  pace: string;
  pitch: string;
  volume: string;
  pauseBeforeMs: string;
  pauseAfterMs: string;
  actingNote: string;
}

export function cueFormFromPerformance(performance: PerformanceAnnotation | null | undefined): CueFormValues {
  const delivery = performance?.delivery;
  return {
    emotion: performance?.emotion?.primary ?? '',
    intensity: performance?.emotion?.intensity ?? 0.5,
    pace: delivery?.pace ?? '',
    pitch: delivery?.pitch ?? '',
    volume: delivery?.volume ?? '',
    pauseBeforeMs: delivery?.pause_before_ms != null ? String(delivery.pause_before_ms) : '',
    pauseAfterMs: delivery?.pause_after_ms != null ? String(delivery.pause_after_ms) : '',
    actingNote: performance?.acting_note ?? '',
  };
}

function parseMs(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * The canonical performance block for the form, or null when every field is
 * empty (saving an empty cue removes it). Shape follows
 * performance-script-format.md; the server validates it again.
 */
export function performanceFromCueForm(form: CueFormValues, original?: PerformanceAnnotation | null): PerformanceAnnotation | null {
  const emotion = form.emotion.trim();
  const pace = form.pace.trim();
  const pitch = form.pitch.trim();
  const volume = form.volume.trim();
  const pauseBefore = parseMs(form.pauseBeforeMs);
  const pauseAfter = parseMs(form.pauseAfterMs);
  const note = form.actingNote.trim();
  const hasDelivery = Boolean(pace || pitch || volume) || pauseBefore != null || pauseAfter != null;
  if (!emotion && !hasDelivery && !note) return null;
  const performance: PerformanceAnnotation = {};
  if (emotion) {
    const intensity = Math.min(1, Math.max(0, Number.isFinite(form.intensity) ? form.intensity : 0.5));
    performance.emotion = { ...original?.emotion, primary: emotion, secondary: original?.emotion?.secondary ?? [], intensity };
  }
  if (hasDelivery) {
    performance.delivery = {
      ...original?.delivery,
      pace: pace || null,
      pitch: pitch || null,
      volume: volume || null,
      pause_before_ms: pauseBefore,
      pause_after_ms: pauseAfter,
      emphasis: original?.delivery?.emphasis ?? [],
    };
  }
  if (note) performance.acting_note = note;
  return performance;
}
