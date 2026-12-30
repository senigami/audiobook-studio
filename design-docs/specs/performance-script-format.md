# Performance Script Format

```
spec_version: 1.4.1
status: active
updated: 2026-12-30
sources:
  - app/domain/chapters/performance_schema.py
  - app/domain/chapters/rendering.py
  - app/domain/chunk_groups.py
  - app/db/segments.py
  - app/domain/chapters/operations.py
  - app/api/routers/chapters.py
  - app/api/routers/chapters_production.py
  - frontend/src/types/performanceScript.ts
```

> **TL;DR:** `chapter_segments.performance_data` holds a validated, versioned JSON blob — the "Audiobook Performance Script" canonical format — carrying sparse performance annotation (emotion/delivery), per-mode rendering overrides, and kind-specific extension fields for a segment. Everything else about a segment's speaker/review state lives on dedicated `chapter_segments` columns (W-PERF task 001), not in this blob.

## Changelog

| Version | Date       | Change |
|---------|------------|--------|
| 1.4.1 | 2026-12-30 | Correction: a `rendering` override can send a stage direction to an engine. |
| 1.4.0 | 2026-12-30 | Added the annotation rules (sparse, provider-neutral) and one line per segment kind. Removed pointers to the deleted planning folder. |
| 1.3.0 | 2026-12-29 | The cue editor promises only what is sent: typed text with no letters, a pace mixing words and numbers, a normal speed typed as a number and a chosen intensity the engine cannot act are named as ignored. It judges each line by its voice's own model. |
| 1.2.0 | 2026-12-29 | Cues reach engines that act them: volume presets `whisper`, `soft`, `loud`, `shout`; the mixed render path now sends the cue as the request `script`. |
| 1.1.1 | 2026-12-27 | Correction: pause fields are gated by `supports_break`. |
| 1.1.0   | 2026-12-19 | **First production readers and writers (chapter editor stage directions and cues, #188).** A stage direction is a segment with `performance_data.kind = "stage_direction"`; a performance cue is `performance_data.performance` on the line it directs. No new columns, no character sentinel. Writes: `PUT /api/segments/{id}`, `POST /api/segments/bulk-update` and `PUT /api/chapters/{id}/script-view/assignments` (both `assignments[]` and `range_assignments[]`) accept `performance_data`, validated through `encode_performance_data` (400 on a malformed blob). Reads: script-view spans and `GET /api/chapters/{id}/segments` rows carry it parsed. Render: `rows_as_groups`/`build_chunk_groups` drop any row `resolve_rendering()` does not resolve to `spoken`/`spoken_by_narrator` in `standard_audiobook`. Cue carry: capability-gated via `export_capabilities_for()`, stops at the chunk group and script entry (the export-layer seam). `POST /api/segments/{id}/split` keeps `performance_data` on both halves. See "Production read/write paths" below. |
| 1.0.0   | 2026-07-16 | Initial spec. Defines `PerformanceData` (Pydantic, `app/domain/chapters/performance_schema.py`) and its mirrored TypeScript type (`frontend/src/types/performanceScript.ts`), plus `resolve_rendering()` (`app/domain/chapters/rendering.py`), the single translation layer for the 5 rendering modes × 8 rendering values × 13 segment kinds. AI extraction pipeline (tasks 005-009) and export layer (tasks 010-011) are explicitly deferred per the 2026-07-10 owner decision — this spec covers the validated shape and resolution logic only; nothing writes or reads `performance_data` in production yet. |

---

## Scope

This spec governs the shape of the `performance_data` JSON column added to `chapter_segments` by W-PERF task 001 (see `data-model.md`), and the pure resolution logic (`resolve_rendering()`) that interprets it. It does **not** cover:

- The AI extraction pipeline that would populate this column (deferred).
- The multi-target export layer that would consume `RenderingDecision` objects to produce SSML/provider-specific output (deferred).
- The review-state UI (deferred).
- The plugin-manifest export-capability fields (`export_format`, `supports_*`) — see `plugin-contract.md` for those.

## `performance_data` shape

The blob holds every part of a segment's performance annotation that is **not** already promoted to a dedicated `chapter_segments` column. Promoted columns (task 001): `speaker_confidence`, `speaker_evidence`, `needs_review`, `locked`. Everything else lives here:

- `kind` — one of 13 `SegmentKind` values: `narration`, `dialogue`, `attribution`, `stage_direction`, `action_context`, `vocalization`, `sfx`, `music`, `ambience`, `silence`, `chapter_marker`, `scene_marker`, `production_note`.
- `performance` (optional) — `emotion` (primary/secondary/intensity/valence/arousal/confidence), `delivery` (pace/volume/pitch/range/pause_before_ms/pause_after_ms/emphasis), `acting_note`. Sparse: absent on most segments (see "Annotation rules").
- `rendering` (optional) — a partial map of `RenderingMode` → `RenderingValue`, the segment's explicit per-mode overrides. This is *input* to `resolve_rendering()`, not itself a resolved decision.
- `review` (optional) — `speaker_reviewed`, `performance_reviewed`, `review_notes` only. `needs_human_review`/`locked` are **not** duplicated here — they live on the promoted `needs_review`/`locked` columns, which are the source of truth.
- Kind-specific extension fields: `vocalization_type`/`spoken_text`/`export_strategy` (vocalization), `sfx_type`/`description`/`placement`/`enabled` (sfx), `duration_ms`/`purpose` (silence/sfx), `affects_next_segments`/`inferred_state` (action_context).

Validation: `validate_performance_data(raw: dict) -> PerformanceData` (`app/domain/chapters/performance_schema.py`) — raises `PerformanceDataValidationError` on malformed input. Every writer (future AI-pipeline parsing, future manual-edit API) must call this before persisting.

### Annotation rules

- **Sparse:** annotate a line only when it needs direction beyond the character's default voice and the scene and book defaults.
- **Provider-neutral:** store meaning and intent, never engine markup such as SSML. Markup is generated by the engine plugin from the capabilities it declares.

### Segment kinds

| Kind | Meaning |
|---|---|
| `narration` | Spoken by the narrator. |
| `dialogue` | A line spoken by a character. |
| `attribution` | "Marcus whispered" text; may be spoken or left out by rendering mode. |
| `stage_direction` | A direction to the performer; not sent to an engine in the standard audiobook unless the line's own `rendering` override says so. |
| `action_context` | Action text that may be narrated or used as context for nearby lines. |
| `vocalization` | A non-verbal human sound (laugh, sob, gasp, sigh, scream, cough). |
| `sfx` | A sound effect. |
| `music` | A music cue. |
| `ambience` | A background sound bed. |
| `silence` | An explicit pause. |
| `chapter_marker` | Marks a chapter boundary. |
| `scene_marker` | Marks a scene boundary. |
| `production_note` | A note for the producer. |

## Rendering-mode resolution

`resolve_rendering(segment, mode, defaults) -> RenderingDecision` (`app/domain/chapters/rendering.py`) resolves the `RenderingValue` for a `(segment, mode)` pair by this precedence chain:

```
studio_override > explicit source fact > AI inference > character default >
scene default > chapter default > book default > engine default
```

- The segment's own `rendering` override (if present) is tiered by the segment's `locked`/`ai_suggested` columns: `locked` → `studio_override`, `ai_suggested` → `ai_inference`, neither → `explicit_source_fact`.
- Absent an override, resolution falls through `RenderingDefaults`' caller-supplied tiers (`character_default`, `scene_default`, `chapter_default`, `book_default`, `engine_default`), each optional. **No new DB tables back these tiers in this PR** (owner decision) — a tier the caller doesn't supply falls through to the next.
- The final fallback is a built-in kind × mode default matrix (65 cells, all 13 kinds × 5 modes), documented inline in `rendering.py`.

Two cases settled here (see `rendering.py` module docstring for full reasoning):

1. `convert_or_omit` (an action-context example value) is not one of the 8 canonical `RenderingValue`s — it resolves to `use_as_context_only`.
2. Vocalization's `export_strategy` does not replace mode resolution — it's carried alongside the resolved `RenderingValue` on `RenderingDecision.export_strategy` as an additional hint for a future engine-capability layer.

## Production read/write paths

**Writes.** Every write goes through `encode_performance_data(raw)` (`performance_schema.py`), which calls `validate_performance_data` and stores the model as sorted JSON with `None` and default-valued fields dropped; `None` clears the column. The DB layer applies it in `update_segment` / `update_segments_bulk`, and `save_script_assignments` / `_apply_range_assignment` apply it per entry (all entries validated before any row is touched). Routes return 400 for a malformed blob.

- Assignment semantics: an assignment that omits the `performance_data` key leaves the line's annotation alone (a voice paint never wipes a cue); an explicit `null` clears it.
- A changed `performance_data` invalidates the line's audio like a voice change (`update_segment`, `save_script_assignments`; range assignments already invalidate unconditionally). `update_segments_bulk` does not invalidate, same as its other fields.
- The script-view `base_revision_id` digest includes `performance_data` only when it is set, so unannotated chapters keep their revision ids.

**Reads.** Script-view spans carry `performance_data` (parsed object or `null`); `get_chapter_segments` rows (and so `GET /api/chapters/{id}/segments`) carry it parsed. Render code reads it through `parse_performance_data`, which turns a malformed stored value into "no annotation" so one bad row cannot fail a chapter render.

**Render skip.** `app/domain/chunk_groups.py` decides whether a row reaches a TTS engine with `audiobook_rendering(segment)` → `resolve_rendering(..., RenderingMode.STANDARD_AUDIOBOOK, RenderingDefaults())`; only `spoken` and `spoken_by_narrator` are engine-spoken. A row with no annotation resolves as `narration`. `rows_as_groups` (used by the mixed handler, the XTTS handlers via the plugin SDK, the parallel per-child path, the whole-chapter script builder, stitching and the timing sidecar) and `build_chunk_groups` both drop non-spoken rows, so a stage direction never reaches any engine in either render path. A per-segment `rendering` override still wins through the precedence chain. The pipeline always uses `standard_audiobook` today; there is no per-book mode setting yet.

**Cue carry (export-layer seam).** `engine_performance(performance, engine_id)` carries the line's cue only as far as the engine's manifest declares it can go, via `export_capabilities_for()` (never by engine id): the `delivery` pause fields (`pause_before_ms`, `pause_after_ms`) need `supports_break` and its other fields need `supports_prosody`; `emotion` and `acting_note` need `supports_emotion_style`; the engine's `export_format` rides along. The result is set as `group["performance"]` and `script_entry["performance"]` only when non-empty, and a cued row never merges into a neighbouring chunk. The engine plugin turns it into markup: it reads `req.script[0]["performance"]`, both from a plain chapter render and from a mixed one. No bundled manifest declares these capabilities, so XTTS carries nothing. The cue is part of the write-back fingerprint, and saving a changed cue marks only that line for re-render; changing an engine setting marks nothing.

## Invariant

**INV-2 (no ad-hoc reinterpretation):** any future exporter or consumer of `performance_data` MUST go through `resolve_rendering()` — never re-derive a mode/value decision from the raw JSON directly. This is the single translation layer the export layer (deferred) is required to build on.

## Cross-references

- `data-model.md` — `chapter_segments`/`characters` column definitions.
- `plugin-contract.md` — plugin-manifest export-capability fields consumed by the (deferred) export layer.
