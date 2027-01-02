import type { CastingSpeaker, CastingSuggestions } from '@/api';
import type { Character } from '@/types';
import { nextCharacterColor, withIdentityColors } from '@/utils/characterColors';

export type CastingLine = CastingSuggestions['lines'][number];
/** Null is "No one": the quotation is left as it is. */
export type Choices = ReadonlyMap<string, CastingSpeaker | null>;

/** Who the line would go to if accepted now, or null when it would not be. */
export function speakerFor(line: CastingLine, found: CastingSuggestions, choices: Choices): CastingSpeaker | null {
  if (choices.has(line.id)) return choices.get(line.id) ?? null;
  return line.needs_review ? null : guessFor(line, found);
}

export function guessFor(line: CastingLine, found: CastingSuggestions): CastingSpeaker | null {
  if (!line.name) return null;
  const known = found.characters.find((character) => character.name === line.name);
  return { name: line.name, character_id: known?.character_id ?? null };
}

export function isUnsure(line: CastingLine, choices: Choices): boolean {
  return line.needs_review && !choices.has(line.id);
}

export const speakerKey = (speaker: CastingSpeaker): string => speaker.character_id ?? `new:${speaker.name.toLowerCase()}`;

/** One colour per speaker: the cast member's own, or an unused one for a new name. */
export function speakerColors(cast: Character[], speakers: CastingSpeaker[]): (speaker: CastingSpeaker) => string {
  const colored = withIdentityColors(cast);
  const byKey = new Map(colored.map((character) => [character.id, character.color]));
  const taken: Array<Pick<Character, 'id' | 'color'>> = [...colored];
  speakers.forEach((speaker) => {
    const key = speakerKey(speaker);
    if (byKey.get(key)) return;
    const color = nextCharacterColor(taken);
    byKey.set(key, color);
    taken.push({ id: key, color });
  });
  return (speaker) => byKey.get(speakerKey(speaker)) ?? 'var(--action-primary)';
}
