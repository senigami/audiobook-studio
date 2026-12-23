# Concepts

The handful of ideas that make the rest of Studio make sense.

## How content nests

- **Library**: every book you have.
- **Book** (also called a project): one audiobook, with its title, author, series and cover.
- **Chapter**: a piece of the book's text and the audio made from it.
- **Segment**: one sentence or short passage in a chapter. It is the smallest piece of text Studio stores and renders.
- **Character**: who speaks a line. Every line belongs to the **Narrator** unless you cast it to a character.

## The book tabs

A book opens at `/book/<id>/<stage>`:

| Stage | What it's for |
|-----|---------------|
| **Book** | Title, author, series, description, cover, and Continue listening |
| **Contents** | Add, import, reorder and open chapters |
| **Cast** | The narrator and every character, with their voices |
| **Pronunciation** | How this book's tricky words should be pronounced |
| **Publish** | Assemble and download the finished audiobook |
| **Backups** | Saved ZIP snapshots of the book (in the More menu) |

Opening a chapter takes you to the **chapter workspace** at `/book/<id>/chapter/<chapterId>`. It has four modes:

- **Write**: edit the chapter's text.
- **Cast**: choose a voice and paint it onto words, sentences or paragraphs.
- **Revise**: fix one line (edit it, split it, re-render it) without touching the rest.
- **Listen**: play the chapter and follow along in the text.

**Stage view** shows the chapter as a play script, with speaker names in capitals and stage directions in parentheses.

## Voices

- **Voice**: an identity you cast, such as "Dracula".
- **Variant**: one performance of that voice, such as "Calm" or "Shouting". Every voice has at least one.
- **Sample**: reference audio a cloned variant is built from.
- **Engine**: what turns text into speech for that variant. XTTS comes with Studio; Voxtral and ElevenLabs install from the Engines page.

**Voices** (`/voices`) shows every voice as a card. Click one to open its **Voice Lab** (`/voices/<id>`).

## Which voice reads a line

Studio looks for a voice in this order and uses the first one it finds:

1. The voice cast on the line (its character's voice).
2. The chapter's own narrator voice, if it has one.
3. The book's narrator voice.
4. The default voice in **Settings**.

## From text to audiobook

1. **Split**: the chapter is split into segments. Sentences over the engine's limit (500 characters for XTTS) are split at natural breaks.
2. **Cast**: lines get their voices.
3. **Queue**: rendering a chapter adds it to the background queue.
4. **Render**: each segment goes to its voice's engine. Segments already rendered and unchanged are kept.
5. **Bake**: the segments are joined into one chapter WAV.
6. **Assemble**: the chapters are encoded and joined into one `.m4b` with chapter markers.

## Mixed generation

A chapter can use more than one engine, for example XTTS for the narrator and ElevenLabs for one character. Studio sends each segment to its own voice's engine and joins the results. The queue shows this as a **Mixed Generation** job. See [[Queue and Jobs]].

## Player bar

A bar along the bottom plays chapter or segment audio from anywhere in the app. It stays hidden until something is playing.

---

[[Home]] | [[Library and Projects]] | [[Voices and Voice Profiles]]
