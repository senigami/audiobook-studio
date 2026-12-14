# Studio 2.0 release plan (2026-12-09)

Built from: the code audit of this date (three reports, kept local and not in the repo), the 57 open issues, the board, epic #190 and `design-docs/plans/active/final_release/08_release_sequence.md`.

Audited tree: `feature/342-apache-licence-attribution` at `aa7f20c2` (4 commits behind `origin/studio-2.0`; PRs #347, #349, #350 not included).

## Status 2026-12-14

- **Work order:** the checklists in `checklists/` (master `release-2-0.toml`, one child per cluster). They are the live state; this file is the reasoning behind them. Run state is in the checklist store, not in git.
- **Landed:** Wave 0 (#347, #349, #350; #376 licence, #377, #380 icon prompt; #243 risk accepted), Wave 1 A, B, E, F (PRs #363, #364, #367, #369, #370, with #361 and #362 for #192; A except #382 and the tour links below), Wave 2 G (#374).
- **Next:** Stage 1 baseline (full test suites on `studio-2.0`), then the owner decisions before clusters C and D.
- **Blocked on the owner:** #326 (incl. #313, which blocks cluster H), #365.
- **Dependabot alerts:** handled at release, in the ship checklist (#379).
- **After 2.0:** the items below carry the `post-2.0` label, except #344, which waits on decision 5.
- The three audit reports named here stay local (`.agent/audits/2026-12-09/`); blockers 1, 3 and 4 below are fixed on `studio-2.0`; for 2 the registry URLs are gone, and the tour's plugin links get repointed with the registry decision (master step decide-registry).

## Audit totals

| Area | P0 | P1 | P2 | P3 | Report |
|---|---|---|---|---|---|
| Backend core | 1 | 6 | 14 | 10 | `backend-core.md` |
| Engines, plugins, launchers, CI | 2 | 8 | 15 | 7 | `engines-plugins.md` |
| Frontend | 1 | 6 | 8 | 4 | `frontend.md` |
| Total | 4 | 20 | 37 | 21 | 82 findings |

Evidence level: every finding cites `path:line` from a code read. Nothing was reproduced in a running app. The four P0s and the backend and engine P1s named below were re-read by the orchestrator and hold in the code. The rest are the auditors' claims, **unverified** by a second reader. The backend pytest suite did not run (the runner was denied permission), so "tests green" is **unverified** today.

## The four release blockers found

1. **Any website can install a plugin** (`app/api/web.py:525`, `app/api/routers/engines_plugins.py:80`). No Origin or Host check, and the LAN gate trusts loopback, so a page open in the user's browser can POST a plugin zip to the local app.
2. **"Official" plugins install from a GitHub org nobody owns** (`app/engines/official_registry.py:19,33`). `github.com/audiobook-studio` returns 404. Whoever registers it ships code to every user who clicks Install.
3. **Install fails off Apple Silicon** (`run.sh:210`, `run.ps1:340`). CPU and CUDA installs pass `--index-url`, which replaces PyPI, so `coqui-tts` and friends cannot be found. Checked by the auditor with curl; not run on a Windows or Linux machine.
4. **Cast tool can save chapter A's title into chapter B** (`frontend/src/hooks/chapter/useChapterLoader.ts:41-90`). The "last loaded" refs are never reset on a chapter switch or updated after a save.

## Order of work

Each cluster is one `build` run and one PR into `studio-2.0`. Stop stage is `--until baked` for clusters A to F (release risk), `--until detailed` for the rest.

### Wave 0: land what is already built

- Owner merge word on PR #347 (#346 tour-only demo), #349 (#320 cap guard), #350 (#278 error leaks). Then the after-merge steps and the press-site rsync.
- Push `feature/342-apache-licence-attribution` and open its PR (15 commits, unpushed). Run 06 tasks 008, 010, 011 still owed.
- Apply the stale-doc patch (`.memory/closeout/stale-doc-patch-2026-10-06.md`) as its own PR.
- Triage #348 (outside user, Windows, Pinokio, v1 code path: espeak-ng version parse crash). No board status yet.
- Run the backend pytest suite once for a baseline.

### Wave 1: correctness and safety (the audit's P0 and P1 items)

- **A. Network perimeter.** Origin and Host check on every mutating route; extend the LAN restriction (#382); fix or remove the official registry URLs and repoint the tour's plugin links; Windows voice-bundle absolute-path write (`app/domain/voices/bundles.py:382`); bundle size limits and version check. Existing tickets: #278, #243, #269.
- **B. Install and launch.** `--extra-index-url` in place of `--index-url`; pin torch with coqui; stop running end users under `uvicorn --reload`; XTTS env install all-or-nothing; `TTS_ENV_DIR` honoured by the plugin. Existing tickets: #323, #348.
- **C. TTS Server lifecycle.** Manual restart leaves the server dead (`app/engines/watchdog.py:279`); first-spawn failure is permanent; shutdown never stops the server; warm workers outlive it; "Refresh plugins" kills in-flight jobs; plugin load has no timeout.
- **D. Queue and orchestrator.** Pause drops waiting tasks (same as #329); each queued chapter pins a threadpool thread, so queueing more than 40 chapters hangs the API; reorder does nothing; recovery cannot rebuild most task types (#332) and runs too early; requeue deletes finished audio first. Existing tickets: #327, #329, #330, #332, #333, #335, #336, #337, #338, #339, #341, #249, #259, #250, #286, #320.
- **E. Data safety.** Cast tool title bleed and header desync; chapter saves have no revision guard; v1 to v2 project layout migration has no caller; legacy `state.json` migration is a silent no-op (two broken imports); backups built in RAM, fail on non-Latin titles, restore is non-atomic; deleting a project leaves its render running.
- **F. Assembly.** Cancel does not stop ffmpeg; `AssemblyTask.run()` is dead and the legacy `app.jobs` handler runs instead, skipping the path-safety check; malformed `chapter_ids` assembles the whole book.

### Wave 2: clean break and the plugin contract (doc 08 Stages 2 and 3)

- **G. Legacy removal.** The 21 P3 findings plus #205, #325, #194. Depends on F (the legacy assembly handler goes once `AssemblyTask` is live).
- **H. Plugin contract.** Gate 3b: XTTS and Voxtral still import `app.*` (#204, #189); `preprocess_request` hooks never run (#209); SDK unusable outside a host (#207); `min_studio` never checked; engine-id rules disagree; `built_in` flag self-declared. Needs the owner's answer on #313.

### Wave 3: frontend finish (doc 08 Stage 5)

- **I. Frontend defects.** Queue never hydrates if the backend was down at page load; queue removal dropped if the drawer closes within 4 s; saves ignore HTTP status; bulk export opens one bundle; the eight P2s. Existing: #270.
- **J. Accessibility and UX.** #321 (axe gate, h1s, labels), #322, #196.
- **K. Tests.** #78, #192, #213, CI gaps (credit-check snippet not wired, checks present but not run).

### Wave 4: ship (doc 08 Stage 6)

- #343 new demo bundle and Studio Narrator voice file (release gate recorded in REMAINING_TASKS).
- #342 leftovers: cover-art provenance, voice-licence caveats, counsel glance, CI snippet.
- Wiki and docs: #201, #197, doc 13 corrections, user-doc gaps 1 to 5, SP9 spec conformance (gates the tag).
- Pinokio: PK3 publish wrapper, PK7, PK8 smoke test on macOS and Windows (#323).
- Owner visual and live verification gate (#195), then release notes, install matrix, tag `v2.0.0`, merge PR #99 into `main`.

### After 2.0 (not gating)

#20, #115, #188, #191, #198, #253, #307, #308, #344 (unless the owner makes it a gate), PR #122.

## Decisions only the owner can make

1. The nine in #326 (#292, #293, #313 to #319). #313 and #315 block clusters H and Stage 4.
2. ~~Default network bind~~ **Decided 2026-12-09 (owner): the default bind stays as it is so other machines can reach the app.** Cluster A keeps it and tightens the perimeter instead (Origin and Host checks landed in #367; the LAN restriction is #382).
3. Official plugin registry: register the GitHub org, point at `senigami`, or drop the panel for 2.0.
4. Does the OD-0041 ban on queue and progress cover the tour's mock Queue drawer (`frontend/src/demo/stages/siteMockupStage.tsx:76-345`)?
5. Is #344 (a commercial-safe engine) a 2.0 gate or a fast follow?
6. How to file the audit findings: the security ones should not go into public issues with exploit detail.

## Known gaps in this plan

- The prior audit folder `design-docs/plans/audit_systemic_bug_classes/` is not in this checkout, so overlap with it was not ruled out.
- Unread code (listed in each report): most of `app/orchestration/progress/`, `segment_synthesis.py`, `domain/voices`, ScriptView, QueueItem, the ETA maths, the Engines and Integrations pages, parts of plugin verification.
- Plan-doc status markers in this repo have been wrong before; each epic's items get re-checked against the code when its cluster starts.
