# Voice Portrait Asset Prompt

## Current style prompt (owner, 2026-12-14)

The single-portrait form of the owner's current sheet template (`.agent/prototypes/avatar-builder/v3/STYLE-PROMPT.md`, "Sheet template, current"): same style paragraphs, with the sheet-only parts (3x2 layout, magenta background, age and gender rows) replaced by one centred portrait on charcoal. Use verbatim. Only the `Character:` line changes per voice; layout and spacing lines may be added only with the owner's approval. Voice Lab's "Copy icon prompt" button builds exactly this text (`frontend/src/pages/VoiceLab/iconPrompt.ts`).

```text
Create a square avatar portrait in a sophisticated, semi-realistic, vector illustration style. Combine realistic anatomical proportions with stylized planes of color that follow the natural contours of the face. Render facial features using layered, clearly defined tonal shapes, angular shadows, and selective soft blending rather than heavy outlines or photorealistic textures.

Use flat, matte surfaces with texture and refined facial details. Maintain a muted, sophisticated color palette with warm highlights, rich shadows, and controlled contrast. Illuminate the subject with soft, directional studio lighting from the upper left. Use narrow highlights and deep local shadows to make these details readable at avatar size.

Position the character directly facing the viewer at eye level in a centered, symmetrical head-and-shoulders composition. Leave a small amount of space above the head, with the shoulders extending beyond the lower side edges of the frame. Use a neutral charcoal-gray background with a subtle gradient and gentle vignette.

The finished illustration should resemble polished editorial vector portraiture, balancing anatomical realism with deliberate geometric stylization. Avoid photorealism, excessive surface texture, painterly brushstrokes, heavy outlines, exaggerated cartoon proportions, and 3D-rendered appearances.

Character: [CHARACTER_DESCRIPTION]

No text, borders, logos, or decorative background elements.
```

Owner's example: Character "green orc with battle scars".

The recipe below is the earlier one and is superseded by the prompt above.

## Purpose

Reusable prompt recipe for voice profile artwork used in the Studio voice library, Voice Lab, shareable voice bundles, and Hugging Face profile/discovery surfaces.

## Output Contract

- Format: PNG raster image.
- Size: 1024 x 1024 px square.
- Background: one flat solid color filling the full square.
- Framing: centered bust portrait, shoulders-up, with enough padding for circular avatar cropping.
- Style: polished simple portrait, readable at small sizes, not busy.
- Exclusions: no text, watermark, logo, microphone, headphones, props, scenery, gradients, patterned background, or cast shadow.

## Prompt Template

```text
Use case: stylized-concept
Asset type: reusable voice avatar portrait for audiobook studio UI, exported voice bundles, and Hugging Face voice profile
Primary request: create a simple polished raster portrait image for a {voice_trait_summary} voice.
Style/medium: high-quality softly rendered digital portrait, Apple-quality clean UI asset, simple and premium, not photorealistic, not cartoonish.
Composition/framing: square 1024x1024 image, centered bust portrait from shoulders up, head and shoulders fully inside frame, generous padding so it can be cropped into a circular avatar without cutting off the head or shoulders.
Scene/backdrop: one perfectly solid flat background color, {background_color_name} background {background_hex}, no gradient, no texture, no shadows on the background.
Subject: {subject_description}. Keep the portrait readable at small sizes and suitable for a voice category avatar.
Lighting/mood: soft studio light, {mood_words}.
Constraints: solid background must fill the entire square; no text, no watermark, no logo, no microphone, no headphones, no props, no scenery; keep the portrait simple and reusable across voice cards and Hugging Face listings.
```

## Example Prompts

### Warm Narrator

```text
Primary request: create a simple polished raster portrait image for a warm adult female narrator voice.
Scene/backdrop: one perfectly solid flat background color, warm peach background #F0B27A, no gradient, no texture, no shadows on the background.
Subject: calm adult woman narrator, grayscale/charcoal clothing and hair with subtle warm highlights, friendly neutral expression, clean silhouette, minimal details that remain readable at small sizes.
Lighting/mood: soft studio light, refined and approachable.
```

### Gruff Character

```text
Primary request: create a simple polished raster portrait image for a gruff character voice.
Scene/backdrop: one perfectly solid flat background color, muted sage gray background #9AA38D, no gradient, no texture, no shadows on the background.
Subject: gruff ogre-like character silhouette, broad head and heavy brow, charcoal gray skin tones, simple tunic, readable strong shape, not scary or gory, suitable for a voice category avatar rather than a game monster.
Lighting/mood: soft studio light, sturdy, textured, characterful.
```

## Implementation Notes

- Store reusable raster samples under `frontend/public/demo-voice-raster/`.
- Store reusable vector fallback portraits under `frontend/public/demo-voice-silhouettes/`.
- If a generator returns a non-1024 square, crop/resize the project copy to 1024 x 1024 before use.
- If the background drifts into a gradient or texture, regenerate with stronger flat-background language or post-process before publishing to Hugging Face.
