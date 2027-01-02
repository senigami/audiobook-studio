# Voices and Voice Profiles

Your cast lives here. Open **Voices** in the left rail: your voices are listed on the left, and the one you pick opens beside the list.

## The pieces

- **Voice**: an identity you cast, such as "Victor the Vampire".
- **Variant**: one performance of that voice, such as "Normal", "Angry" or "Whisper". Every voice has at least one, and one variant is its default (marked with a star).
- **Samples**: the reference audio a cloned variant learns from.
- **Engine**: each variant has its own engine. XTTS comes with Studio; Voxtral and ElevenLabs install from the **Engines** page.

## The Voices page

Every voice is a row in the list with its picture, name, and a line such as "Human · XTTS · 2 variants". The app's default voice has a star. Search sits above the list, and **Filter** narrows it by engine, class, gender, age or tags.

**All** really is all of them. A voice whose engine is turned off stays in the list with an **Engine off** label, and a note at the top says how many voices can't speak yet and why, with a button to fix it (for example **Turn on XTTS**, or **Open Engines**).

The toolbar has **My voices** and **Discover**, an import button for a voice bundle, a **...** menu (Export voice, Select voices to export or delete several at once, and the Recording guide), and **New voice**. On a phone the list and the voice take turns, and the voice has a back button.

The **Discover** tab searches Hugging Face for shared voices (see [Sharing on Hugging Face](#sharing-on-hugging-face) below).

## Making a voice

1. Click **New voice**, name it, and pick an engine.
2. Give it something to sound like:
   - **XTTS:** add clean samples (the in-app guide suggests 10 to 15 clips), or record takes in the app with the on-screen cue cards. The [[Recording Guide]] has tips and practice lines.
   - **An engine with a voice list (ElevenLabs):** pick one of the engine's ready-made voices from a searchable list, with a play button on each. When the engine says what language each voice speaks, a **Language** menu appears and the voices are grouped by language. You can also paste a voice id.
   - **Voxtral:** use reference audio or a saved voice id.
3. **Build** the voice (XTTS turns the samples into a speaker profile), then **Test** it on a passage to hear the result.
4. Add more variants for other moods or styles.

## A voice

The voice you pick (`/voices/<id>`) opens beside the list. At the top are its picture, its name, how many books use it ("Used in 2 books"), and **Play sample** (or **Build voice** if it has no sample yet). Drop an image on the picture to change it. The **...** menu has everything else: build, rename, upload or replace the picture, **Copy icon prompt**, export, publish to Hugging Face (an early version, see below), set as the app's default voice, and delete (with Undo).

Below that:

- **Sound:** the engine the voice speaks with and whether it is on, how many recordings it has, and its variants. Click the engine to open Engines; click Samples or Variants to jump to the variant editor.
- **About:** a description, class, gender, age and accent, and the languages it speaks, picked by name (such as "American English"). Class, gender and age are needed before you can save.
- **Details:** pick a character from the library to fill in class, gender and age at once, then add language tags, style, use case, quality and your own tags. An empty one says "None". **Save** lights up once you change something.
- **Variants:** add, rename, star, move and delete variants; add, reorder, record and remove samples; build or rebuild; change the test passage, the default speed and the engine's settings; and test it.

**Copy icon prompt** copies an image prompt in the house avatar style, with the voice's description filled in, for making its picture in an image tool.

### Version history

Every rebuild keeps a copy of the variant's previous state. Open the version history to compare an older version with the current one side by side, and **Promote** an older version if you liked it better. Promoting copies files; it doesn't re-render anything.

### Variant tags

Variants can carry their own performance tags, such as "breathless" or "slow-burn". These are separate from the voice's class, gender and age. A voice with many variants gets a filter bar so you can find the right one.

### Per-voice engine settings

An engine can offer settings for a single voice, such as a speed multiplier or a model choice. When it does, they appear in that variant's settings on the voice. They are saved with the voice and travel with it when you export a bundle.

## Tags and suggestions

Every voice can carry tags from a fixed set of eleven attributes. **Class**, **gender** and **age** are required; the others (accent, language, style, tone, timbre, pace, use case and quality) are optional. You can also add free tags such as `cowboy` or `grandmother`, and a square picture (Studio offers a crop step). **Filter** on the Voices page uses them.

A character's **Suggest voices** (in its menu on the book's **Cast** tab) is an early version. Studio doesn't know a character's gender, age or class yet, so it can't really rank your voices for one: it lists up to five, and a voice with a description gets a small nudge. It never assigns a voice without you. Casting suggestions that read the book and match characters to your tagged voices are coming in a later update.

## Engines per voice

- Voices from every engine sit together on the Voices page.
- The engine belongs to the voice, not the book, so one chapter can mix engines.
- A voice on an engine you haven't installed keeps its settings and says the engine isn't installed. Install it from **Engines** and the voice works again.

## Sharing on Hugging Face

Hugging Face sharing is in the app as an early version. It hasn't been fully tested yet, and full support is coming in a later update.

- **Import a voice:** open **Discover** on the Voices page and search. Results are voices tagged `audiobook-studio-voice`, each with its author. At most 50 are listed, and the page says when more match. Each one shows its licence before you import it; a restrictive licence gets a warning but doesn't block you.
- **Publish a voice:** first save a Hugging Face token with write access in **Settings** > **General** (under Publishing). Then pick **Publish to Hugging Face** in the voice's **...** menu and name the repo (`your-username/voice-name`). Studio makes a preview sample if the voice needs one, then shows the destination, whether the repo is public or private, and every file that would be sent. Nothing is uploaded until you press **Publish**. For a new repo you choose **Private** (the default) or **Public**. If the voice or the repo changes between the review and **Publish**, Studio sends nothing and shows you the new list. A voice you imported keeps its licence when you publish it again, and your source recordings are not uploaded.
- **Where it came from:** an imported or published voice shows the repo, the exact revision and the licence under **Hugging Face** on its page.
- **Your token** is kept on your computer, as plain text in `state.json` in Studio's data folder.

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
