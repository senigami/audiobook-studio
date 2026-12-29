# SP18 — Terminology Glossary

```
spec_version: 1.1.3
status: active
updated: 2026-12-29
created: 2026-08-26
sources:
  - design-docs/specs/text-processing.md
  - design-docs/specs/progress-presentation.md
  - design-docs/plans/active/parallel-segment-rendering/00-overview.md
  - app/domain/chunk_groups.py
  - frontend/src/pages/ChapterEditor/components/ScriptView.tsx
```

> **TL;DR:** "segment" is used in this codebase for two different things at two different
> layers, and that collision is the root cause of at least one shipped display bug (issue:
> chapter progress showing raw sentence counts instead of real render-batch counts). This
> document is the canonical name for each concept. Where code, other specs, or UI copy
> disagree with this table, that is drift to fix, not a second valid meaning.

## Changelog

| Version | Date       | Summary |
|---------|------------|---------|
| 1.1.3 | 2026-12-29 | Correction: words can be selected and assigned (`range_assignments`), and a span is no longer always one sentence. |
| 1.1.2 | 2026-12-27 | Provenance only: references to the deleted site mockup removed. |
| 1.1.1 | 2026-12-27 | Correction: a `chapter_segments` row is now a render unit. |
| 1.1.0   | 2026-08-26 | **Owner ruling, authoritative.** "Segment" is decided: it means the render block (what code currently calls "render group"/"chunk group"/"batch" — those three were the owner's own workaround words, adopted specifically because every time he said "segment" out loud, the system kept interpreting it as "sentence"). Separately, a new concept is named: **span** — a selection (start/end) assigned to a speaker. A span is sentence-granularity today, but is explicitly designed to become word-level later; it is not a synonym for "sentence," it is the casting/assignment unit, which currently happens to align to sentence boundaries. This supersedes 1.0.0's "not yet decided" framing below — the rename direction is now decided; execution is not yet scoped (see note at the bottom). |
| 1.0.0   | 2026-08-26 | Initial glossary. Written after a live investigation traced a progress-display bug back to exactly this naming collision — the fix (real batch counts, not sentence-row counts) is issue-tracked separately; this doc exists so the next confusion doesn't have to be independently re-discovered. |

---

## The core collision — RESOLVED, owner ruling 2026-08-26

| Term as used | Meaning | Where |
|---|---|---|
| **"segment"** (current code/spec, per `text-processing.md` Stage 5 — WRONG, to be renamed) | One sentence. A `chapter_segments` row now renders as one unit: it holds one sentence after a chapter's first import, and several when rows were grouped (#232). | `app/db/segments.py`, `chapter_segments` table, most of `app/orchestration/` |
| **"segment"** (owner's ruling — CANONICAL going forward) | **The render block.** The unit that actually produces one audio file: several consecutive same-speaker spans merged together. Has a real start time and a real stop time. Currently implemented in code as "render group" / "chunk group" / "batch" — those three words are the owner's own workaround terminology, adopted specifically because every time he said "segment" out loud, the system kept hearing "sentence." | `app/domain/chunk_groups.py` (`rows_as_groups`; `build_chunk_groups` groups new rows), `text-processing.md` Stage 6, the `/render_groups` API |

**Not new confusion.** `design-docs/plans/active/parallel-segment-rendering/00-overview.md` itself calls render groups "segments" in its own prose, in the same sentence it also uses "segment" for the sentence-level unit — the planning doc that built render batching already blurred the two, and code inherited that.

**Execution status:** the rename DIRECTION is decided (above). Actually renaming `chapter_segments`, `segment_id`, `build_chunk_groups`, and every spec currently using "segment" in the Stage-5 sense is real, cross-cutting work — a DB-column-and-table rename plus an API contract change plus every spec that cites the old name — and is **not scoped or scheduled yet**. Until it lands, **the codebase's own identifiers still mean the OLD thing** (sentence-level) even though the WORD "segment," spoken or written in conversation or in new docs, now means the render block. Say which one you mean explicitly when precision matters, and expect existing code comments/specs to still read the old way until the rename work happens.

---

## Canonical terms (owner ruling, 2026-08-26)

| Term | Definition | Currently implemented as |
|---|---|---|
| **Word** | The smallest selectable unit — a single token. Not stored on its own. A selection of words is sent as `range_assignments` (start and end span plus offsets, snapped to whole words), and the server splits the row there (`_apply_range_assignment`, `app/domain/chapters/operations.py`). |
| **Sentence** | A grammatical unit made of words. Not itself a selection or an assignment target — a span (below) is what gets cast to a speaker, and a span is one sentence until only some of its words are assigned. |
| **Span** | **A selection: a start and an end, assigned to a speaker.** A span starts as one sentence and becomes shorter when only some of its words are assigned. The owner's definition: "it defines the start and end of a selection that can then be [assigned] to a speaker." `chapter_segments` rows are now render units by construction (#232, `rows_as_groups`), so a row is a span only while it holds a single sentence or part of one. `SegmentSynthesisTask` works on one render group. | `chapter_segments` table (to be renamed), `ScriptView.tsx`'s existing `spanIds`/`onPlaySpan` (already uses the right word) |
| **Paragraph** | A manuscript structural unit (blank-line-separated). Distinct from a segment: a segment can span multiple paragraphs (same speaker across a paragraph break) and a paragraph can contain multiple segments (a speaker change within it). Segment and paragraph boundaries are unrelated. | `normalize_newlines` (Stage 1) |
| **Segment** (see ruling above) | The render block: several consecutive same-speaker spans merged into one synthesis call, producing one audio file with a real start and stop time. Never crosses a speaker change. "Batch" and "group" are the owner's own synonyms for this same concept, adopted as workarounds — not three different things. | `app/domain/chunk_groups.py` (`rows_as_groups`; `build_chunk_groups`, to be renamed), `text-processing.md` Stage 6, the `/render_groups` API |
| **Chunk** | Informal, used in two different senses today: the demo mock's `chunkId` (≈ segment, per the ruling above) and `get_text_chunk_limit` (a legitimate, distinct use — the character-size budget a segment must stay under). Worth reconciling once the main rename happens, not urgent on its own. |

---

## What this glossary does not resolve

- **The rename execution is not scoped.** The direction is decided (segment = render block; span = the sentence-today/word-later selection-to-speaker unit); actually renaming `chapter_segments`, `segment_id`, `build_chunk_groups`, every API field, and every spec that currently uses "segment" the old way is real, cross-cutting work this glossary does not schedule or plan. Treat it as a real follow-up to be scoped deliberately, not something to sweep mechanically — a rename this size will hit sentences that compare the old and new meanings, which a find-and-replace cannot get right.
- **Word-level spans are a stated direction, not built.** Proven out in the demo mock's click-to-edit interaction, but there is no production plan, no backend support, and no data-model support for a span narrower than a full sentence today. If this becomes real work, it needs its own spec.
