# Voices and Voice Profiles

Your cast lives here. Open **Voices** in the left rail to see every voice you have, then click one to open its **Voice Lab**.

## The pieces

- **Voice**: an identity you cast, such as "Victor the Vampire".
- **Variant**: one performance of that voice, such as "Normal", "Angry" or "Whisper". Every voice has at least one, and one variant is its default (marked with a star).
- **Samples**: the reference audio a cloned variant learns from.
- **Engine**: each variant has its own engine. XTTS comes with Studio; Voxtral and ElevenLabs install from the **Engines** page.

## The Voices page

Every voice shows as a card with its picture, name, engine and attribute pills (class, gender, age and so on). A voice missing a required attribute shows a **Not tagged** chip. Use the toolbar to search, filter by attribute, or sort by name or date. Select several voices to export or delete them together.

The **Discover** tab searches Hugging Face for voices tagged `audiobook-studio-voice`. Each result shows its licence before you import it; a restrictive licence gets a warning but doesn't block you.

## Making a voice

1. Click **New Voice**, name it, and pick an engine.
2. Give it something to sound like:
   - **XTTS:** add clean samples (the in-app guide suggests 10 to 15 clips), or record takes in the app with the on-screen cue cards. The [[Recording Guide]] has tips and practice lines.
   - **An engine with a voice list (ElevenLabs):** pick one of the engine's ready-made voices from a searchable list, with a play button on each. You can also paste a voice id.
   - **Voxtral:** use reference audio or a saved voice id.
3. **Build** the voice (XTTS turns the samples into a speaker profile), then **Test** it on a passage to hear the result.
4. Add more variants for other moods or styles.

## The Voice Lab

The Voice Lab (`/voices/<id>`) is one page per voice. From it you can:

- rename the voice and change its picture
- add, rename, star and delete variants
- add, reorder and remove samples
- build or rebuild the voice and test it
- change the test passage and the default speed
- edit the voice's tags (**Edit Metadata**)
- set it as the app's default voice
- export it as a bundle, or publish it to Hugging Face
- delete it (with Undo)

**Copy icon prompt** copies an image prompt in the house avatar style, with the voice's description filled in, for making its picture in an image tool.

### Version history

Every rebuild keeps a copy of the variant's previous state. Open the version history to compare an older version with the current one side by side, and **Promote** an older version if you liked it better. Promoting copies files; it doesn't re-render anything.

### Variant tags

Variants can carry their own performance tags, such as "breathless" or "slow-burn". These are separate from the voice's class, gender and age. A voice with many variants gets a filter bar so you can find the right one.

### Per-voice engine settings

An engine can offer settings for a single voice, such as a speed multiplier or a model choice. When it does, they appear in the Voice Lab for that variant. They are saved with the voice and travel with it when you export a bundle.

## Tags and suggestions

Every voice can carry tags from a fixed set of eleven attributes. Three are required for suggestions to work well: **class**, **gender** and **age**. The others (accent, language, style, tone, timbre, pace, use case and quality) are optional. You can also add free tags such as `cowboy` or `grandmother`, and a square picture (Studio offers a crop step).

On a book's **Cast** tab, **Suggest voices** ranks your library against a character using these tags, with a reason for each pick. Untagged voices are still considered, but only on their description, so tagging before you cast pays off.

## Engines per voice

- Voices from every engine sit together on the Voices page.
- The engine belongs to the voice, not the book, so one chapter can mix engines.
- A voice on an engine you haven't installed keeps its settings and says the engine isn't installed. Install it from **Engines** and the voice works again.

## Voice bundles

A bundle is a portable folder for moving a voice between Studio installs or sharing it on Hugging Face:

```
<voice-id>/
├── voice.json          # required: the voice's details, checked against voice.schema.json
├── icon.png            # required: square picture
├── samples/
│   ├── preview.mp3     # required: the main preview clip
│   └── preview-*.mp3   # optional: more samples (moods, languages)
├── assets/             # optional: engine files, such as assets/xtts/
└── README.md           # optional: Hugging Face page, made from voice.json
```

`voice.json` is checked against `design-docs/specs/voice.schema.json`. Its main fields are `spec`, `spec_version`, `id` (the same as the folder name), `name`, `image`, `samples`, `languages`, `attributes`, `engines` and `provenance`.

On Hugging Face, the README's front matter points the page's audio widget at `samples/preview.mp3`, so people can hear the voice without running anything.

An XTTS voice includes its files under `assets/xtts/`. A cloud voice relies on the provider's voice id or reference samples instead, so whoever imports it needs that engine too.

---

[[Home]] | [[Recording Guide]] | [[Concepts]]
