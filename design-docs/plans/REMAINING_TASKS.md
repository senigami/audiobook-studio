# Remaining Tasks & Verification Needed

**The single place to check for what's still open before v2.0.0 ships.** Everything here is
either unfinished code, an owner design decision blocking further work, or a `👁 VISUAL CHECK`
that requires a human to look at the live app — tests cannot substitute for these. Completed work
is summarized in [COMPLETED_WORK.md](COMPLETED_WORK.md); anything post-release belongs in
[FUTURE_WORK.md](FUTURE_WORK.md) instead of here.

**Release order:** [active/final_release/RELEASE_PLAN.md](active/final_release/RELEASE_PLAN.md) and its
checklists in `active/final_release/checklists/` set the order of work for 2.0. Where this file and
the plan disagree, the plan wins.

Each item links to its detail file where one exists. Check items off in place; when a whole
section clears, delete it from here and add a line to `COMPLETED_WORK.md`.

**Build checklists:** [BUILD_CHECKLISTS.md](BUILD_CHECKLISTS.md) maps every open issue to the one
checklist that builds it (release runs, new 2.0 runs and post-2.0 runs), and records the owner
rulings of 2026-12-19.

---

## Next up (checklist, 2026-12-17)

Tick in place. Each line names who does it.

- [ ] **Owner, Stage 1 check (release-cd):** already confirmed: a 3-voice XTTS chapter and an
  ElevenLabs test render. Still to try:
  - [ ] more than one chapter in one render session
  - [ ] cancel mid-render, requeue, reload the page mid-render, restart the TTS Server, pause and
    resume, reorder chapters
  - [ ] finished audio still there after a requeue
  - [ ] site-redesign checks 1 to 18 (below, under Visual checks)
- [ ] **Agent:** after the owner's Stage 1 words, record the check, then the merged and plan-update
  steps of the release-cd checklist, then mark cluster cd on the release master checklist.

## In review (open PRs into studio-2.0)

Nothing is open (2026-12-17). Everything merged since October is listed under "Release 2.0 work" in
`COMPLETED_WORK.md`.

## Release 2.0 licence and credit (#342, merged 2026-12-14 as #376)

Apache-2.0 for the 2.0 line only (`main` and 1.x stay CC0), copyright "Steven L. Dunn, Bright Oddity
Press", a NOTICE credit, a `TRADEMARKS.md`, and a credited Studio Voice Licence (non-commercial with
required credit; commercial use by written permission). The Studio Voice Licence binds only the NEW
Studio Narrator voice file: the old sample and latent file are already public under CC0 in the v1.8.5
release `demo.zip`.

- **Release gate:** no 2.0 release before **#343** (new 2.0 demo bundle and new Studio Narrator voice
  file) lands, or the voice sentences are removed from the licence and credit text.
- **#344** (commercial-safe local engine, Qwen3-TTS first): the commercial promise is scoped to app
  code because the XTTS model is Coqui CPML (non-commercial); the app sets `COQUI_TOS_AGREED=1`
  silently in the XTTS plugin, which a follow-up ticket from #342 covers.
- Leftovers (cover-art provenance, voice-licence caveats, counsel glance at the legal files, the CI
  credit-check snippet) are tracked in **#378** and in the release ship checklist.

## Queue-group follow-ups

- **#336, #337** (found in the #258 review): make the first terminal status final in
  `ProgressService`; split a `kind` field from `engine` on queue rows. Both sit in release-cd.
- **#393, #396, #388**: timed-out render keeps running on the TTS server, recovered fan-out WAV name,
  cancelled chapter keeps its finished segments. Checklist `queue-recovery-and-render-cancel`.

---

## 👁 Visual checks (owner-run, code already shipped)

These are the highest-value remaining items — the code is in and gate-passed, only live
observation is missing.

- **Release gating, Stage 1** — [release sequence](active/final_release/08_release_sequence.md)
  - Manual XTTS / ElevenLabs (an install since 2026-12-17; Voxtral is now optional) / mixed render verification session: cold-load preparing state → correct
    ETA; Voxtral (an optional install) immediate synthesis; mixed groups show preparing only where expected; cancel
    mid-render clears cleanly; concurrent renders respect fairness/priority mode
  - Site-redesign live-app validation items 1–18 + manually verify fixed-but-pending Phase-11
    behaviors
- **Cancel without a red card (#258, merged 2026-10-04, PR #340)** - owner verification pending: cancel
  a render in the app and confirm no red "Unavailable Synthesis" card. Accepted trade-offs: a cancelled
  gateway job never shows Cancelled; a freshly cancelled chapter can briefly show its previous done
  row; the empty-engine label "Synthesis" is a placeholder for Dean. The owner's running app still
  serves the old frontend build until it is rebuilt from `studio-2.0`.
- **Render-block grain (#232), merged 2026-09-03** — code shipped, owner verification outstanding
  - Full real-TTS render → crash → restart → resume-percentage observation end to end. The owner
    confirmed this manually before merge; it has never been independently reproduced, and the
    collapse migration is destructive and one-way with no `down()` anywhere (#263).
  - Preparing-with-progress (#237, fixed 2026-09-03): a parallel XTTS render at cap 2, watching the
    Segment detail table for any row still reading "Preparing" with a nonzero percentage. A unit
    test proved the mechanism reachable and it is fixed; nobody has confirmed it was the mechanism
    behind the original screenshot. A row still showing it means a second cause exists.

- **W-PAR render monitor** (Phases 1–3, all code shipped 2026-07-12) — [detail](active/parallel-segment-rendering/10-phase2-render-monitor.md)
  - Real char-weighted segment blocks + failure cue on a live render, cap ≥2 (task 008)
  - Peek strip auto-appear/expand in both light and dark theme (task 011)
  - XTTS `max_concurrent_workers=4` + per-engine override → restart → confirm 4 concurrent renders
    actually occur (task 012)
  - Bracketed ETA showing a real range/"estimating…" on a live parallel render (task 013)
  - Two chapters rendering simultaneously → two independent monitor strips, light + dark (task 015)
- **Audio player + waveform scrubber** (004) — owner sign-off pending, see
  [02-roadmap.md](active/audio_player_completion_004/02-roadmap.md): scope-agnostic playback,
  segment prev/next + "Block N of M", waveform tape (open/scrub/motion toggle/minimap/zoom),
  peaks-sidecar fallback above 10min, reduced-motion static tape
- **Styling separation (005)** — owner visual sign-off still pending on the token re-skin
- **Recording cue & persona samples** — owner generates the 103 default portrait images from
  `design-docs/reference/voice-archetypes/default-portrait-prompts.md` into
  `frontend/public/archetype-portraits/`; owner live-verifies the character library end-to-end
  (picker ranking/narrowing, dev-mode copy button, mad-lib composed cue/image prompts,
  square-portrait output) — not yet done, this worktree had no local Python venv for a backend
  click-through
- **Stage 6 demo + screenshots** — the public demo is the tour only (#346, merged with #347): check it
  loads with no broken assets. The `v1.html` demo iframe is retired. The press-site copy in
  bright-oddity-press `site/audiobook-studio/demo/` was re-synced from `docs/demo` but not deployed.
  Pinokio PK8 fresh macOS install → launches, home loads, can create a
  project

## Owner design decisions

Settled 2026-12-19; see "Owner rulings" in [BUILD_CHECKLISTS.md](BUILD_CHECKLISTS.md). W-PERF
extraction stays on hold; AI casting (#429) is post-2.0 and scoped in
[proposals/ai_studio_agent/](proposals/ai_studio_agent/); cue export (#432) is post-2.0; Hugging
Face (#115) is a fast-follow; the `JobHandlerRegistry` question moves with BE-6 (post-2.0).

## Code still to write

- **Milestone 3 simplification (005)**
  - LF-6 `progress/service.py` `enrich()` extraction — deliberately deferred to a follow-up
    session with closer supervision (dense, numbered historical bug fixes; mechanical cut-paste risk)
  - Four-way input-class consolidation (redesign-scale, still open); U10 z-index
  - LF-1, LF-2, LF-3 (`useStudioChapter.ts`, `EngineCard.tsx`, `PredictiveProgressBar.tsx`): the
    600-line norm is waived for the release; split when next touched (post-2.0)
- **Milestone 3 backend namespace (006)**
  - Namespace block remainder: rename voice namespace, reserve `plugins/` for app-behavior
    extensions, move engine-owned tests/fixtures into bundles
  - doc-06 cleanup: `transient/` consolidation, `app/infra/subprocess` implement-or-delete,
    `app/infra/{cache,events,db}` stub decision (C-3), API error handling normalization
  - Post-release/opportunistic: demo transport nits
- **Milestone 4 backlog**
  - **007 taxonomy** — C6 copyable icon image-generation prompt (owner direction, separate scope)
  - **008 UX/A11y/Perf:** U4 first-run/startup experience; U13 first-run onboarding as a small
    3-step empty-library checklist in 2.0 (a guided tour stays post-2.0)
  - **010 standalone plugin repos:** XTTS and mixed stay bundled (OD-0047); Voxtral and
    ElevenLabs install from their own repos. Left: E2E acceptance test for the install flow +
    trust-warning test (5.3); `synthesis_mixed` registration items (doc 05 §4.1 Group 4);
    state/docs updates (6.1–6.3) + update-flow test (5.2) *(post-v2)*
- **Chapter editor art-program:** catalog tasks 001 to 018 and 020 shipped in PR #455
  (2026-12-20, run `188-chapter-editor-console`, [plan](active/chapter_editor_catalog_completion/README.md));
  task 015 is partly built. Open from #188: #424, plus #453, #454 (#422, #425, #427 and #431 ship in the editor north-star gaps PR). Task 019
  (retire the Script/Source-Text tab pair and the per-span dropdown) is checklist
  `legacy-project-details-retirement`.

## Release-gating checklist (owner-run, last)

[Full detail](master_fix_plan/tasks/011-release-gating.md) · [release sequence](active/final_release/08_release_sequence.md)

- [ ] Stage 1 (owner): manual render verification + site-redesign validation (see Visual checks above)
- [ ] Stage 2: doc-06 cleanup checkpoint + Phase-11 closeout + doc-01 plan-file corrections
- [ ] Stage 4: Voxtral and ElevenLabs install from their own repos (XTTS and mixed stay bundled,
      OD-0047). Voice taxonomy Phase G incl. C6 is shipped (`VoiceDetailHeader.tsx`).
- [ ] #343: new 2.0 demo bundle and Studio Narrator voice file (licence release gate above)
- [ ] #379: open Dependabot alerts, handled in the release ship checklist
- [ ] Stage 5: perf P1–P6 confirmed; final broad `pytest` gate; `npm audit` re-run (hygiene, was 0
      vulns at last check)
- [ ] Stage 6: wiki — W1/W3/W4 items (WAV/MP3 callout, responsive/theming/plugin-distro pages,
      Mixed Generation concept); refresh 12 stale wiki screenshots
- [ ] Stage 6: demo/showcase + `v1.html` screenshot refresh; R6-T10 dead-code retirement
      (supervised, full-suite run)
- [ ] Stage 6: Pinokio PK3 (publish wrapper, owner) · PK7 (demo bundle refresh, needs 007) · PK8
      (smoke test macOS+Windows) · PK5/PK6/PK9/PK10 (update-flow hardening, deep-reset,
      version-pinning, bash-only doc)
- [ ] Stage 6: SP9 spec-conformance cross-check pass *(gates the tag)*
- [ ] Stage 6: release notes + install matrix + v2.0.0 tag
- [ ] Stage 6 cleanup: strip planning scaffolding before squash merge; before deleting any
      remaining spec-cited plan, repoint provenance first. **Execution plan with the exact
      spec→provenance citation map: [active/final_release/20_stale_docs_retirement.md](active/final_release/20_stale_docs_retirement.md)**
      (Section A already done; Section B is the repoint-then-delete remainder).

## Test-suite hygiene

- [ ] **Finish the 2026-07-10 low-value test pruning.** A December pass landed (#361 frontend, #362
      backend, 2026-12-09); #192 stays open for what is left (cluster K). The notes
      below are from before that pass. The audit landed
      (`active/final_release/audits/`) and most of its execution branches merged, but three never did:
      Voices/VoiceLab (`751e6bd4`), backend DB (`7753b3fd`), and misc frontend pages (`f3493c36`), all
      on `origin/studio2/phase-12.5-style`. The work is pushed and safe, just unmerged.
      **Do not cherry-pick** — all three conflict in the same three VoiceLab test files
      (`TestSection.test.tsx`, `VariantsSection.test.tsx`, `VoiceIconControls.test.tsx`), which have
      moved on since. Redo the deletions against today's files instead, using each commit as the list
      of what to remove and re-checking each against `testing-standards.md` R1–R4 before deleting
      (a test that was low-value in July may have become load-bearing since). Rough cost: an hour.
      Worth doing: the vitest suite leaks memory, so a smaller suite is a real win.
- [ ] Fix the hardcoded-style violation at `frontend/src/pages/Voices/.../ArchetypeQuickPick.tsx:242`
      (found in passing during the 2026-07-29 reconciliation; unrelated to the branches assessed).

---

*When every item above clears and Stage 6's tag lands, this file should be empty — retire it and
say so in `COMPLETED_WORK.md` instead of leaving a stale checklist behind.*
