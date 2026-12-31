import type { Character } from '@/types';
import { describe, expect, it } from 'vitest';
import { IDENTITY_PALETTE, nextCharacterColor, withIdentityColors } from '@/utils/characterColors';

const char = (id: string, color: string | null) => ({ id, color: color as string });

describe('identity colors (ADR-0015)', () => {
  it('keeps saved colors and gives each uncolored character a palette color of its own', () => {
    const result = withIdentityColors([char('a', '#10b981'), char('b', null), char('c', null)]);
    expect(result[0].color).toBe('#10b981');
    expect(IDENTITY_PALETTE).toContain(result[1].color);
    expect(IDENTITY_PALETTE).toContain(result[2].color);
    const colors = result.map((c) => c.color.toLowerCase());
    expect(new Set(colors).size).toBe(3);
  });

  it('gives a character the same color in every list it appears in', () => {
    const alone = withIdentityColors([char('voice-2', null)]);
    const withOthers = withIdentityColors([char('zed', null), char('voice-2', null), char('x', '#f43f5e')]);
    const inBoth = withOthers.find((c) => c.id === 'voice-2')!.color;
    // Same start slot from the id; only a clash with a color already taken moves it.
    expect([alone[0].color, IDENTITY_PALETTE[(IDENTITY_PALETTE.indexOf(alone[0].color) + 1) % IDENTITY_PALETTE.length]]).toContain(inBoth);
  });

  it('returns the list untouched when everyone already has a color', () => {
    const list = [char('a', '#10b981')];
    expect(withIdentityColors(list)).toBe(list);
  });

  it('suggests a color nobody in the list uses for a new character', () => {
    const list = IDENTITY_PALETTE.slice(0, 5).map((color, i) => char(`c${i}`, color));
    const next = nextCharacterColor(list);
    expect(IDENTITY_PALETTE).toContain(next);
    expect(list.map((c) => c.color)).not.toContain(next);
  });

  it('gives the first eight new characters eight different hues', () => {
    const cast: Pick<Character, 'id' | 'color'>[] = [];
    for (let i = 0; i < 8; i++) cast.push(char(`c${i}`, nextCharacterColor(cast)));
    const rows = cast.map((c) => Math.floor(IDENTITY_PALETTE.indexOf(c.color as string) / 2));
    expect(new Set(rows).size).toBe(8);
  });
});
