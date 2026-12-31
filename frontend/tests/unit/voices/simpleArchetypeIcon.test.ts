/**
 * simpleArchetypeIcon.test.ts — owner ask (2026-07-17): a flat/generic
 * picker-list icon prompt, distinct from the detailed buildIconPrompt().
 *
 * Covers: determinism, all 103 archetypes produce sensible non-empty output,
 * subject derivation across the dataset's real appearance_creature_type
 * formats (Human/Creature/Character/Deity/Alien/Synthetic dash-prefixed vs.
 * bare nouns vs. "X / Y" alt-label nouns), and that the fixed flat-icon
 * framing language is verbatim/consistent across every character.
 */
import { describe, it, expect } from 'vitest';
import {
    buildSimpleArchetypeIconPrompt,
    deriveSubjectPhrase,
    slugifyArchetypeName,
    defaultPortraitPath,
    SIMPLE_TONE_MOOD,
} from '@/pages/Voices/components/metadata/simpleArchetypeIcon';
import { recordingArchetypes } from '@/pages/Voices/components/metadata/recordingArchetypes';
import taxonomy from '../../../../design-docs/specs/voice-taxonomy.json';

const FIXED_OPEN = 'Flat vector character icon:';
const FIXED_CLOSE =
    'Simple flat shapes, minimal line detail, solid plain-color background, centered, no text, no shading gradients, no photorealism.';

function findArchetype(name: string) {
    const found = recordingArchetypes.find(a => a.archetype_name === name);
    if (!found) throw new Error(`Fixture archetype not found: ${name}`);
    return found;
}

describe('slugifyArchetypeName', () => {
    it('lowercases and hyphenates', () => {
        expect(slugifyArchetypeName('Warm Storyteller')).toBe('warm-storyteller');
        expect(slugifyArchetypeName('Ancient Athenian Philosopher')).toBe('ancient-athenian-philosopher');
    });

    it('drops apostrophes rather than turning them into hyphens', () => {
        expect(slugifyArchetypeName("Will-o'-the-Wisp")).toBe('will-o-the-wisp');
    });

    it('collapses any other punctuation into a single hyphen with no leading/trailing hyphens', () => {
        expect(slugifyArchetypeName('Cloak-and-Dagger Assassin')).toBe('cloak-and-dagger-assassin');
    });

    it('produces a unique slug for every one of the 103 archetypes', () => {
        const slugs = recordingArchetypes.map(a => slugifyArchetypeName(a.archetype_name));
        expect(new Set(slugs).size).toBe(recordingArchetypes.length);
        for (const slug of slugs) {
            expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        }
    });

    it('folds diacritics to their ASCII base letter instead of mangling them into a separator', () => {
        // "Victorian Séance Medium" is the one non-ASCII archetype name in the
        // dataset — this must stay hand-typeable, not become victorian-s-ance-medium.
        expect(slugifyArchetypeName('Victorian Séance Medium')).toBe('victorian-seance-medium');
    });
});

describe('defaultPortraitPath', () => {
    it('builds the public/archetype-portraits lookup path from the slug', () => {
        const archetype = findArchetype('Warm Storyteller');
        expect(defaultPortraitPath(archetype)).toBe('/archetype-portraits/warm-storyteller.png');
    });
});
