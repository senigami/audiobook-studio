# Frontend Testability Sweep — stable selectors for agents and Playwright

Establishes a documented selector convention and applies it across the pages with the worst coverage, so both Claude-driven browser tooling and Playwright e2e tests can reliably find and disambiguate interactive elements without grepping source or guessing.

**Status: done 2026-12-24 (#192, branch `fix/192-tests-and-ci`).** The July file list had moved on, so the tasks were re-targeted to today's components: `ActionMenu` `entityLabel` had already shipped (#465) and every per-entity call site passes it (the `VoicesToolbar` page menu keeps the generic label); the convention is in `design-docs/engineering-rules/frontend-interactions.md` (Stable selectors for repeated UI) with a pointer in `design-docs/specs/testing-standards.md` 1.0.9; keyed test ids are on `VoiceList` rows, `LibraryBookCard`, `ProjectListView` rows, Voice Lab takes, `SampleManager` rows (which also gained play and delete labels) and every queue row (`queue-item-${job.id}`, `queue-past-job-${job.id}`), and the queue's cancel, drag and remove labels name the job. `queue-item-progress-bar` was kept, not renamed: tests scope it through the row id. `VoiceCatalogCard`, `ProjectCard` and `TestSection` no longer exist. The full vitest gate runs in CI, not locally. Original text below.

## Why this plan exists

Research (2026-07-10) found:
- Only 19 of 183 `.tsx` files have any `data-testid`. `pages/Voices/`, `pages/VoiceLab/`, and `pages/ProjectLibrary/` have **zero**.
- `aria-label` is broad (102 files) but frequently **generic and non-unique across repeated items** — the shared `ActionMenu.tsx` overflow-menu trigger is hardcoded to `aria-label="More actions"` with no entity name/id interpolated, so every card/row's "⋯" button on a page with N items has the identical accessible name. Same pattern in `VoiceCatalogCard.tsx` ("Play preview"), `QueueItem.tsx`/`ReorderableQueueItem.tsx` (static per-item labels).
- `frontend/src/pages/Book/components/ChapterTable.tsx` already does this right — `data-testid={`chapter-table-row-${chapter.id}`}`, `data-testid={`chapter-table-play-btn-${chapter.id}`}` — this is the pattern to extend, not invent from scratch.
- The 3 existing Playwright specs (`frontend/tests/e2e/`) use inconsistent selector strategies (one `data-testid`-driven, one `getByRole`/`getByText`-driven, one a whole-page axe scan) — no shared convention.
- No existing rule anywhere (the engineering rules, `design-docs/specs/testing-standards.md`) states a selector-naming policy. This plan establishes one, not just applies an existing one.

## The convention this plan establishes (see `01-map.md` for full detail)

1. **Prefer accessible names first** (`aria-label`/visible text) — this is Playwright's own recommended primary selector strategy and doubles as an a11y improvement. Don't reach for `data-testid` as the default.
2. **`data-testid` is for what accessible names can't solve**: (a) repeated container elements (cards, rows, list items) where multiple instances would otherwise be visually/textually identical — testid the *container*, keyed by the entity's real id (`data-testid={`voice-card-${speaker.id}`}`); (b) icon-only controls with no other reasonable label.
3. **Shared components that render per-entity actions must accept an optional entity-identifying prop** to interpolate into their own `aria-label`/`data-testid` — `ActionMenu.tsx` is the highest-leverage fix since it's reused across at least three pages.

## Scope

**In scope:** `ActionMenu.tsx` (shared, fixes N call sites at once), `pages/Voices/` (the page that caused the live incident), `pages/VoiceLab/`, `pages/ProjectLibrary/`, the Queue components (`QueueItem.tsx`, `ReorderableQueueItem.tsx`, `GlobalQueue.tsx`), and documenting the convention in `design-docs/engineering-rules/frontend-interactions.md`.

**Out of scope:** `pages/Book/` and `pages/ChapterEditor/` (already reasonably covered — `ChapterTable.tsx` is the exemplar, `DirectorsConsole/` tools already have `data-testid`); rewriting the 3 existing Playwright specs to a unified convention (flagged as a natural follow-on in Task 006, not required for this plan's success criteria); a full line-by-line audit of all 183 `.tsx` files (this plan targets the measured gaps, not every file).

## How to read this folder

| File | Purpose |
|---|---|
| `00-overview.md` | Task, scope, success criteria |
| `01-map.md` | The convention itself, parts, connections, invariants |
| `02-roadmap.md` | Ordered tasks, dependency graph |
| `tasks/NNN-*.md` | Self-contained task files |

## Status protocol

Whoever executes a task updates its `Status:` line and ticks its checkboxes in the same change as the work. When all tasks are complete, delete this folder outright (its narrative goes to `wiki/Changelog.md`; the repo keeps no `_archive/`) and update `design-docs/plans/REMAINING_TASKS.md`.

## To pick this up later

Run `/plan-run` pointed at this folder (or hand it to a fresh session with this README + `01-map.md` open). Task 001 (the `ActionMenu.tsx` fix) has no dependencies and is the natural starting point — it's the single highest-leverage change since it's shared across every page in scope.
