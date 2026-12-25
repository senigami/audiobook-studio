# File Formats and Audio Guidance

What Studio reads, what it writes, and the one limit worth knowing about.

## The sentence limit

Speech engines do best with short pieces of text. XTTS takes up to **500 characters** per segment. When a chapter is split, longer sentences are broken at natural points (commas, full stops) so the engine never sees a wall of text. A sentence that runs past the limit can come out garbled or cut off, so if you see a long-sentence warning, split the line in **Revise**.

Each engine declares its own limit, so a cloud engine may allow more.

## Formats

| What | Formats |
|------|---------|
| Chapter text in | `.docx`, `.txt` (UTF-8), `.md`, or pasted text |
| Voice samples in | `.wav` |
| Chapter audio | WAV |
| Voice previews and bundles | MP3 |
| Finished audiobook | `.m4b` (AAC, mono, 64 kbps) |

Word files come in as plain paragraphs. Markdown marks such as `#` and `**` are dropped so they aren't read aloud.

## Pauses

A `;` at the start or end of a line adds a short pause (about 0.4 seconds each) with XTTS, so a chapter title ending in `;;` gets a breath after it. In the middle of a sentence, a `;` pauses only when each side has at least three words.

A line that is only punctuation (such as "…") isn't sent to the engine. It becomes a short silence (about 0.65 seconds).

## Audiobook output

Assembly encodes each chapter to AAC once (64 kbps mono, plenty for a speaking voice) and joins the encodes into one `.m4b` with chapter markers, title, author and cover. Because the chapter encodes are kept, assembling again after a small fix is quick. Chapters made at different sample rates come out at the right speed and pitch.

## Video samples

**Export Video Sample** in a chapter's menu (on the book's Contents tab) makes a short MP4 to share: the first 30 seconds of the chapter's audio over the book cover, in a 1080 by 1080 square. The whole cover is shown on a dark background, never cropped, and the Studio logo stands in for a book with no cover. It's available once the chapter's audio is rendered, it's made on your computer with FFmpeg, and nothing is uploaded.

---

[[Home]] | [[Recording Guide]] | [[Concepts]]
