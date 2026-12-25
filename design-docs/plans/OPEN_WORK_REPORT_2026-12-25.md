# What is left to finish Studio 2.0 (2026-12-25)

From a staleness audit of every open board item, epic box, PR and branch. Release order is
`active/final_release/08_release_sequence.md`; this file is the snapshot, not the plan.

## Cleaned up today

- 31 merged PRs that sat on the board with no status are now Done; #612 back in Backlog.
- 4 worktrees and 35 branches whose work had landed were removed (local and remote).
- Epic boxes ticked where the code already does it: #189 (5), #190 (2), #196 (4).
- #629: plan docs ticked for 3b, 5.3, demo step 9 and 6.1 to 6.3.
- #190: the "do not start 20-B1" note is lifted (the wiki changelog is current again).
- Merged tonight: #625 (#337 frontend kind reads), #627 (PL-5, SDK 1.5).

## In flight

- Pinokio library move: app setting for one data folder, wrapper keeps `data/` beside `app/`
  (owner chose "Move the library", Hub requests item-98). Builder running.
- Pinokio wrapper PR senigami/audiobook-studio.pinokio#2: ready, held until 2.0 is on the app's `main`.

## Agent work left (no owner input needed)

| Item | What is missing |
|---|---|
| #343 / PK7 / 6b | New 2.0 demo bundle (`demo/demo.zip` is still 1.0). Voice provenance is settled. |
| PK9 (#323) | `requirements.lock` and `-c` installs in `run.sh` and `run.ps1`. |
| 6a (#190) | Phase 13 docs audit and plugin-author docs check. |
| 6d / SP9 (#190) | Spec conformance pass; gates the tag. |
| User-doc gaps 1 to 4 (#190) | Wiki pages for parallel rendering, waveform scrubber, video sample export, read-along reader. |
| 20-B1 and folders, doc 21 Part 2, COMPLETED_WORK audit (#190) | Docs consolidation, now unblocked. |
| #189 plugin write location | Confirm where XTTS model weights land (Coqui default cache vs `plugin_data/`). |
| #196 task 004 | Spec line and tests for the series suggestions datalist. |
| #325 | Roster follow-ups (orchestration layer, this repo). |
| #1 | Fix the Mistral help link in senigami/studio-tts-voxtral, then move the pin. Posting there is ask-first. |
| Backlog #612 #615 #618 #619 #620 #622 #626 #628 | All still present in code; small fixes, owner promotes to Ready. |

## Owner checks (eyes, ears or a real machine)

- Stage 1 render session (multi-chapter, cancel, requeue, restart, pause, reorder) and site checks 1 to 18.
- Stage 3: XTTS, Voxtral, Mixed render from a clean data folder. Stage 4: plugin install from repos on a clean folder (5.1).
- #195: W-PAR 008/011/012/013/015, audio-player and re-skin sign-off, keyboard walk, focus traps, device sweep, 500+ segment profile, render crash and resume.
- PK8: Pinokio install, Update, Reset, Deep reset on macOS and Windows.
- Listen to the Studio Narrator voice and the new demo; counsel glance at the licence files (#378).
- test-release-h item 7 (Mixed countdown, already verified live by Albus).

## Owner decisions

- #326 pre-release decisions, registry decision, #344 (Qwen3 commercial-safe engine), destructive steps.
- #337: run the `kind` column migration or not.
- #575: assemble with stale chapters (needs a mockup).
- #566 needs a real render log; #249 needs the queue rows from a recurrence.
- #322: U5 queue shortcut and U11 Commit and Queue.
- #196: whether the C6 copy-prompt stays dev-only; doc 21 ledger vs live casting and icon upload.
- Old unmerged branches to delete or keep: `chore/repo-scoped-seat-tokens`, `docs/challenge-the-premise-mandate`,
  `docs/roster-rename-status-close`, `feature/232-task-004-tombstone-gc`, `fable-cleanup-tier0-1-backup-pre-rebase`,
  and three `worktree-agent-*` branches (all from July to August).

## Release itself (ask-first)

Two independent reviews (content, readiness), release notes, strip planning scaffolding, merge #99 into
`main`, tag v2.0.0, merge the Pinokio wrapper PR, press sync, close the epics.
