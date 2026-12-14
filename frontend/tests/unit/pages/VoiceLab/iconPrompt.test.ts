/**
 * iconPrompt.test.ts — R5-T7 (+ square-portrait reframe, 2026-07-17)
 *
 * Tests:
 * - The owner's style prompt on every path, with the subject on the Character line
 * - Manual attributes render as VISUAL descriptors (iconPromptFragments), not bare keywords
 * - Non-fragment attributes (accent/pace/…) + tags/description still included as keywords
 * - Untagged / no attributes → name-only fallback
 * - Archetype match leads with appearance_description AND still appends
 *   manual-attribute visual detail that differs from the archetype
 */
import { describe, it, expect } from 'vitest';
import { buildIconPrompt, CHARACTER_PLACEHOLDER } from '@/pages/VoiceLab/iconPrompt';
import { TONE_VISUALS, TIMBRE_VISUALS, CLASS_VISUALS } from '@/pages/VoiceLab/iconPromptFragments';
import type { VoiceMetadata } from '@/types';

const STYLE_OPENING = 'Create a square avatar portrait in a sophisticated, semi-realistic, faceted vector illustration style.';
const STYLE_SUFFIX = 'No text, borders, logos, or decorative background elements.';

/** The owner's style prompt (design-docs/plans/reference/site_redesign_rollout/11_voice_portrait_asset_prompt.md). */
const STYLE_PROMPT_TEXT = `Create a square avatar portrait in a sophisticated, semi-realistic, faceted vector illustration style. Combine realistic anatomical proportions with stylized geometric planes of color that follow the natural contours of the face. Render facial features using layered, clearly defined tonal shapes, angular shadows, and selective soft blending rather than heavy outlines or photorealistic textures.

Use smooth, matte surfaces with minimal texture, refined facial details, and sculpted hair rendered in flowing sections with selective individual strands. Maintain a muted, sophisticated color palette with warm highlights, rich shadows, and controlled contrast. Illuminate the subject with soft, directional studio lighting from the upper left.

Position the character directly facing the viewer at eye level in a centered, symmetrical head-and-shoulders composition. Leave a small amount of space above the head, with the shoulders extending beyond the lower side edges of the frame. Use a neutral charcoal-gray background with a subtle gradient and gentle vignette.

The finished illustration should resemble polished editorial vector portraiture, balancing anatomical realism with deliberate geometric stylization. Avoid photorealism, excessive surface texture, painterly brushstrokes, heavy outlines, exaggerated cartoon proportions, and 3D-rendered appearances.

Character: [CHARACTER_DESCRIPTION]

No text, borders, logos, or decorative background elements.`;

/** The text on the prompt's Character line. */
function characterLine(prompt: string): string {
    const match = prompt.match(/\nCharacter: (.*)\n/);
    if (!match) throw new Error('no Character line');
    return match[1];
}

const fullMeta: VoiceMetadata = {
    id: 'abc',
    name: 'Aria Nova',
    description: 'Warm literary narrator.',
    attributes: {
        class: 'human',
        gender: 'feminine',
        age: 'adult',
        accent: 'british-rp',
        tone: ['warm', 'calm'],
        pace: 'measured',
    },
    tags: ['bright', 'clear'],
    is_untagged: false,
};

describe('buildIconPrompt — framing', () => {
    it('uses the style prompt with one Character line on every path', () => {
        const inputs: Array<VoiceMetadata | null> = [
            null,
            { id: '2', name: 'My Voice', is_untagged: true },
            { id: '1', name: 'Partial', attributes: { class: 'creature' }, is_untagged: false },
            fullMeta,
        ];
        for (const meta of inputs) {
            const prompt = buildIconPrompt(meta);
            expect(prompt.startsWith(STYLE_OPENING)).toBe(true);
            expect(prompt).toContain('studio lighting from the upper left');
            expect(prompt).toContain('neutral charcoal-gray background');
            expect(prompt.endsWith(STYLE_SUFFIX)).toBe(true);
            expect(prompt.match(/^Character: /gm)).toHaveLength(1);
            expect(prompt).not.toMatch(/circular|flat illustration/i);
        }
    });
});

describe('buildIconPrompt — fallbacks', () => {
    it('leaves a placeholder Character line for null input', () => {
        const prompt = buildIconPrompt(null);
        expect(characterLine(prompt)).toBe(CHARACTER_PLACEHOLDER);
        expect(prompt).not.toContain('undefined');
    });

    it('puts the quoted voice name on the Character line for an untagged voice', () => {
        const prompt = buildIconPrompt({ id: '2', name: 'My Voice', is_untagged: true });
        expect(characterLine(prompt)).toBe('"My Voice"');
    });

    it('puts the composed description and keyword tail on the Character line', () => {
        const line = characterLine(buildIconPrompt(fullMeta));
        expect(line).toContain('Warm literary narrator.');
        expect(line).toContain('british-rp');
        expect(line).not.toMatch(/\.\./);
    });

    it('never doubles a period when a tag ends the line', () => {
        const prompt = buildIconPrompt({ id: 't1', name: 'Tagged', attributes: { pace: 'measured' }, tags: ['etc.'], is_untagged: false });
        expect(characterLine(prompt)).not.toMatch(/\.\./);
    });

    it('never doubles a period on the archetype path', () => {
        const prompt = buildIconPrompt({
            id: 'w2', name: 'Story Voice', description: 'Kind.',
            attributes: { class: 'human', gender: 'feminine', age: 'adult', tone: ['warm', 'friendly'], pace: 'measured' },
            is_untagged: false,
        });
        expect(characterLine(prompt)).not.toMatch(/\.\./);
    });

    it('is the owner style prompt word for word', () => {
        expect(buildIconPrompt(null)).toBe(STYLE_PROMPT_TEXT);
    });
});

describe('buildIconPrompt — archetype match path', () => {
    // class/gender/age/pace all match "Warm Storyteller" exactly, plus tone
    // overlap — scores well above CLOSE_THRESHOLD.
    const storytellerMeta: VoiceMetadata = {
        id: 'w1',
        name: 'Story Voice',
        attributes: {
            class: 'human',
            gender: 'feminine',
            age: 'adult',
            tone: ['warm', 'friendly'],
            timbre: ['rich', 'velvety'],
            pace: 'measured',
        },
        is_untagged: false,
    };

    it('leads with the matched archetype\'s (portrait-safe) appearance_description', () => {
        const prompt = buildIconPrompt(storytellerMeta);
        expect(prompt).toContain('cozy fireside presence');
        expect(prompt).toContain('chunky knit cardigan');
    });

    it('still appends manual-attribute visual detail that DIFFERS from the archetype', () => {
        const meta: VoiceMetadata = {
            ...storytellerMeta,
            attributes: { ...storytellerMeta.attributes, tone: ['warm', 'friendly', 'menacing'] },
        };
        const prompt = buildIconPrompt(meta);
        expect(prompt).toContain('cozy fireside presence');
        // 'menacing' is NOT one of Warm Storyteller's dominant tones → visual fragment appended
        expect(prompt).toContain(TONE_VISUALS.menacing);
        // 'warm' IS a dominant tone of the archetype → its fragment is NOT duplicated
        expect(prompt).not.toContain(TONE_VISUALS.warm);
    });

    it('does not use an archetype description when nothing scores a close match', () => {
        const prompt = buildIconPrompt({
            id: 'no-match',
            name: 'Odd Voice',
            attributes: { class: 'synthetic' },
            is_untagged: false,
        });
        expect(prompt).not.toMatch(/cozy fireside|chunky knit cardigan/);
    });
});
