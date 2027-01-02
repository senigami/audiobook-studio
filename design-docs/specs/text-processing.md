# SP6 — Text Processing Spec

**spec_version:** 1.8.0  
**status:** active  
**owner:** Studio 2.0

---

## Changelog

| Version | Date       | Author      | Notes                         |
|---------|------------|-------------|-------------------------------|
| 1.8.0 | 2027-01-02 | Studio team | **EPUB: a bad link the book does not need is skipped, and `linear="no"` items are left out.** |
| 1.7.0 | 2027-01-01 | Studio team | EPUB import added to Stage 0: `app/utils/text/epub_import.py` reads the book's own chapter list and returns one text per entry through `POST /api/chapters/epub-preview`; the Add Chapter sheet lists them for review and imports the kept ones as ordinary text chapters. |
| 1.6.1 | 2026-12-29 | Studio team | I1: rows that jointly spell a sentence each take only their own share of it, even when they hold other sentences too, so a save no longer fails or misplaces words (#729). |
| 1.6.0 | 2026-12-29 | Studio team | I2: repeated sentences are matched by their neighbours, so adding or removing text above them keeps their voice, split and audio (#718). |
| 1.5.3 | 2026-12-29 | Studio team | Stage 5 states the alignment invariants I1, I1a, I2 and I3, moved here from the finished span preservation plan (#190). No behavior change. |
| 1.5.2 | 2026-12-29 | Studio team | `render_groups` uses the book voice too, like a render does. |
| 1.5.1 | 2026-12-27 | Studio team | Corrections: segment sync and render groups describe the shipped render-block behavior; bundled engine limits; route prefix. |
| 1.5.0   | 2026-12-24 | Studio team | Chapter stitch keeps every segment at its own speed when a chapter mixes sample rates (#607). `audio_ops.stitch_segments` reads each segment's channels, sample width and rate (WAV header; ffprobe for a header `wave` cannot read). One shared format: the concat stream-copies as before (`-c copy`, same command). Otherwise the chapter stitches at one target (the most common rate among spoken segments, ties to the higher; the shared channel count, else mono only when every segment is mono; the shared width, else 16-bit), each segment that differs is resampled to it into a temporary file (the source is never touched), and the concat then copies. Silent pauses are rewritten to that target, not to the first spoken segment (`conform_silent_segments` now returns the target). Re-encoding the concat output is not enough: the concat demuxer stamps every packet with the first file's rate. Before, a Mixed chapter's 22050 Hz ElevenLabs lines were copied into a 24000 Hz file and played about 9% fast. New subsection "Chapter stitch" under Stage 6 and invariant I-12. Tests: `tests/engines/test_silent_pause_stitch.py` (revert-checked) |
| 1.4.0   | 2026-12-23 | Studio team | Stage 0 added: manuscript import (#503). A chapter file upload is read by `app/utils/text/manuscript_import.py`: `.txt` decoded as UTF-8 (unchanged), `.md` reduced to plain text (heading, emphasis, link, image, quote, bullet, rule, inline-HTML and fence marks dropped; words and paragraph breaks kept), `.docx` read with the standard library (`zipfile` plus `xml.etree`; one paragraph per block, blank line between). Any other type is refused with a plain message. Tests: `tests/api/test_api_chapter_manuscript_import.py` (R1 revert-checked). |
| 1.3.0   | 2026-12-23 | Studio team | `;` pause markers survive to the engine and pause again (#486). (1) The `terminal` step set aside a trailing run of `;` as soft punctuation and turned its last one into `.`, so `Chapter 1: The King of Nothing.;;` reached XTTS as `...Nothing;.`. It now sets the run aside, gives the text before it its full stop, and puts the markers back (`Title;;` becomes `Title.;;`). A trailing `,` or `:` is still promoted to `.`. (2) XTTS turns every `;` into a 400 ms pause (`_pause_plan`): a leading or trailing run pauses before or after the speech, a sentence of bare markers (the splitter breaks `Title.;;` into `Title.` and `;;`) is silence instead of being dropped, and markers inside a sentence split it only when every spoken part has at least three words, as before. Tests: `tests/utils/test_sanitize_categories.py::test_sanitize_keeps_trailing_pause_markers`, `tts_engines/tts_xtts/tests/test_pause_markers.py` (R1 revert-checked). |
| 1.2.0   | 2026-12-22 | Studio team | Render dispatch: one shared "has speakable text" rule (`has_speakable_text`: at least one Unicode letter or digit) decides, per render group, between "send to the engine" and "write silence". A group of only punctuation ("…", a bullet) is never sent to an engine; `render_silent_group` writes a 650 ms silent WAV (`SILENT_PAUSE_MS`, the XTTS paragraph pause) as the group's normal `segments/<leader id>.wav`, in the sample format of an already rendered segment (24 kHz mono 16-bit when none exists yet), and marks its rows done, so artifact validation (`group_needs_render`) reuses it on resume and a text edit invalidates it like any engine output. The stitch (`audio_ops.stitch_segments`, stream copy) first rewrites each silent pause to the format of the first spoken segment, keeping its length (`conform_silent_segments`), so a pause written before any engine output existed cannot change the chapter's speed or length. The XTTS engine also writes the 650 ms pause for a script entry with nothing to say, which covers its whole-script job handlers (bake, standard, segments). Engine-agnostic: no engine-id branch (#485) |
| 1.1.2   | 2026-10-04 | Studio team | Stage 5: with a caller-owned `conn`, removed-segment audio is no longer deleted inside `sync_chapter_segments`; it returns `pending_cleanup` and the caller deletes after its commit succeeds (#248). `conn=None` path unchanged. I-10 reworded to match |
| 1.1.1   | 2026-06-13 | Studio team | Staleness fix: refreshed the example "segment" count surface list (analysis strip, cast palette counts, script-view Numbers toggle) — the in-page character sidebar is removed by the site redesign (casting moves to a right-hand Cast palette); binding contract (counts derive from `build_chunk_groups`, not row cardinality) unchanged |
| 1.1.0   | 2026-06-11 | Studio team | Stage 6 groups exposed read-only at `GET /projects/{pid}/chapters/{cid}/render_groups` (`build_chunk_groups` over ordered segments); UI "segment" counts and the script-view Numbers toggle MUST derive from this canonical computation, not sentence-row counts |
| 1.0.1   | 2026-06-10 | Studio team | B19: Stage 6 grouping budget now uses `get_text_chunk_limit(engine_id)` (manifest-sourced) — constant-based limit removed from grouper, bake, and standard handler |
| 1.0.0   | 2026-06-10 | Studio team | Initial spec from implemented behavior |

---

## Purpose

This document specifies the text processing pipeline that transforms raw manuscript
text into synthesis-ready chunks. It covers every transformation stage from initial
cleaning through to the render-time group join, with the invariants each stage must
uphold. All future work that touches text handling must conform to this spec; code
that disagrees is a bug in one or the other and must be resolved explicitly.

---

## Pipeline Overview

```
Raw chapter text
     │
     ▼
[Stage 1] Preprocessing  (preprocess_text)
     │
     ▼
[Stage 2] TTS Cleaning   (clean_text_for_tts / sanitize_text)
     │
     ▼
[Stage 3] Sentence Splitting  (split_sentences / safe_split_long_sentences)
     │
     ▼
[Stage 4] Packing to Limit   (pack_text_to_limit)
     │
     ▼
[Stage 5] Segment Sync (DB)  (sync_chapter_segments)
     │
     ▼
[Stage 6] Render-time Grouping + Join  (handle_xtts_segments / join_group_text)
     │
     ▼
TTS engine
```

Stages 1–4 run during chapter analysis / asset generation.
Stage 5 persists segments to SQLite.
Stage 6 runs at render time.

---

## Stage 0: Manuscript import

**Module:** `app/utils/text/manuscript_import.py`, `manuscript_text_from_upload(filename, data)`

Runs only when a chapter is created from an uploaded file (`POST /api/projects/{id}/chapters` with `file`) and for the word-count preview (`POST /api/chapters/import-preview`). Its output is the chapter's stored `text_content`; the stages below then run on it as on any typed text.

| Type | Reading |
|------|---------|
| `.txt` | UTF-8, undecodable bytes replaced. Text kept as is (a `#` stays a `#`). |
| `.md` | Decoded as `.txt`, then `markdown_to_plain_text`: drops heading marks, `**`/`__`/`*`/`_` emphasis around words, link and image targets (their text is kept), block-quote and bullet marks, horizontal rules, setext underlines, inline HTML tags (only tag-shaped text: a letter or `/` right after `<`, so `3 < 4 and 5 > 2` is kept) and code-fence lines (code inside a fence is kept). Underscores inside words and a lone `*` are kept. |
| `.docx` | `word/document.xml` from the zip, read with `xml.etree`. Each `w:p` in the body is one paragraph (its `w:t` runs joined, `w:tab` as a tab, `w:br`/`w:cr` as a newline); a paragraph nested in another (a text box) is its own paragraph, after its anchor, and is not also read as part of the anchor; the `mc:Fallback` copy of a shape is skipped, so a text box is read once; empty paragraphs are skipped; paragraphs are joined by a blank line. No package beyond the standard library. |

- The type comes from the file name's extension, case-insensitive. Anything else raises `UnsupportedManuscriptError` ("Studio can't import NAME. Use .docx, .txt or .md."); the route answers 400 and stores nothing.
- A `.docx` that is not a zip, has no `word/document.xml`, whose body is over `MAX_DOCX_DOCUMENT_BYTES` (64 MB unzipped), is not UTF-8 (a NUL byte in its first four bytes, as in UTF-16, which would hide a DTD from the byte check), declares a DTD or entity, or does not parse raises `UnreadableManuscriptError`; the route answers 400 and stores nothing.

### EPUB: one chapter per contents entry

**Module:** `app/utils/text/epub_import.py`, `epub_to_chapters(data)`. **Route:** `POST /api/chapters/epub-preview`
(the file is the request body itself, not a form field, so the upload is counted as it arrives and
reading stops at the limit even when no length is declared), which answers `{status, title, chapters: [{title, text, word_count}]}`
and stores nothing.

- Standard library only: `zipfile`, `xml.etree` for `META-INF/container.xml`, the package file and an NCX,
  `html.parser` for the navigation document and the content documents.
- The chapter list is the EPUB 3 navigation document's `toc` nav; when there is none or it is empty, the
  EPUB 2 NCX `navMap`. Nested entries count. Entries that point outside the spine are dropped, and two
  entries for the same place are one chapter (the first title wins).
- The book is cut at each entry, in spine order; an entry runs until the next one starts, across files when
  it has to, and at the element carrying the entry's fragment id inside a file. Text before the first entry
  (cover, title page) is left out. An entry with no text under it is dropped.
- With no usable chapter list, each spine document with text is a chapter, titled by its first `h1` to `h3`
  or "Chapter N".
- Spine items marked `linear="no"` are left out, unless no other spine document has text.
- Text: block elements and `br` become paragraph breaks, runs of spaces collapse, and `script`, `style`,
  `head`, `svg`, `math`, `nav`, `template` and `noscript` contents are left out. The result then goes through
  the same chapter creation as a `.txt` upload, so Stage 1 onward is unchanged.
- The file is untrusted. Nothing is extracted to disk. Limits (constants in the module): upload 200 MB,
  5,000 zip entries, 8 MB for each XML file, 16 MB for each content document, 64 MB of content in total,
  2,000 chapters; each read is capped as well as checked against the declared size. A member or href that
  is absolute, has a drive or scheme, a backslash or a `..` part after normalisation is never read or
  fetched, and never repaired. Such a manifest or chapter-list link, or a chapter list the archive does
  not hold, is skipped; a spine item with such a link refuses the file. XML that declares an entity, or a DOCTYPE with an internal subset, or is UTF-16, is refused
  (a bare public DOCTYPE, which most NCX files carry, is allowed and never fetched). An encrypted zip
  member, `META-INF/rights.xml`, or an `encryption.xml` entry other than the two font-obfuscation
  algorithms answers "This EPUB is copy-protected, so Studio can't read it."
- Every refusal is an `UnreadableManuscriptError` and a 400 with its sentence; an upload over the size
  limit is a 413. The Contents list is counted against the 2,000 limit before any text is cut.
- The Add Chapter sheet (Upload) sends a dropped or browsed `.epub` to the route and replaces its row with
  one row per chapter (title, word count, Ready). Every row in the sheet has a Remove button. The kept rows
  are handed to the existing multi-file import as text files named for their titles. The Contents import
  bar does not take EPUB.

---

## Stage 1 — Preprocessing

**Module:** `app/utils/text/textops_helpers.py` — `preprocess_text`

**Input:** raw unicode text string  
**Output:** text with structural bracket characters removed

**Contract:**
- Removes `[ ] { } ( ) < >` characters entirely (replaced with `""`).
- Does not modify newlines, punctuation, digits, or alphanumeric content.
- Called at the start of most splitting and analysis utilities.

**Also in this module:**
- `normalize_newlines`: CRLF/CR → LF; 3+ consecutive newlines → `";\n"` (pause marker);
  2+ newlines → `"\n\n"` (paragraph break). This is a UI-facing normalization step applied
  before editing; it is distinct from the pipeline stages above.

---

## Stage 2 — TTS Cleaning

**Module:** `app/utils/text/textops_cleaning.py`

### 2a. `clean_text_for_tts`

**Input:** preprocessed text (may contain newlines)  
**Output:** TTS-safe text with normalized punctuation; internal newlines preserved

**Contract:**
- Splits on `'\n'` and processes each line independently to preserve newline positions.
- Smart/curly quotes normalized then stripped; straight double-quotes stripped.
- Acronyms with 2+ dot-separated initials (e.g. `A.B.C.`) have dots replaced with spaces.
- Fractions `N/M` → `"N out of M"` where N, M each have at most 20 digits
  (bounds regex to O(1) backtracking — CodeQL py/polynomial-redos).
- Leading dots/ellipses/punctuation stripped from each line.
- Em-dash `—` → `", "`; ellipsis `…` / `...` → `". "`.
- Spaces before `,;:` removed (bounded quantifier `{1,500}` — linear-time guarantee).
- Stray spaces before/after quote-terminal sequences (`word '.` → `word.'`,
  `word .'` → `word.'`) using `[ \t]{1,500}` quantifier — linear-time guarantee.
- Multiple spaces collapsed to one; redundant/duplicate punctuation normalised.
- After per-line cleaning, `consolidate_single_word_sentences` runs over the full text.
- Final pass: `re.sub(r'\n{2,}', '\n', result)` collapses any double-newlines created by
  the consolidator back to single newlines; result is `.strip()`-ped.
- **Output newlines:** clean_text_for_tts output contains at most single newlines
  (double-newlines are collapsed in the final pass).

### 2b. `consolidate_single_word_sentences`

**Input:** cleaned text (may contain newlines)  
**Output:** text where sentences ≤ 3 words are merged forward with `"; "` separator

**Contract:**
- Uses `split_sentences` (Stage 3) to enumerate sentences.
- Sentences with fewer than 4 words are merged greedily forward until the accumulated
  text reaches 4+ words.
- Merges use `"; "` as separator regardless of paragraph boundary.
- Newline structure is reconstructed from per-sentence `line_idx` metadata; paragraph
  gaps (jumps in `line_idx`) insert blank line runs to preserve visual structure.

### 2c. `sanitize_text`

**Input:** text (any state)  
**Output:** fully sanitized, ASCII-only, terminal-punctuation-guaranteed string

**Contract (superset of `clean_text_for_tts`):**
1. Calls `clean_text_for_tts` first.
2. Removes all non-ASCII characters (`[^\x00-\x7F\n]+`).
3. Collapses horizontal whitespace; normalizes multiple newlines to single `'\n'`.
4. Promotes trailing soft punctuation (`,;:`) to `.` to avoid trailing-comma artifacts.
   A trailing run of `;` is a pause marker, not soft punctuation: it is set aside first
   and put back after steps 4 and 5 (`Title;;` becomes `Title.;;`).
5. Appends `"."` if the text does not already end with `[.!?]` (ignoring that run).
- XTTS `safe_mode` rendering calls `sanitize_text` on the joined group text before
  synthesis (see Stage 6).

**Regex linear-time guarantees (CodeQL py/polynomial-redos):**
- `(\d{1,20})/(\d{1,20})` — digit groups capped at 20.
- `' {1,500}([,;:])'` — whitespace run capped at 500.
- `'[ \t]{1,500}([\'"])([.!?])'` — horizontal space run capped at 500.
- `'[ \t]{1,500}([.!?])([\'"])'` — horizontal space run capped at 500.
- All four patterns are pinned by `tests/utils/test_textops_cleaning_redos.py`.

---

## Stage 3 — Sentence Splitting

**Module:** `app/utils/text/textops_splitting.py`

### 3a. `split_sentences`

**Input:** single text string  
**Output:** generator of `(sentence_str, start_idx, end_idx)` triples

**Contract:**
- Splits at `.`, `!`, `?` followed by optional closing quote(s), then whitespace or
  end-of-string.
- Also splits at bare `'\n'` (including runs of newlines).
- In `preserve_gap=False` mode (default): each sentence is `.strip()`-ped of `\t\r` and
  leading space; empty sentences are suppressed.
- In `preserve_gap=True` mode (used by `app/db/nlp.py` for segment sync): trailing
  whitespace including newlines is included in the sentence string; used so that segment
  text faithfully stores surrounding whitespace context.
- No regex; character-by-character scan — linear time.

### 3b. `safe_split_long_sentences`

**Input:** text string; `target` int (default `DEFAULT_SAFE_SPLIT_TARGET = 250`)  
**Output:** text with long sentences broken at natural separator boundaries

**Contract:**
- **Paragraph boundaries (`\n{2,}`) are preserved.** The function uses
  `re.split(r'(\n{2,})', text)` to capture blank-line runs as opaque separators, then
  reassembles them unchanged around the processed paragraph content. This invariant is
  pinned by `test_b8_blank_line_boundary_preserved` and related B8 tests.
- Single newlines within a paragraph block are preserved; lines are processed
  independently and re-joined with `"\n"`.
- Within a paragraph line, sentences exceeding `target` are first split at separator
  punctuation (`"; "`, `" - "`, `", "`, `": "`, `" and "`, etc.) in priority order.
  Fallback: whitespace-boundary hard-wrap; last resort: force-cut at `target`.
- Resulting pieces are joined back with `" ".join(pieces)` within each line.

---

## Stage 4 — Packing to Limit

**Module:** `app/utils/text/textops_cleaning.py` — `pack_text_to_limit`

**Input:** cleaned/split text; `limit` int (per-engine chunk limit, default 500)  
**Output:** newline-joined string where each `'\n'`-delimited chunk is ≤ `limit` chars

**Contract:**
- Splits input on `'\n'` to get lines; respects paragraph structure.
- **Pre-expansion pass:** any line whose `.strip()` length exceeds `limit` is expanded
  before packing:
  1. Try `split_sentences` to break it into sub-sentences that fit.
  2. For any sub-sentence still > `limit`: hard-wrap at the last whitespace at or before
     `limit`; if no whitespace, force-cut at `limit`.
  - This guarantees every `expanded_lines` entry is ≤ `limit` characters before greedy
    packing begins.
- **Greedy packing:** lines are accumulated into `current_chunk` using `"\n"` as
  separator. A line is appended to the current chunk only when
  `len(current_chunk) + 1 + len(line) <= limit`. Otherwise the current chunk is emitted
  and the line starts a new chunk.
- **Hard guarantee:** every chunk in the output is ≤ `limit` characters. No exception.
  Pinned by `test_b9_single_long_line`, `test_b9_no_whitespace_token`,
  `test_b9_mixed_normal_text`, and related B9 tests in
  `tests/utils/test_textops_bugs_b8_b9.py`.
- `pad=True` (optional): each emitted chunk is `ljust(limit)` padded. Not used in the
  normal pipeline.

**Per-engine `limit` value:**  
The limit passed to `pack_text_to_limit` comes from `manifest.behavior.text_chunk_limit`.
`app/engines/behavior.py` → `get_text_chunk_limit(engine_id)` reads this from the
manifest, falling back to `DEFAULT_ENGINE_TEXT_CHUNK_LIMIT = 500`.

| Engine    | `text_chunk_limit` | `text_split_target` |
|-----------|--------------------|---------------------|
| `xtts`    | 500                | 450                 |
| (default) | 500                | 450                 |

Only `xtts` and `mixed` are bundled. Voxtral and ElevenLabs live in their own `senigami/studio-tts-*` repos and declare their limits in their own manifests.

`text_split_target` is the target used by `safe_split_long_sentences` at analysis time
(surfaced via `get_text_split_target(engine_id)`).

---

## Stage 5 — Segment Sync (DB)

**Module:** `app/db/segments.py` — `sync_chapter_segments`  
**Module:** `app/db/nlp.py` — `split_into_sentences`

**Input:** `chapter_id`, `text_content` (chapter body as stored)  
**Output:** `chapter_segments` table updated; returns `{"success": True, "lost_assignments_count": int}`, plus `"pending_cleanup": dict` when the caller passes `conn`

**Contract:**
- `split_into_sentences` delegates to `split_sentences(text, preserve_gap=True)`,
  yielding one segment per sentence/gap-included unit.
- **Preservation rule:** `align_render_blocks` (`app/db/segment_alignment.py`) matches
  existing rows to the new sentences by content, at render-block grain. A row that is
  unchanged or moved keeps its `id`, `character_id`, `speaker_profile_name`,
  `audio_status` and `audio_file_path`. A row that is split keeps its cast on every piece,
  and every piece is reset to `unprocessed`.
- **Alignment invariants** (the code cites these by number):
  - **I1:** an edit elsewhere leaves the rows of a manually split sentence with the same `id`,
    character, voice and audio fields. The same holds for any other row whose sentences are all
    unchanged, except a repeated sentence that was moved (I2). A row holding several sentences is split when one
    of them changes, and its audio is reset.
    Rows that jointly spell one sentence each take only their own share of it, counted in
    non-space characters, even when they also hold other sentences. A row is unchanged when its
    shares touch in order and hold the same words as that stretch of text. No two placed rows
    overlap, and a sentence that rows cannot wholly cover becomes new.
  - **I1a:** `segment_order` is outside I1. It follows the row's new position.
  - **I2:** a repeated sentence is matched by its neighbours, never by searching for its text.
    Sentences found once on both sides pin the two lists together; between two pins, repeated
    copies pair up in order when their number has not changed, and copies added beside an old
    one never take its row. So text added or removed elsewhere leaves every copy on its own row
    (#718). A copy moved past other text is replaced. When several unmatched rows compete for
    one place, the only rendered one is kept; otherwise they are replaced.
  - **I3:** fragments match a sentence when their texts, joined first and then stripped at the
    outer edges, equal the stripped sentence. Each fragment is never stripped on its own.
- **New rows:** sentences no row claims are grouped with `build_chunk_groups` when the
  chapter already has rows; a chapter's first import gets one row per sentence.
- Rows that are not carried forward are deleted; their audio files are cleaned up via
  `cleanup_chapter_audio_files`.
- If a preserved row's `audio_file_path` appears in the set of invalidated paths
  (paths belonging to removed rows), that row's audio is reset to `unprocessed`.
- Only the needed writes are made: `DELETE` for removed rows, `UPDATE` for changed
  preserved rows (offsets parked on negative sentinels first), `INSERT` for new rows.
  `segment_order` is 0-indexed by position.
- Transaction ownership: if `conn` is provided by the caller, this function does not
  commit; the caller owns the transaction.
  It also does not delete removed-segment audio: it returns a `pending_cleanup` payload
  (`project_id`, `chapter_id`, `segment_ids`, `explicit_files`) and the caller runs
  `run_pending_segment_cleanup` after its commit succeeds, so a failed commit never leaves
  restored rows pointing at deleted files. Without `conn`, cleanup runs inside the call.

---

## Stage 6 — Render-time Grouping and Join

**Module:** `tts_engines/tts_xtts/plugin/studio/segments.py` — `handle_xtts_segments`  
**Module:** `tts_engines/tts_xtts/plugin/studio/_text_utils.py` — `join_group_text`

**Input:** list of `chapter_segments` rows for the requested render job  
**Output:** script entries with joined group text, submitted to the TTS engine

### Grouping

**Contract:**
- Consecutive segments are merged into a group when ALL conditions hold:
  1. `same_char`: `curr['character_id'] == prev['character_id']`
  2. `is_consecutive`: the segments are adjacent in the full chapter segment list (no
     gaps from the complete ordered set).
  3. `fits_limit`: `len(" ".join([s['text_content'] for s in current_group])) + 1 + len(curr['text_content']) <= get_text_chunk_limit("xtts")`
- The grouping budget is resolved at handler invocation time via
  `get_text_chunk_limit(engine_id)` (reads `manifest.behavior.text_chunk_limit`),
  consistent with the packer at Stage 4. The old `DEFAULT_SENT_CHAR_LIMIT` constant
  is no longer used for render-time grouping decisions.
- The size budget formula is:
  `combined_len = len(" ".join(existing_texts)) + 1 + len(next_text)`
  which exactly mirrors the separator used by `join_group_text`.

### Canonical exposure (read-only)

`GET /api/projects/{project_id}/chapters/{chapter_id}/render_groups`
(`app/api/routers/chapters.py`) returns the Stage 6 grouping for a chapter as
`{count, groups: [{index, segment_ids, engine, char_count}]}`, computed by
`rows_as_groups(load_chunk_segments(chapter_id), default_profile)` (each engine-spoken
row is already one render group) where
`default_profile` comes from `default_voice_profile`: the chapter's voice, then the
book's, then the settings default, the same as queue submissions.

**Contract:**
- Any UI surface presenting a "segment" count for rendering (e.g. the analysis strip,
  Cast palette counts, the script-view Numbers toggle) MUST derive from this
  computation, never from sentence-row counts (`chapter_segments` cardinality). The
  surface list is illustrative, not exhaustive — the binding contract is that the count
  comes from `rows_as_groups`, regardless of where it is shown. (The site redesign
  removes Studio's in-page character sidebar; casting moves to a right-hand Cast palette,
  so the count formerly attributed to the sidebar now lives on that palette.)
- The endpoint is read-only and MUST NOT mutate segments or trigger grouping
  side effects.

### Group text join

**Module:** `tts_engines/tts_xtts/plugin/studio/_text_utils.py`

```python
def join_group_text(group: list) -> str:
    return " ".join(s['text_content'] for s in group)
```

**Contract:**
- Segments are joined with **exactly one space** between each.
- No leading or trailing space is added.
- No newlines are inserted between segments.
- The string length produced by `join_group_text` is exactly equal to the
  `combined_len` budget the grouper calculated before admitting the final segment.
  This invariant is pinned by `test_size_budget_matches_join_length` in
  `tests/engines/test_xtts_segment_grouping.py`.
- Pinned invariants: no double spaces between segments; single-segment groups are
  returned unchanged.

### Safe-mode text path (XTTS only)

When `j.safe_mode` is `True`, after `join_group_text`:
1. `sanitize_text(combined_text)` is called (full ASCII normalization + terminal punct).
2. `safe_split_long_sentences(combined_text, target=get_text_chunk_limit("xtts"))` is called.

The safe-mode path may alter the text; the unsanitized path passes the joined text
directly to the engine.

### Chapter stitch

**Module:** `app/engines/audio_ops.py` — `stitch_segments`, `conform_silent_segments`

Every chapter render path (the engine handlers, the Mixed handler, the
orchestrator's stitch and recovered-chapter stitch, the route fallback in
`generation_shared.py` and `ctx.stitch_segments`) goes through `stitch_segments`.

**Contract:**
- Segments are read for channels, sample width and rate (WAV header; a header the
  `wave` module cannot read, such as float PCM, falls back to ffprobe's rate and
  channels with the width unknown).
- The stitch format comes from the spoken segments: the most common rate (a tie goes
  to the higher rate); the shared channel count, else the most channels (so mono only
  when every segment is mono); the shared sample width, else 16-bit. A segment of
  unknown width is resampled whenever anything in the chapter is.
- Silent pauses are rewritten to the stitch format, keeping their length.
- When every segment already has the stitch format, the concat stream-copies
  (`ffmpeg -f concat ... -c copy`), unchanged from before.
- Otherwise each segment that differs is resampled to the stitch format into a
  temporary file first, and the concat copies those. A spoken segment file is never
  rewritten.

---

## MUST / MUST NOT Invariants

| ID   | Invariant |
|------|-----------|
| I-1  | `pack_text_to_limit` MUST produce chunks where every `'\n'`-separated piece is ≤ `limit` characters, including for inputs with no whitespace. |
| I-2  | `safe_split_long_sentences` MUST NOT collapse or remove `\n{2,}` paragraph boundaries. |
| I-3  | `clean_text_for_tts` MUST NOT introduce polynomial-time regex backtracking. All four bounded-quantifier regexes MUST complete on 50,000-character adversarial inputs within 2 seconds. |
| I-4  | `join_group_text` MUST join with exactly one space and MUST NOT produce double spaces. |
| I-5  | The grouper's `combined_len` budget MUST use the same separator (`" ".join` of existing texts) as `join_group_text` so length predictions are accurate. |
| I-6  | `sync_chapter_segments` MUST preserve rows by content alignment (`align_render_blocks`), not by position, and write only rows that are removed, changed or new. |
| I-7  | The `limit` passed to `pack_text_to_limit` MUST be sourced from `manifest.behavior.text_chunk_limit` via `get_text_chunk_limit(engine_id)`, not hardcoded. |
| I-11 | The grouping budget in Stage 6 (`fits_limit` check) MUST be sourced from `get_text_chunk_limit(engine_id)` so that pack limit and group limit are always consistent. |
| I-8  | `sanitize_text` MUST append `"."` if the output would otherwise lack terminal punctuation; a trailing run of `;` pause markers stays after that `"."` and is never rewritten. |
| I-9  | `split_sentences` MUST NOT use regex for its core split logic (it is a character scan); it is linear time. |
| I-10 | Audio file cleanup MUST be triggered for any segment removed or whose path is invalidated by `sync_chapter_segments`: inline when sync owns the transaction, after the caller's commit otherwise. |
| I-12 | The chapter stitch MUST play every segment at its own speed: a chapter whose segments differ in sample rate, channels or width is resampled per segment to one stitch format before the concat; a chapter in one format MUST still stream-copy. |

---

## Conformance Checklist

Each item maps to one or more pinned tests.

| Check | Test file :: test name |
|-------|------------------------|
| Paragraph boundaries survive `safe_split_long_sentences` | `tests/utils/test_textops_bugs_b8_b9.py::test_b8_blank_line_boundary_preserved` |
| Long sentence within paragraph is split while boundary preserved | `tests/utils/test_textops_bugs_b8_b9.py::test_b8_long_sentence_within_paragraph_still_split` |
| Single newlines within paragraph unchanged | `tests/utils/test_textops_bugs_b8_b9.py::test_b8_single_newline_within_paragraph_unchanged` |
| `pack_text_to_limit` never emits a chunk > limit (1200-char line) | `tests/utils/test_textops_bugs_b8_b9.py::test_b9_single_long_line` |
| `pack_text_to_limit` force-cuts at limit when no whitespace | `tests/utils/test_textops_bugs_b8_b9.py::test_b9_no_whitespace_token` |
| `pack_text_to_limit` empty input returns `""` | `tests/utils/test_textops_bugs_b8_b9.py::test_b9_empty_input` |
| Fraction regex completes in < 2s on 50 000-char digit string | `tests/utils/test_textops_cleaning_redos.py::TestAdversarialTiming::test_fraction_pattern_no_slash` |
| Space-before-punct regex completes in < 2s on 50 000-char space run | `tests/utils/test_textops_cleaning_redos.py::TestAdversarialTiming::test_spaces_before_punctuation_no_colon` |
| Stray-space-before-quote regex completes in < 2s | `tests/utils/test_textops_cleaning_redos.py::TestAdversarialTiming::test_stray_space_before_quote_no_quote` |
| Behavioral equivalence of all four bounded regexes | `tests/utils/test_textops_cleaning_redos.py::TestBehavioralEquivalence` (all methods) |
| `join_group_text` single segment no extra spaces | `tests/engines/test_xtts_segment_grouping.py::TestJoinGroupText::test_single_segment_no_extra_spaces` |
| `join_group_text` two segments separated by one space | `tests/engines/test_xtts_segment_grouping.py::TestJoinGroupText::test_two_segments_joined_with_single_space` |
| `join_group_text` size budget matches grouper calculation | `tests/engines/test_xtts_segment_grouping.py::TestJoinGroupText::test_size_budget_matches_join_length` |
| No double spaces in `join_group_text` output | `tests/engines/test_xtts_segment_grouping.py::TestJoinGroupText::test_no_double_space_between_stripped_segments` |

---

## Known Gaps and Ambiguities

1. **`SENT_CHAR_LIMIT` vs manifest `text_chunk_limit` in grouping (Stage 6) — RESOLVED (v1.0.1):**
   The XTTS grouper, bake handler, and standard handler now all resolve the grouping budget
   via `get_text_chunk_limit("xtts")` at handler invocation time, consistent with the
   manifest-sourced limit used by the packer at Stage 4. The old `DEFAULT_SENT_CHAR_LIMIT`
   constant is retained only as the fallback inside `get_text_chunk_limit` and for
   generic text utility modules that have no engine context.

2. **`clean_text_for_tts` collapses double-newlines:** the final `re.sub(r'\n{2,}', '\n')`
   in `clean_text_for_tts` means paragraph boundaries that survive `safe_split_long_sentences`
   (B8) will be collapsed if the text passes through `clean_text_for_tts` afterward. In the
   actual pipeline, cleaning happens before splitting, so this is not a problem in practice;
   but callers who run cleaning on already-split text should be aware of this behavior.

3. **Segment sync uses `preserve_gap=True`:** `split_into_sentences` (Stage 5) uses the
   gap-preserving mode of `split_sentences`. This means segment `text_content` values
   stored in the DB may include trailing whitespace or newlines. The `.strip()` comparison
   in preservation logic accounts for this, but consumers of raw `text_content` should
   call `.strip()` before further processing.

4. **Mixed-engine grouping:** the `synthesis_mixed` plugin and Voxtral handler also perform
   grouping, but this spec documents only the XTTS path. Mixed-engine group joins use
   `" ".join` (consistent with this spec) but their consecutive/character-match logic is
   in separate modules not fully covered here.

5. **`consolidate_single_word_sentences` crosses paragraph lines:** the consolidator may
   merge sentences from adjacent lines (separated by a single newline) using `"; "`, which
   can collapse logical paragraph breaks into a single line. This is intentional for TTS
   quality but means the output line structure does not necessarily match the input
   paragraph structure when short sentences are involved.
