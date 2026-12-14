/**
 * Cast seed data for the mockup cast panel (kept out of castPanel.tsx so fast
 * refresh only sees components there).
 */
import type { CastCharacter } from './castPanel';

// ---------------------------------------------------------------------------
// Voice variation data — keyed by voiceName.
// Each entry lists named variants beyond the implicit 'Default'.
// At least two voices carry a non-trivial list per task 010.

export const VOICE_VARIATIONS: Record<string, string[]> = {
  'Studio Voice': ['Urgent', 'Whisper', 'Warm'],
  'Marcus Reed': ['Tense', 'Jovial'],
  'Elena Marsh': ['Soft', 'Commanding'],
  'Old Tom': [],
  'Tavern Keeper': [],
  'Guard Voice': [],
  'Unassigned': [],
};

// ---------------------------------------------------------------------------
// Seed data — derived from CHARACTERS_NON_NARRATOR in book.tsx + Narrator,
// seeded so Maren, Dov, and Narrator are in chapter 4 ("A Vale at Dusk").
// The Warden appears in chapters 1–3 only (tier 3 for ch4).
// Sira appears in chapters 1–5 but not 4 (tier 3 for ch4).
// Two temp characters are pre-seeded for chapter 4.

export const INITIAL_CHARACTERS: CastCharacter[] = [
  {
    id: 'Narrator',
    name: 'Narrator (default)',
    voiceName: 'Elena Marsh',
    colorKey: 'Narrator',
    chapters: [1, 2, 3, 4, 5, 6, 7],
    kind: 'book',
    starred: true,
  },
  {
    id: 'Maren',
    name: 'Maren',
    voiceName: 'Studio Voice',
    colorKey: 'Maren',
    chapters: [1, 2, 3, 4, 5],
    kind: 'book',
    starred: true,
  },
  {
    id: 'Dov',
    name: 'Dov',
    voiceName: 'Marcus Reed',
    colorKey: 'Dov',
    chapters: [2, 3, 4, 5, 6],
    kind: 'book',
    starred: true,
  },
  {
    id: 'ElderRowan',
    name: 'Elder Rowan',
    voiceName: 'Old Tom',
    colorKey: 'ElderRowan',
    chapters: [1, 2, 3],
    kind: 'book',
  },
  {
    id: 'Sira',
    name: 'Sira',
    voiceName: 'Unassigned',
    colorKey: 'Narrator',
    chapters: [1, 2, 3, 5],
    kind: 'book',
  },
  // Pre-seeded temp characters for chapter 4
  {
    id: 'ch4-temp-1',
    name: 'Ch4 · Character 1',
    voiceName: 'Tavern Keeper',
    colorKey: 'Narrator',
    chapters: [4],
    kind: 'temp',
  },
  {
    id: 'ch4-temp-2',
    name: 'Ch4 · Character 2',
    voiceName: 'Guard Voice',
    colorKey: 'Narrator',
    chapters: [4],
    kind: 'temp',
  },
];
