/**
 * iconPrompt.ts — R5-T7
 *
 * buildIconPrompt(meta: VoiceMetadata): string
 *
 * Pure deterministic string template for an image-generation prompt.
 * Built from voice attributes + description so uniform icons can be created
 * across the catalog. No API call is made — clipboard-only (R-F).
 *
 * The prompt is the owner's avatar style prompt, verbatim; only the
 * `Character:` line varies. Manual attribute selections (class/age/gender/
 * tone/timbre) are translated into visual descriptors via iconPromptFragments
 * instead of bare keywords, on BOTH the archetype-match and composed paths.
 *
 * Spec reference: design-docs/specs/voice-bundles.md §11.1 "Copy icon prompt (doc 04 C6)"
 * and design-docs/plans/final_release/04_voice_metadata_and_tagging.md item C6.
 */

import type { VoiceMetadata, VoiceAttributes } from '@/types';
import { findMatchingArchetype } from '@/pages/Voices/components/metadata/recordingPromptSuggester';
import { visualFragmentsForAttributes } from '@/pages/VoiceLab/iconPromptFragments';
import { composeImageDescription } from '@/pages/VoiceLab/imagePromptComposer';

/** The owner's avatar style prompt (2026-12-08). Keep verbatim: only the Character line changes. */
const STYLE_PROMPT = [
    'Create a square avatar portrait in a sophisticated, semi-realistic, vector illustration style. Combine realistic anatomical proportions with stylized geometric planes of color that follow the natural contours of the face. Render facial features using layered, clearly defined tonal shapes, angular shadows, and selective soft blending rather than heavy outlines or photorealistic textures.',
    'Use smooth, matte surfaces with minimal texture and refined facial details. Maintain a muted, sophisticated color palette with warm highlights, rich shadows, and controlled contrast. Illuminate the subject with soft, directional studio lighting from the upper left. Use narrow highlights and deep local shadows to make these details readable at avatar size.',
    'Position the character directly facing the viewer at eye level in a centered, symmetrical head-and-shoulders composition. Leave a small amount of space above the head, with the shoulders extending beyond the lower side edges of the frame. Use a neutral charcoal-gray background with a subtle gradient and gentle vignette.',
    'The finished illustration should resemble polished editorial vector portraiture, balancing anatomical realism with deliberate geometric stylization. Avoid photorealism, excessive surface texture, painterly brushstrokes, heavy outlines, exaggerated cartoon proportions, and 3D-rendered appearances.',
].join('\n\n');
const STYLE_SUFFIX = 'No text, borders, logos, or decorative background elements.';
/** Shown when there is no voice at all, for the user to fill in. */
export const CHARACTER_PLACEHOLDER = '[CHARACTER_DESCRIPTION]';

/** Drop trailing sentence punctuation so the template's own period is never doubled. */
function bare(text: string): string {
    return text.trim().replace(/[.!?]+$/, '');
}

function withCharacter(character: string): string {
    return `${STYLE_PROMPT}\n\nCharacter: ${character}\n\n${STYLE_SUFFIX}`;
}

/** Attribute keys rendered as visual fragments — excluded from the keyword tail. */
const VISUAL_KEYS = new Set<string>(['class', 'gender', 'age', 'tone', 'timbre']);

/** Non-visual attribute keys shown as keywords, in fixed order first */
const CORE_KEYWORD_KEYS: Array<keyof VoiceAttributes> = ['accent', 'pace'];

/**
 * Build the avatar image-generation prompt from VoiceMetadata.
 * Only fields present on the object are included — taxonomy-agnostic,
 * same dynamic-walk approach as voicePillsFromMetadata.
 */
export function buildIconPrompt(meta: VoiceMetadata | null | undefined): string {
    if (!meta) return withCharacter(CHARACTER_PLACEHOLDER);

    const attrs = meta.attributes ?? {};

    // Keyword tail: attributes NOT covered by the visual-fragment maps
    // (accent, pace, language, style, use_case, quality, …) + free tags.
    const keywords: string[] = [];
    const pushVal = (val: unknown) => {
        if (!val) return;
        if (Array.isArray(val)) keywords.push(...(val as string[]).filter(Boolean));
        else keywords.push(val as string);
    };
    for (const key of CORE_KEYWORD_KEYS) pushVal(attrs[key]);
    const extendedKeys = Object.keys(attrs)
        .filter(k => !VISUAL_KEYS.has(k) && !CORE_KEYWORD_KEYS.includes(k as keyof VoiceAttributes))
        .sort();
    for (const key of extendedKeys) pushVal((attrs as Record<string, unknown>)[key]);
    if (meta.tags && meta.tags.length > 0) keywords.push(...meta.tags);

    const keywordStr = keywords.length > 0 ? `voice character: ${keywords.join(', ')}` : '';
    const descStr = meta.description?.trim() ? `described as: ${bare(meta.description)}` : '';
    const tail = bare([keywordStr, descStr].filter(Boolean).join('; '));
    const tailSentence = tail ? ` Additional detail: ${tail}.` : '';

    // Archetype match (user-reported gap, 2026-07-16): the 103-row voice
    // archetype table (design-docs/reference/voice-archetypes/) carries a
    // hand-authored, portrait-framed `appearance_description` per archetype.
    // When the voice's tagged attributes score a close/exact match (same
    // scoring `suggestRecordingPrompt` uses, via the shared
    // `findMatchingArchetype`), lead with that description — then still let
    // manual selections that DIFFER from the archetype add visual detail.
    const archetype = findMatchingArchetype(attrs);
    if (archetype) {
        const { subject, details } = visualFragmentsForAttributes(attrs, {
            class: archetype.class,
            gender: archetype.gender,
            age: archetype.age,
            tones: archetype.dominant_tones,
            timbres: archetype.dominant_timbres,
        });
        const extras = [subject, ...details].filter(Boolean).map(bare).join('; ');
        const extraSentence = extras ? ` Also: ${extras}.` : '';
        return withCharacter(`${archetype.appearance_description}${extraSentence}${tailSentence}`);
    }

    // Composed path (mad-lib upgrade, 2026-07-17): manual attributes rendered
    // as a varied prose description whose sentence STRUCTURE changes with
    // the selections (composeImageDescription / imagePromptComposer.ts) —
    // matching cueComposer.ts's mad-lib quality bar for the text recording
    // cue, instead of a flat fragment join.
    // Strip the single trailing period composeImageDescription always ends
    // with (internal sentence-ending periods stay intact) — the assembly
    // below adds its own final period, same contract as the old fragment
    // join which never carried a trailing period of its own.
    const visual = composeImageDescription(attrs).replace(/\.$/, '');

    if (!visual && !tail) {
        // Untagged / name-only fallback
        return withCharacter(`"${meta.name}"`);
    }

    const body = [visual, tail].filter(Boolean).join('. Additional detail: ');
    if (!visual) {
        return withCharacter(`${tail}.`);
    }
    return withCharacter(`${body}.`);
}
