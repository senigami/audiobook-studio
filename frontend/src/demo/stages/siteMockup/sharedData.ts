/**
 * siteMockup/sharedData.ts — non-component data and helpers shared by the mockup
 * panes (kept out of shared.tsx so fast refresh only sees components there).
 */
import type { CSSProperties } from 'react';

/** Semantic status chip — maps a variant to design-system tint tokens. */
export type ChipVariant = 'success' | 'warning' | 'error' | 'cloud' | 'accent' | 'neutral';

export const SEMANTIC_CHIP_STYLES: Record<ChipVariant, CSSProperties> = {
  success: {
    background: 'var(--success-tint-bg)',
    border: '1px solid var(--success)',
    color: 'var(--success-text)',
  },
  warning: {
    background: 'var(--warning-tint-bg)',
    border: '1px solid var(--warning-tint-border)',
    color: 'var(--warning-text)',
  },
  error: {
    background: 'var(--error-tint-bg)',
    border: '1px solid var(--error-tint-border)',
    color: 'var(--error-text-strong)',
  },
  cloud: {
    background: 'var(--cloud-tint-bg)',
    border: '1px solid var(--cloud-color)',
    color: 'var(--cloud-color)',
  },
  accent: {
    background: 'var(--accent-tint-bg)',
    border: '1px solid var(--accent-tint-border)',
    color: 'var(--action-primary)',
  },
  neutral: {
    background: 'var(--surface-alt)',
    border: '1px solid var(--border)',
    color: 'var(--text-secondary)',
  },
};


// Deterministic value-noise helpers (stable across renders — no Math.random).
const hash01 = (n: number): number => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const valueNoise = (t: number): number => {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f); // smoothstep interpolation
  return hash01(i) * (1 - u) + hash01(i + 1) * u;
};
const fbm = (t: number): number =>
  0.55 * valueNoise(t) + 0.3 * valueNoise(t * 2.3 + 11.7) + 0.15 * valueNoise(t * 5.1 + 3.2);
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Deterministic speech-waveform amplitude at a given time (seconds), in [0,1].
 * Replaces the old fixed peak array so the tape reads like real narration at
 * ANY zoom and any clip length: voiced phrases with syllable-rate modulation,
 * separated by quiet pauses, plus fine texture and a low breath/room floor.
 * Pure function of t → the shape is stable as you scroll, zoom, and replay.
 */
export const speechPeakAt = (timeSec: number): number => {
  const t = timeSec;
  const phrase = fbm(t * 0.3 + 1.3); // slow phrase structure
  const gate = smoothstep(0.4, 0.56, phrase); // soft voiced/pause gate
  const rate = 3.5 + 1.6 * fbm(t * 0.2 + 5); // syllable rate ~3.5-5 Hz
  const syll = 0.5 - 0.5 * Math.cos(2 * Math.PI * rate * t);
  const sharpSyll = Math.pow(syll, 1.5); // sharper syllable attacks
  const loud = 0.45 + 0.55 * fbm(t * 0.45 + 7); // phrase-to-phrase loudness
  const micro = 0.85 + 0.15 * fbm(t * 17 + 3); // fine texture
  const floor = 0.012 + 0.03 * fbm(t * 11 + 40); // breath/room noise in pauses
  const voiced = gate * sharpSyll * loud * micro;
  return Math.max(floor, Math.min(1, voiced + floor * 0.4));
};


// ---------------------------------------------------------------------------
// Shared header chip style helpers used in EnginesPane (token-driven)

/**
 * Inline style object for a small monospace status badge.
 * Accepts a semantic variant OR a legacy hex color string (for pane back-compat).
 */
export const statusChip = (variantOrHex: ChipVariant | string): CSSProperties => {
  const isHex = variantOrHex.startsWith('#') || variantOrHex.startsWith('rgb');
  if (isHex) {
    // Legacy hex path — panes that haven't migrated to SemanticChip yet
    return {
      fontSize: 'var(--type-micro)',
      fontWeight: 700,
      padding: '1px 6px',
      borderRadius: 4,
      border: `1px solid ${variantOrHex}`,
      color: variantOrHex,
      background: 'transparent',
      display: 'inline-flex',
      alignItems: 'center',
      whiteSpace: 'nowrap' as const,
    };
  }
  const base = SEMANTIC_CHIP_STYLES[variantOrHex as ChipVariant] ?? SEMANTIC_CHIP_STYLES.neutral;
  return {
    fontSize: 'var(--type-micro)',
    fontWeight: 700,
    padding: '1px 6px',
    borderRadius: 4,
    display: 'inline-flex',
    alignItems: 'center',
    whiteSpace: 'nowrap' as const,
    ...base,
  };
};

export const onPill: CSSProperties = {
  fontSize: 'var(--type-micro)',
  fontWeight: 700,
  padding: '1px 7px',
  borderRadius: 'var(--radius-round)',
  background: 'var(--action-primary)',
  color: 'var(--text-on-accent)',
  display: 'inline-flex',
  alignItems: 'center',
  whiteSpace: 'nowrap' as const,
};

// ---------------------------------------------------------------------------
// Shared data

// Deterministic varied segment widths (incl. slivers) for the block-fill demo —
// a tiny LCG so widths are stable across reloads. ~30% land as slivers (28–70
// chars), the rest 90–500, mirroring how a real chapter splits into uneven runs.
const genSegChars = (n: number, seed: number): number[] => {
  let s = seed >>> 0;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  return Array.from({ length: n }, () =>
    rnd() < 0.3 ? Math.round(28 + rnd() * 42) : Math.round(90 + rnd() * 410),
  );
};

// `plan` drives the SegmentRenderStrip torrent-style block-fill on the Activity
// queue screen: variable-width segment blocks (sized by char count) across N
// render groups, `cap` segments rendering at once, with one optionally-doomed
// segment that fails once then retries.
// pct/eta/segs are retained for the compact queue drawer in siteMockupStage.tsx.
export const IN_FLIGHT_JOBS = [
  {
    // Single-narrator chapter: fewer, larger segments, rendered slowly (local
    // GPU, cap 3). `speed` < 1 stretches the render so it reads as the longer job.
    title: 'The Whispering Vale — Ch 7', engine: 'XTTS', pct: 64, eta: '~24m left', segs: '3/20',
    plan: {
      chars: genSegChars(20, 4242),
      groups: 3,
      cap: 3,
      speed: 0.3,
      doomed: null as number | null,
    },
  },
  {
    // Large chapter: ~50 segments incl. slivers, rendering 4 at a time.
    title: 'Iron Meridian — Ch 3', engine: 'Voxtral', pct: 18, eta: '~34m left', segs: '6/50',
    plan: {
      chars: genSegChars(50, 9171),
      groups: 5,
      cap: 4,
      doomed: 23 as number | null,
    },
  },
];
export const QUEUED_JOBS = [
  { title: 'Echoes of Ember — Ch 5', engine: 'XTTS' },
  { title: 'The Whispering Vale — Ch 8', engine: 'XTTS' },
];

// Chapter render progress percentages (indexed by ch.n - 1) — shared with rail
export const CHAPTER_RENDER_PCT = [100, 100, 80, 60, 30, 0, 0];

export const CHAPTERS = [
  { n: 1, title: 'The Hollow Road', words: 2814, status: 'Published' },
  { n: 2, title: 'Ember in the Dark', words: 3102, status: 'Published' },
  { n: 3, title: 'Voices Underground', words: 2650, status: 'Review' },
  { n: 4, title: 'A Vale at Dusk', words: 3440, status: 'Studio' },
  { n: 5, title: 'Silver and Stone', words: 2980, status: 'Studio' },
  { n: 6, title: "The Warden's Keep", words: 3210, status: 'Drafting' },
  { n: 7, title: 'Whispers at Threshold', words: 2775, status: 'Drafting' },
];

export type BookTab = 'Book' | 'Contents' | 'Cast' | 'Lexicon' | 'Publish' | 'Backups';
export const BOOK_TABS: BookTab[] = ['Book', 'Contents', 'Cast', 'Lexicon', 'Publish', 'Backups'];
export const BOOK_STAGE_LINKS: BookTab[] = ['Contents', 'Cast', 'Lexicon', 'Publish', 'Backups'];

// ---------------------------------------------------------------------------
// Player-piano follow-playback (shared by Studio + Review panes)
//
// A "follow" surface maps a chapter's segments to a time window and auto-scrolls
// to keep the segment under the playhead parked in the upper third, while letting
// a manual scroll take over indefinitely (with a Resume pill to re-engage).

/** Speaker → design-token color family (no raw hex). Shared by Studio + Review so
 *  the active-segment highlight is colored identically on both surfaces. */
export const SPEAKER_TOKEN: Record<string, { text: string; tintBg: string; tintBorder: string }> = {
  Narrator:   { text: 'var(--success-text)',      tintBg: 'var(--success-tint-bg)',  tintBorder: 'var(--success)' },
  Maren:      { text: 'var(--pill-class-text)',    tintBg: 'var(--pill-class-bg)',    tintBorder: 'var(--pill-class-border)' },
  Dov:        { text: 'var(--pill-age-text)',      tintBg: 'var(--pill-age-bg)',      tintBorder: 'var(--pill-age-border)' },
  ElderRowan: { text: 'var(--pill-extended-text)', tintBg: 'var(--pill-extended-bg)', tintBorder: 'var(--pill-extended-border)' },
};

/** Demo follow-track length. Must stay > FIT_WAVE_MAX_SEC (30) so the chapter
 *  scrubber renders as a bar, yet short enough to demo in under a minute. */
export const FOLLOW_DURATION_SEC = 48;

export interface SegmentWindow {
  id: string;
  /** Playback window (seconds) — proportional to character share of the chapter. */
  start: number;
  end: number;
  /** Character-domain position of the segment within the chapter (the source of
   *  truth a real rendered chapter would persist: each segment = start + length). */
  startChar: number;
  charLen: number;
}

/**
 * Model the chapter as a character stream and assign each content segment a window
 * proportional to its character count: a segment covering chars [startChar, +charLen)
 * of a chapter of N chars plays over [startChar/N, (startChar+charLen)/N] × duration.
 * Whitespace spacers and items flagged isRendering are excluded.
 *
 * Because playback advances linearly in time, char-fraction === time-fraction, so
 * "percent of characters read" maps directly to the playhead — the segment under the
 * playhead is exact to the character model (not guesswork per visual line).
 */
export function buildSegmentTimeline(
  segments: { id: string; text: string; isRendering?: boolean }[],
  totalSec: number,
): SegmentWindow[] {
  const content = segments.filter(s => s.text.trim().length > 0 && !s.isRendering);
  const totalChars = content.reduce((n, s) => n + s.text.trim().length, 0) || 1;
  let accTime = 0;
  let accChar = 0;
  return content.map(s => {
    const len = s.text.trim().length;
    const dur = (len / totalChars) * totalSec;
    const win: SegmentWindow = {
      id: s.id, start: accTime, end: accTime + dur, startChar: accChar, charLen: len,
    };
    accTime += dur;
    accChar += len;
    return win;
  });
}

/** Which segment id is active at time t (start inclusive, end exclusive). */
export function activeChunkIdAt(timeline: SegmentWindow[], t: number): string | null {
  for (const s of timeline) if (t >= s.start && t < s.end) return s.id;
  return null;
}
