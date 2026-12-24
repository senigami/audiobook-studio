# Plans Index

The single map of every planning document. Reorganized 2026-06-25 into buckets so the root stays
clean and each plan's role is obvious. Swept again 2026-07-17: completed plan folders were deleted
outright (history now lives in the wiki/changelog, not here) rather than archived — see
`wiki/Changelog.md` for the shipped-feature narrative that used to live in this folder's now-removed
`COMPLETED_WORK_REPORT.md`/`_archive/`.

## Start here

Status now lives in three focused documents instead of one long file — pick the one that answers
your question:

- **[REMAINING_TASKS.md](REMAINING_TASKS.md)** — what's still open before v2.0.0 ships: visual
  checks, owner design decisions, unwritten code, the release-gating checklist. **Start here if
  you're picking up work.**
- **[COMPLETED_WORK.md](COMPLETED_WORK.md)** — what's already shipped, summarized by workstream.
  **Start here if you're checking what's done.**
- **[FUTURE_WORK.md](FUTURE_WORK.md)** — post-2.0 ideas, not yet scoped, not gating the release.
  Add new post-release ideas here as they come up.
- **[BUILD_CHECKLISTS.md](BUILD_CHECKLISTS.md)**: every open issue mapped to the one clay build
  checklist that builds it (2.0 and post-2.0), with the start command for each.
- **[TASKS.md](TASKS.md)** — now a thin index pointing at the three above, kept only so existing
  links into it don't break.
- **[master_fix_plan/](master_fix_plan/README.md)** — the umbrella **map**: how the workstreams
  connect, which sub-plan (in `active/`) is authoritative for each, and the invariants that hold
  across all of them. Read it to understand *why* the remaining work is ordered the way it is —
  its own done/pending markers are point-in-time snapshots that go stale, so don't trust them for
  status; use `REMAINING_TASKS.md`/`COMPLETED_WORK.md` for that.

## Status markers carry evidence

A line that marks something done is a claim about the code, so it carries a pointer someone can
follow (#197). This covers a ticked box; a `Status:` field whose value opens with done, built,
shipped or complete (at the start of a line or after a `·` or `|` separator); a heading with DONE
in capitals; and a table cell that is a tick emoji or opens with DONE, Shipped, Built or Complete
followed by the cell end, punctuation or a date. The pointer goes on the same line, or on the next
line when that line continues the same item (a wrapped line, a nested sub-item, or the first line
under a heading):

- a PR or issue number (`#602`) or a GitHub pull, issue or commit URL;
- a commit sha, 7 to 40 hex characters;
- a repo path with a line, such as `app/tts_server/server.py:493`.

When there is honestly nothing to point at (an owner listening check, a decision with no code),
write `evidence: none (why)` on the marker line, with the reason in the brackets.

`scripts/check_plan_status_evidence.py` enforces this on the pre-push hook and in CI. It checks only
lines a branch adds under `design-docs/plans/`, diffed from the merge base with `studio-2.0` (on a
push with no `origin/studio-2.0`, from what the remote already has), so old markers are not flagged
until someone edits them; rewording a line that was already done counts as
carried over. Lines inside fenced code blocks are ignored. It checks that a pointer is there, not
that the pointer is right or still current: a marker can still go stale after it is written.

```
- [x] Collector queue batches mutations (#561, frontend/src/editor/collector.ts:40)
- [x] Owner listened to the mixed render. evidence: none (ear check, no artifact)
```

## Folder structure

| Folder | Meaning |
|--------|---------|
| `REMAINING_TASKS.md` | **Live status of open work** — check or update this, not `TASKS.md`. |
| `COMPLETED_WORK.md` | Compact shipped-work summary by workstream; full narrative lives in `wiki/Changelog.md`. |
| `FUTURE_WORK.md` | Post-2.0 ideas, not yet scoped or gating — a raw capture list, not a to-do list. |
| `TASKS.md` | Thin redirect to the three files above — kept only for existing inbound links. |
| `master_fix_plan/` | The structural map (workstream connections, invariants, sub-plan routing) — not a status source. |
| `active/` | Plans with **open work**, each an authoritative data source the master points at. |
| `reference/` | **Done/superseded** plans kept because a spec **cites them as provenance** — do not delete without repointing the citing spec first (see `REMAINING_TASKS.md`'s release-gating checklist). |
| `proposals/` | **Undecided design drafts** + **design sources for deferred features** awaiting a decision/scheduling before they become work (e.g. `localization_interface_*` — the interface-localization inventory an active spec cites, feature deferred post-v2). |
| `pr-dispatch/` | Self-contained PR briefs. All but one shipped and merged 2026-07-16/17 and were deleted; `08-video-utils-decision.md` stays because `design-docs/specs/video-sample.md` cites it in its `sources:` list. |

`_archive/` was **retired 2026-07-18** — the repo keeps no archive going forward. A completed plan is deleted outright (its narrative lives in `wiki/Changelog.md`), never archived. Its last surviving fragment (the localization inventory) was relocated to `proposals/localization_interface_*` because it's the design source for a still-deferred feature, not a done plan.

Everything below is accounted for in exactly one bucket. The master plan covers every item in
`active/` and `proposals/`. `reference/` holds no plan of its own to schedule, but two of its files
still feed open work: the North Star feeds the editor gap issues (#422 to #431), and
`site_redesign_rollout/` validation items 1 to 18 are owner checks in #195.

---

## `active/` — open work (tracked by the master)

Routing only — for current status/remaining work, check [REMAINING_TASKS.md](REMAINING_TASKS.md).

| Plan | What it covers |
|------|--------------------|
| [final_release/](active/final_release/00_overview.md) | The v2.0.0 release plan (docs 00–18). Phases 0–11 done; Stage-1 owner render gate, standalone repos (05), taxonomy v2 Phase G (04), Pinokio (16), and the cosmetic/audit backlogs (09–12, 17, 18) remain. |
| [simplification/](active/simplification/00_overview.md) | Dead-code/dup removal, large-file splits, CSS separation. Most sub-parts done; LF-1/LF-6/BE-6/doc-06 remain (see REMAINING_TASKS.md). |
| [parallel-segment-rendering/](active/parallel-segment-rendering/README.md) | W-PAR: per-engine concurrent segment rendering. Phases 1–3 shipped and the shipped default; a handful of owner live-render visual checks remain (see REMAINING_TASKS.md). |
| [performance_script_model_execution/](active/performance_script_model_execution/README.md) | W-PERF execution plan. Workloads 1–3 (safe foundation) shipped; AI extraction (tasks 005 to 009, 012) is post-2.0 under the AI studio agent proposal; the export layer (tasks 010, 011) is #432, post-2.0. |
| [audio_player_completion_004/](active/audio_player_completion_004/README.md) | Remaining audio-player work (tape wiring, peaks sidecar, segment-nav fix). Owner visual sign-off pending. |
| [chapter_editor_catalog_completion/](active/chapter_editor_catalog_completion/README.md) | Director's Console catalog: tasks 001 to 018 and 020 in build (run `188-chapter-editor-console`); task 019 is checklist `legacy-project-details-retirement`. |
| [frontend_testability_sweep/](active/frontend_testability_sweep/README.md) | Done 2026-12-24 (#192): stable-selector convention and the Voices, Voice Lab, Library and Queue sweeps. Retire the folder at plan-update. |
| [master_agnostic_tasks.md](active/master_agnostic_tasks.md) | Namespace rename (`plugins/`→`tts_engines/`), MobileNav focus-trap, CONTRIBUTING. Master W6. |
| [v2_phase_delivery_plan.md](active/v2_phase_delivery_plan.md) | Phase 12 active; Phase 13 (release docs) not started. |
| [book_view_ia_proposal.md](active/book_view_ia_proposal.md) | Book + Chapter workspace IA. Live port substantially done (W4); design source kept active. `book_chapter_ia_proposal.md` is superseded by it and by `workflows/chapter-editor-modes.md`. |
| [v2_huggingface_voice_interface.md](active/v2_huggingface_voice_interface.md) · [v2_voice_metadata_and_casting.md](active/v2_voice_metadata_and_casting.md) | HF browse/upload UI (fast-follow, #115); the casting doc is superseded by `final_release/04` and AI casting is post-2.0 (#429). |
| [library_project_usability/](active/library_project_usability/README.md) | Project-create series combo box, optional series position, and multi-file chapter import drag-and-drop. Tasks 001 to 003 built (verified 2026-12-24, #197); task 004 lacks a spec line for series suggestions. |

## `reference/` — done/superseded, cited as data sources (don't treat as to-do)

| Plan | Cited by |
|------|----------|
| [book_view_redesign/](reference/book_view_redesign/README.md) | Done (tasks 001–019); the executed IA port. Master W4 provenance. |
| [site_redesign_rollout/](reference/site_redesign_rollout/) | Done (R1–R7); cited by `design-system.md`, `site-shell-and-book-pipeline.md`, ADR-0010. |
| [quiet_studio_migration/](reference/quiet_studio_migration/README.md) | Done; cited by `design-system.md`, `voice-tone.md`. One owner-gated rename deferred. |
| [site_experience_north_star.md](reference/site_experience_north_star.md) | Current product reference (its owner rounds stay binding where `workflows/chapter-editor-modes.md` does not override them); cited by 4 specs (`design-system`, `site-shell-and-book-pipeline`, `audio-player`, `voice-bundles`). |
| [master_agnostic_plan.md](reference/master_agnostic_plan.md) | Superseded with residuals tracked elsewhere; cited by active plans. |
| [v2_plugin_sdk.md](reference/v2_plugin_sdk.md) · [v2_voice_system_interface.md](reference/v2_voice_system_interface.md) · [v2_voice_tag_taxonomy.md](reference/v2_voice_tag_taxonomy.md) · [v2_huggingface_voice_repo_spec.md](reference/v2_huggingface_voice_repo_spec.md) · [v2_engine_bundle_github_distribution.md](reference/v2_engine_bundle_github_distribution.md) | Superseded; cited as provenance by `design-docs/specs/` templates + schemas (`voice.schema.json`, `voice-taxonomy.json`, `engine-bundle-template/`). |

## `proposals/` — undecided design drafts

| Plan | State |
|------|-------|
| [performance_script_model/](proposals/performance_script_model/README.md) | Design draft cited as provenance by `active/performance_script_model_execution/` (its schema-overlap-with-sub-sentence-assignment coupling claim was investigated and found false — see that plan's task 000). |
| [sub_sentence_speaker_assignment.md](proposals/sub_sentence_speaker_assignment.md) | ~90% already shipped (see FUTURE_WORK.md); remaining gaps scoped in `span_resync_preservation.md`. |
| [span_resync_preservation.md](proposals/span_resync_preservation.md) | Spans surviving a source-text resync; remaining work is #424 and checklist `snap-parity-and-span-save-tests`. |
| [ai_studio_agent/](proposals/ai_studio_agent/) | High-level post-2.0 proposal for an in-app AI agent (AI casting, #429). |
| [audio_player_scrubbing_waveform_proposal.md](proposals/audio_player_scrubbing_waveform_proposal.md) | Design source for the shipped waveform tape; cited by `audio-player.md`. |
| [research_*.md](proposals/) | Prior-art / academic research backing the sub-sentence and casting proposals above — reference material, not a to-do list. |

---

*Reorg method (2026-06-25):* a per-file/-folder status + inbound-reference audit (grep across
`design-docs/specs/`, engineering rules, code, and cross-plan links), then `git mv` into buckets
with all authoritative references repointed in the same change.

*Cleanup pass (2026-07-17):* every plan folder/file confirmed complete with **no spec citing its
path** was deleted outright rather than archived (`_archive/` in full except the one
spec-cited fragment noted above, `COMPLETED_WORK_REPORT.md`, `MOVE_MAP.md`, the misplaced
`active/archive/span_word_boundary_snapping/`, `mixed-synthesis-fused-proposal/`,
`mixed-synthesis-load-attribution/`, `north_star_screen_parity/`, `organizational_cleanup.md`,
`file_split_plan.md`, and 10 of 11 `pr-dispatch/` briefs whose PRs all merged). `TASKS.md` was
rewritten to compress every completed item to one line; open/future work kept full detail. The
shipped-feature narrative these used to carry now lives in the wiki changelog, not here.

*Consolidation pass (2026-07-17, later same day):* `TASKS.md`'s remaining 302 lines were split
into `REMAINING_TASKS.md`, `COMPLETED_WORK.md`, and `FUTURE_WORK.md` (which absorbed the former
`post_release_backlog.md`) — one document per question ("what's left," "what shipped," "what's
next") instead of one file mixing all three. `TASKS.md` itself is now a thin redirect so the ~40
existing inbound links to it keep resolving.
