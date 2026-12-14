/**
 * imagePromptComposer.test.ts — mad-lib image-description composer, 2026-07-17.
 *
 * Mirrors the structural-difference assertions in cueComposer.test.ts: tone
 * and timbre counts must visibly change SENTENCE STRUCTURE, not just swap
 * words inside one fixed shape.
 */
import { describe, it, expect } from 'vitest';
import { composeImageDescription } from '@/pages/VoiceLab/imagePromptComposer';
import { buildIconPrompt } from '@/pages/VoiceLab/iconPrompt';
import { TONE_VISUALS, TIMBRE_VISUALS } from '@/pages/VoiceLab/iconPromptFragments';
import type { VoiceAttributes, VoiceMetadata } from '@/types';

// Same portrait-safety denylist enforced in iconPromptFragments.test.ts — the
// composer only pulls from already-checked vocab, but sentence assembly
// could in principle juxtapose words in a new way, so re-check defensively.
const OUT_OF_FRAME = /\b(hands?|knuckles?|fingers?|fingernails?|fists?|palms?|wrists?|forearms?|arms?|elbows?|chest(ed)?|torso|waist|hips?|legs?|knees?|shins?|ankles?|feet|foot|toes?|boots?|shoes?|heels?|posture|standing|stands|kneeling|crouch(ed|ing)?|sitting|seated|perched|strid(e|ing)|gait|handshake|full[- ]body)\b/i;

function sentenceCount(text: string): number {
    return text.split(/[.!?]/).filter(s => s.trim()).length;
}

describe('composeImageDescription', () => {
    it('never emits "undefined" or a dangling ", ." even for sparse attribute combos', () => {
        const combos: VoiceAttributes[] = [
            { gender: 'not-applicable' },
            { age: 'ageless', gender: 'not-applicable', class: 'synthetic' },
            { class: 'deity' },
            { tone: [] },
            { timbre: [] },
        ];
        for (const attrs of combos) {
            const result = composeImageDescription(attrs);
            expect(result).not.toContain('undefined');
            expect(result).not.toMatch(/,\s*\./);
            expect(result).not.toMatch(/\s{2,}/);
        }
    });

    it('never emits denylisted below-the-shoulders anatomy', () => {
        const attrs: VoiceAttributes = {
            class: 'human',
            age: 'senior',
            gender: 'masculine',
            tone: ['confident', 'authoritative', 'wise'],
            timbre: ['deep', 'gravelly', 'booming'],
        };
        expect(composeImageDescription(attrs)).not.toMatch(OUT_OF_FRAME);
    });

    describe('CLASS changes the opening sentence shape', () => {
        const shared = { tone: ['calm'] as string[] };

        it('degrades gracefully when age/gender do not apply (synthetic/deity-typical)', () => {
            const result = composeImageDescription({ class: 'synthetic', age: 'ageless', gender: 'not-applicable' });
            expect(result).not.toContain('undefined');
            expect(result).not.toMatch(/,\s*\./);
            expect(result).not.toMatch(/\s{2,}/);
            expect(result).toContain('ageless');
        });

        it('falls back to an appositive when the age fragment does not start with "with" (senior/ageless grammar regression)', () => {
            // AGE_VISUALS.ageless = "of indeterminate, ageless appearance" and
            // AGE_VISUALS.senior = "elderly, with …" — fusing those into the
            // human "with" clause produced "with of indeterminate …" /
            // "with elderly, …".
            const ageless = composeImageDescription({ class: 'human', age: 'ageless' });
            expect(ageless).toBe('A human subject, of indeterminate, ageless appearance.');
            expect(ageless).not.toContain('with of');

            const senior = composeImageDescription({ class: 'human', age: 'senior', gender: 'feminine' });
            expect(senior.startsWith('A human subject, elderly,')).toBe(true);
            expect(senior).not.toContain('with elderly');

            const noClass = composeImageDescription({ age: 'ageless' });
            expect(noClass).toBe('A subject, of indeterminate, ageless appearance.');

            // The common ages still use the human "with" fusion shape.
            const adult = composeImageDescription({ class: 'human', age: 'adult' });
            expect(adult).toBe('A human subject with the settled features of an adult in their prime.');
        });
    });

    describe('TONE count changes sentence structure (mad-lib property)', () => {
        const base = { class: 'human' as const, timbre: ['deep'] as string[] };

        it('structural marker (blends/besides presence) differs across 0/1/2/3 tone counts', () => {
            const zero = composeImageDescription({ ...base, tone: [] });
            const one = composeImageDescription({ ...base, tone: ['warm'] });
            const two = composeImageDescription({ ...base, tone: ['warm', 'calm'] });
            const three = composeImageDescription({ ...base, tone: ['warm', 'calm', 'cheerful'] });

            expect(zero.includes('Their expression')).toBe(false);
            expect(one.includes('blends') || one.includes('besides')).toBe(false);
            expect(two.includes('blends')).toBe(true);
            expect(two.includes('besides')).toBe(false);
            expect(three.includes('besides')).toBe(true);

            expect(new Set([zero, one, two, three]).size).toBe(4); // all four distinct
        });
    });

    describe('TIMBRE count changes sentence structure independently of tone wording', () => {
        const base = { class: 'human' as const, tone: ['warm'] as string[] };

        it('multi-timbre clause stays grammatical when the leading fragment is a plural noun phrase', () => {
            // TIMBRE_VISUALS.bright = "luminous, light-catching features" — a
            // singular verb keyed to the first fragment ("features meets …")
            // would misagree; the compound-subject structure never does.
            const result = composeImageDescription({ ...base, timbre: ['bright', 'smooth'] });
            expect(result).toContain(`and ${TIMBRE_VISUALS.smooth} meet in the surface and lighting.`);
            expect(result).not.toMatch(/\bmeets\b/);
        });
    });
});

describe('buildIconPrompt — composed path uses the mad-lib composer', () => {
    it('produces real sentences, not a semicolon-joined fragment list', () => {
        const meta: VoiceMetadata = {
            id: 'mad-lib',
            name: 'Mad Lib Voice',
            attributes: { class: 'human', tone: ['warm', 'calm'], timbre: ['smooth', 'velvety'] },
            is_untagged: false,
        };
        const prompt = buildIconPrompt(meta);
        expect(prompt).toContain('Their expression blends');
        expect(prompt).toContain('in the surface and lighting');
        expect(prompt).not.toContain(`${TONE_VISUALS.warm}; `);
        expect(prompt).not.toContain(`${TONE_VISUALS.calm}; ${TIMBRE_VISUALS.smooth}`);
    });
});
