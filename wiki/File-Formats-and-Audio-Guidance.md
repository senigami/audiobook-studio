# File Formats and Audio Guidance

What Studio reads, what it writes, and the one limit worth knowing about.

## The sentence limit

Speech engines do best with short pieces of text. XTTS takes up to **500 characters** per segment. When a chapter is split, longer sentences are broken at natural points (commas, full stops) so the engine never sees a wall of text. A sentence that runs past the limit can come out garbled or cut off, so if you see a long-sentence warning, split the line in **Revise**.

Each engine declares its own limit, so a cloud engine may allow more.

## Formats

| What | Formats |
|------|---------|
| Chapter text in | `.docx`, `.txt` (UTF-8), `.md`, `.epub` (split into chapters, no copy protection), or pasted text |
| Voice samples in | `.wav` |
| Chapter audio | WAV |
| Voice previews and bundles | MP3 |
| Finished audiobook | `.m4b` (AAC, mono, 64 kbps), or MP3 through an export preset |

Word files come in as plain paragraphs. Markdown marks such as `#` and `**` are dropped so they aren't read aloud.

## Pauses

A `;` at the start or end of a line adds a short pause (about 0.4 seconds each) with XTTS, so a chapter title ending in `;;` gets a breath after it. In the middle of a sentence, a `;` pauses only when each side has at least three words.

A line that is only punctuation (such as "…") isn't sent to the engine. It becomes a short silence (about 0.65 seconds).

## Audiobook output

Assembly encodes each chapter to AAC once (64 kbps mono, plenty for a speaking voice) and joins the encodes into one `.m4b` with chapter markers, title, author and cover. Because the chapter encodes are kept, assembling again after a small fix is quick. Chapters made at different sample rates come out at the right speed and pitch.

### Export presets

When you assemble, pick what to make under **Export preset**. Studio remembers the choice for each book.

| Preset | What you get |
|--------|--------------|
| M4B audiobook | One `.m4b` with chapter markers. This is the default. |
| ACX | A `.zip` with one MP3 per chapter (192 kbps, 44.1 kHz, mono), ready to upload chapter by chapter. |
| Podcast | One MP3 (128 kbps, 44.1 kHz, mono). |
| Custom | You choose M4B, one MP3, or one MP3 per chapter, and the bitrate. For MP3 you also choose the sample rate and mono or stereo. |

### Trim silence

**Trim silence** in the assembly options shortens long pauses in the finished book. It is off by default, and each book keeps its own setting.

| Strength | Pauses longer than this are cut down to it |
|----------|--------------------------------------------|
| Light | 1.2 seconds |
| Medium | 0.8 seconds |
| Strong | 0.5 seconds |

Only the assembled book is trimmed. Your rendered chapters stay as they are, so choosing **Off** and assembling again gives you the original pacing. With trim on, each assembly encodes every chapter again, so it takes longer.

### ACX loudness check

Each rendered chapter in the assembly list has a small label: **ACX ready**, **ACX close**, **ACX issues** or **ACX not checked**. Press it to see the chapter's loudness, peak and noise floor beside what ACX asks for. Studio measures a chapter when it finishes rendering; for older chapters it measures the first time you press the label.

| Measurement | ACX asks for |
|-------------|--------------|
| Loudness (RMS) | -23 dB to -18 dB |
| Peak | -3 dB or lower |
| Noise floor | -60 dB or lower |

**ACX close** means the chapter passes but sits within 1 dB of a limit.

**Normalize loudness** in the assembly options brings each chapter to the level ACX asks for as the book is assembled. It is off by default and each book keeps its own setting. Your rendered chapters stay as they are. It does not remove background noise, so a chapter can still miss the noise floor limit.

## Video samples

**Export Video Sample** in a chapter's menu (on the book's Contents tab) makes a short MP4 to share: the first 30 seconds of the chapter's audio over the book cover, in a 1080 by 1080 square. The whole cover is shown on a dark background, never cropped, and the Studio logo stands in for a book with no cover. It's available once the chapter's audio is rendered, it's made on your computer with FFmpeg, and nothing is uploaded.

---

[[Home]] | [[Recording Guide]] | [[Concepts]]
