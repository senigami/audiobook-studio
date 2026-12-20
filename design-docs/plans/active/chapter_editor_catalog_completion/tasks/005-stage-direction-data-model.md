Superseded format: stage directions and cues use performance_data (design-docs/specs/performance-script-format.md), not the render/engine_directives columns below.

# Task 005 — Stage Direction / Performance Cue data model (schema + contracts)

Status: built in run 188-chapter-editor-console (2026-12-19)

Risk: quality-sensitive, multi-file (touches every read and write path for segments and the chapter API contracts; must not break any segment that never carries a cue)

## Superseded design (rewritten 2026-12-19)

An earlier version of this task added a `_stage_direction` sentinel `character_id`, a `render` column and an `engine_directives` JSON column (`rate`, `pitch`, `volume`, `style_prompt`) to `chapter_segments`. That was a second cue format. It is dropped. Stage directions and performance cues use the canonical Performance Script format only: `chapter_segments.performance_data`, validated by `validate_performance_data()` and read through `resolve_rendering()`, as `design-docs/specs/performance-script-format.md` defines. No new segment columns and no sentinel character id.

## Goal

Make Stage Direction and Performance Cue round-trip through the existing `performance_data` column and the existing segment and script-assignment endpoints:

1. **Stage Direction** is a segment whose `performance_data.kind` is `stage_direction`; `resolve_rendering()` decides that it is not spoken.
2. **Performance Cue** is sparse `performance_data.performance` annotation (emotion, delivery, acting note) on the segment it applies to, not a separate non-rendered segment.

This task is the data and contract half only. Render skip (task 006), gutter glyphs (007), the Cue Editor (008) and creation UI (020) build on it. The run 188 done lines in `proofs/188-chapter-editor-console/done-lines.txt` are the acceptance source.

## Acceptance criteria

- [ ] Every write of `performance_data` (segment update, bulk update, script assignment, range assignment) goes through `validate_performance_data()`; invalid input is rejected, never stored.
- [ ] The chapter API and the frontend types carry `performance_data` in the canonical shape (`frontend/src/types/performanceScript.ts`), with no `render`, `engine_directives` or `_stage_direction` field anywhere (grep).
- [ ] A segment that never had `performance_data` reads back unchanged and renders exactly as before (pytest).
- [ ] `design-docs/specs/performance-script-format.md` gets a `spec_version` bump and a changelog row saying production code now writes `performance_data`.

## Map links

Part E (schema half) in `01-map.md`. Invariant INV-1 (no second data model — this reuses the existing `chapter_segments` table and existing assignment endpoints rather than inventing a parallel annotations table). Risk R-A (this workload's own largest-item flag).

## Dependencies

None — this is the foundation task for the whole Stage Direction / Performance Cue workload (006, 007, 008 all depend on this).

## Out of scope

- The render-pipeline skip logic and engine export of cues (task 006 for the skip; #432 for engine export).
- The gutter glyph rendering component (task 007).
- The Cue Editor popover UI (task 008).
- The creation gestures (`S`/`P` shortcuts, palette entries): task 020.
- `approval_state` — explicitly post-v2 (Inspector drawer), not added in this task.
- Backfilling/auto-painting Stage Direction on Fountain import (§16 of the design doc) — explicitly future/not-v1.
