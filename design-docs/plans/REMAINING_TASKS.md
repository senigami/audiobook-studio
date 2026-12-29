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

## What is left for 2.0 (2026-12-29)

**Owner**

- [ ] Use the app: a long render with cancel, pause and resume, requeue and a page reload; then once
  with the keyboard only and once with a screen reader. Record the answers in the Repo Hub checklist.
- [ ] Listen to the Studio Narrator voice.
- [ ] Counsel's look at the licence files (#378).
- [ ] Approve the release: merge #99 into `main`, tag, publish the Pinokio wrapper update.

**Agent**

- [x] Spec check (SP9): done 2026-12-29 (PR #707).
- [ ] Rebuild `docs/demo` on the release commit.
- [ ] Record the gates of the release checklists as the owner's answers arrive.

**Not tested anywhere:** a Windows install, a Linux install outside CI, and a fresh install rendering a
chapter that mixes XTTS with a cloud voice (needs the owner's cloud key).

## Licence (#342, #343, #378)

Apache-2.0 for the 2.0 line only (`main` and 1.x stay CC0), with a NOTICE credit, `TRADEMARKS.md` and
the Studio Voice Licence, which covers no file today. The Studio Narrator voice that ships is the CC0
one from 1.8.5 (owner, 2026-12-29). The demo bundle shipped in #343, so that release gate is met. The commercial promise covers app code only:
the XTTS model is Coqui CPML (non-commercial). A commercial-safe local engine is #344, after 2.0.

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
  - Input-class consolidation: `.form-input` now has one definition and U10 z-index and LF-6
    `enrich()` are done (#194). Left: folding `.input-group input` and `.project-library-form-input`
    into `.form-input` changes how they look, so it needs an owner-approved visual change
    (design-system.md §6, Text inputs)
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
    ElevenLabs install from their own repos. Trust-warning test (5.3) and the state and docs
    updates (6.1 to 6.3, #623, #624) are done. Left: the clean-machine install check (5.1, owner);
    `synthesis_mixed` registration items (doc 05 §4.1 Group 4); update-flow test (5.2) *(post-v2)*
- **Chapter editor art-program:** catalog tasks 001 to 018 and 020 shipped in PR #455
  (2026-12-20, run `188-chapter-editor-console`, [plan](active/chapter_editor_catalog_completion/README.md));
  task 015 is partly built. #424, #453 and #454 are closed. Task 019
  (retire the Script/Source-Text tab pair and the per-span dropdown) is checklist
  `legacy-project-details-retirement`.

## Release-gating checklist (owner-run, last)

[Full detail](master_fix_plan/tasks/011-release-gating.md) · [release sequence](active/final_release/08_release_sequence.md)

- [ ] Stage 1 (owner): manual render verification + site-redesign validation (see Visual checks above)
- [ ] Stage 2: doc-06 cleanup checkpoint + Phase-11 closeout + doc-01 plan-file corrections
- [ ] Stage 4: Voxtral and ElevenLabs install from their own repos (XTTS and mixed stay bundled,
      OD-0047). Voice taxonomy Phase G incl. C6 is shipped (`VoiceDetailHeader.tsx`).
- [x] #343: new 2.0 demo bundle and Studio Narrator voice file
- [x] #379: Dependabot alerts. `studio-2.0` has the patched versions (`npm audit`: 0, 2026-12-29). GitHub
      still lists alerts because it reads `main`; check they clear once 2.0 merges.
- [ ] Stage 5: perf P1–P6 confirmed; final broad `pytest` gate; `npm audit` re-run (hygiene, was 0
      vulns at last check)
- [x] Stage 6: wiki pages W1/W3/W4 are written ([doc 13](active/final_release/13_wiki_corrections.md), #190)
- [ ] Stage 6: refresh the old wiki screenshots in `wiki/images/`
- [ ] Stage 6: demo/showcase + `v1.html` screenshot refresh; R6-T10 dead-code retirement
      (supervised, full-suite run)
- [ ] Stage 6: Pinokio PK3 (publish wrapper, owner) · PK7 done (#633) · PK8
      (smoke test macOS+Windows) · PK5/PK6/PK10 (update-flow hardening, deep-reset,
      bash-only doc); PK9 version pinning done (`requirements.lock`, #323)
- [x] Stage 6: SP9 spec-conformance cross-check pass, done 2026-12-29 (PR #707)
- [ ] Stage 6: release notes + install matrix + v2.0.0 tag
- [ ] Stage 6 cleanup: strip planning scaffolding before squash merge; before deleting any
      remaining spec-cited plan, repoint provenance first. **Execution plan with the exact
      spec→provenance citation map: [active/final_release/20_stale_docs_retirement.md](active/final_release/20_stale_docs_retirement.md)**
      (Section A already done; Section B is the repoint-then-delete remainder).

## Test-suite hygiene

- [x] **2026-07-10 low-value test pruning: done.** Re-checked 2026-12-24 (#192): every test the
      three "unmerged" commits (`751e6bd4`, `7753b3fd`, `f3493c36`) pruned or fixed is already gone
      or already strengthened on `studio-2.0` (most landed with the Phase 12.5 merge #126, the rest
      in #361, #362 and the Voice Lab rework), so nothing is left from that list. The wider prune
      (#483: PRs #488 to #492) was separate work.
- [x] The `ArchetypeQuickPick.tsx` hardcoded-style violation (a `#d33` fallback) was fixed in #212;
      `scripts/check_hardcoded_styles.py` is clean.
- [x] Frontend testability sweep (#192 A4 to A9): selector convention in
      `design-docs/engineering-rules/frontend-interactions.md` and `specs/testing-standards.md`
      1.0.9; keyed `data-testid`s and per-entity labels on Voices, Voice Lab, Library and Queue rows.

---

*When every item above clears and Stage 6's tag lands, this file should be empty — retire it and
say so in `COMPLETED_WORK.md` instead of leaving a stale checklist behind.*
