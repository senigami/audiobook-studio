import type { Character } from '@/types';
import { COLORS_64 } from '@/components/forms/colorPalette';

/**
 * A character's color is its identity (ADR-0015): one color per character,
 * never shared. Characters saved without one (older data, or a create path
 * that sent none) still need a stable color of their own, so one is derived
 * here rather than every view falling back to the same gray.
 *
 * The palette is the swatch picker's saturated mid-tones (first and fifth
 * column of each hue row), sixteen hues that stay distinct side by side.
 */
export const IDENTITY_PALETTE: readonly string[] = Array.from({ length: 8 }, (_, row) => [
  COLORS_64[row * 8],
  COLORS_64[row * 8 + 4],
]).flat();

function hashId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash;
}

function normalize(color: string): string {
  return color.trim().toLowerCase();
}

/**
 * Fills in a color for every character that has none. Each one starts at a
 * slot picked from its id (so the same character gets the same color in
 * every view and on every load) and moves to the next slot while that color
 * is already taken by a saved color or an earlier fill.
 */
export function withIdentityColors<T extends Pick<Character, 'id' | 'color'>>(characters: T[]): T[] {
  if (characters.every((char) => char.color)) return characters;
  const taken = new Set(characters.filter((char) => char.color).map((char) => normalize(char.color)));
  const missing = characters.filter((char) => !char.color).sort((a, b) => a.id.localeCompare(b.id));
  const filled = new Map<string, string>();
  missing.forEach((char) => {
    const start = hashId(char.id) % IDENTITY_PALETTE.length;
    let color = IDENTITY_PALETTE[start];
    for (let step = 0; step < IDENTITY_PALETTE.length; step++) {
      const candidate = IDENTITY_PALETTE[(start + step) % IDENTITY_PALETTE.length];
      if (!taken.has(normalize(candidate))) {
        color = candidate;
        break;
      }
    }
    taken.add(normalize(color));
    filled.set(char.id, color);
  });
  return characters.map((char) => (char.color ? char : { ...char, color: filled.get(char.id) ?? char.color }));
}

/** Hue rows far apart first, so the first characters of a book never look alike. */
const NEW_CHARACTER_COLORS: readonly string[] = [0, 1]
  .flatMap((shade) => [0, 4, 2, 6, 1, 5, 3, 7].map((row) => IDENTITY_PALETTE[row * 2 + shade]));

/** A color no character in the list uses yet, for a new character. */
export function nextCharacterColor(characters: Pick<Character, 'id' | 'color'>[]): string {
  const taken = new Set(withIdentityColors(characters).map((char) => normalize(char.color)));
  return NEW_CHARACTER_COLORS.find((color) => !taken.has(normalize(color))) ?? IDENTITY_PALETTE[characters.length % IDENTITY_PALETTE.length];
}
