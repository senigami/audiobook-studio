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

---

## Next up (checklist, 2026-12-17)

Tick in place. Each line names who does it.

- [x] **Owner:** restart the server, install ElevenLabs from the Engines page, verify, and render one
  ElevenLabs voice. First real run of an Engines-page install since the engines moved out (PR #417).
  Done 2026-12-18; voice creation fixed in PR #419.
- [ ] **Owner, Stage 1 check (release-cd):** already confirmed: a 3-voice XTTS chapter and an
  ElevenLabs test render. Still to try:
  - [x] a mixed chapter (XTTS plus ElevenLabs), 2026-12-18
  - [ ] more than one chapter in one render session
  - [ ] cancel mid-render, requeue, reload the page mid-render, restart the TTS Server, pause and
    resume, reorder chapters
  - [ ] finished audio still there after a requeue
  - [ ] site-redesign checks 1 to 18 (below, under Visual checks)
- [ ] **Agent:** after the owner's Stage 1 words, record the check, then the merged and plan-update
  steps of the release-cd checklist, then mark cluster cd on the release master checklist.
- [x] **Agent:** #390 plugin extraction acceptance, now that both engines install from their own
  repos: clean-machine install, UI walkthrough, a CI guard that each registry pin matches its repo's
  manifest. Done in PR #420; #390 closed 2026-12-19.
- [x] **Agent:** move #401 (Mistral help links) to the Voxtral repo, and close or re-scope #402 (lost
  Mistral key) now that Voxtral is an install. Done 2026-12-19: #401 is senigami/studio-tts-voxtral#1;
  #402 re-scoped (the v1 key sits in root `state.json` and is never migrated), in Backlog for the owner.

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

## Queue-group follow-ups (Backlog or owner decision, found 2026-10-04)

- **#335, #336, #337, #338, #339** (found in the #258 review, all Backlog): cancel during the reconcile
  window is invisible to `cancel()`; make the first terminal status final in `ProgressService`; split
  a `kind` field from `engine` on queue rows; stop a cancelled task being revived instead of
  repairing it afterwards; orchestrator cleanup (release and registry pop not in a `finally`).
- **#341**: flaky `test_grouped_progress_size_weighted` (thread timing); failed CI once on #340 and
  passed on rerun of the same commit.
- **#259** (resume re-renders a done segment): not reproduced as a done-segment re-render. Owner
  decision pending, see the ticket comment.
- **#333**: a queued or parked chapter shows two status words, the orb spins while paused, and the Up
  Next row has no "Waiting to start" label. Needs the owner's wording call.
- **#327** orphan audio after a failed cleanup (tombstones proposal), **#329** resume does not
  restart parked tasks, **#330** cancel-chapter route calls `.get()` on `Job`, **#332** recovery of
  Voxtral and segment-scoped rows needs `output_path`. All Backlog; only the owner promotes to Ready.

---

## 👁 Visual checks (owner-run, code already shipped)

These are the highest-value remaining items — the code is in and gate-passed, only live
observation is missing.

- **Release gating, Stage 1** — [release sequence](active/final_release/08_release_sequence.md)
  - Manual XTTS / ElevenLabs (an install since 2026-12-17; Voxtral is now optional) / mixed render verification session: cold-load preparing state → correct
    ETA; Voxtral immediate synthesis; mixed groups show preparing only where expected; cancel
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

## Owner design decisions blocking further work

- **W-PERF (per-span performance metadata / casting export)** — schedule the AI extraction
  pipeline + 5-target export layer (tasks 005–012, [detail](active/performance_script_model_execution/README.md)), or hold indefinitely? Safe additive schema/format/manifest work (1–3) already shipped.
- **HuggingFace voice interface / AI casting** — per-character multi-language handling in v1?
  In-app casting at release or fast-follow? ([HF plan](active/v2_huggingface_voice_interface.md), [casting plan](active/v2_voice_metadata_and_casting.md))
- **Backend namespace (006)** — `mixed.py` → `composite.py` rename decision; `JobHandlerRegistry` /
  plugin-driven reconciliation (`engine.check_output`) decision

## Code still to write

- **W-MIX** — `StatusOrb.tsx` distinct preparing appearance (optional, not in original acceptance
  criteria)
- **Generic plugin setup loop** in `run.sh`/`run.ps1` — implement or defer with rationale
  (carried over from `road_to_v2.md`, retired 2026-07-18)
- **Milestone 2 IA port (003)** — spans don't survive source-text resync, scoped in
  [proposals/span_resync_preservation.md](proposals/span_resync_preservation.md)
- **Milestone 3 simplification (005)**
  - LF-6 `progress/service.py` `enrich()` extraction — deliberately deferred to a follow-up
    session with closer supervision (dense, numbered historical bug fixes; mechanical cut-paste risk)
  - BE-6 rename/move `app/jobs` package — deliberately deferred to its own dedicated session
    (97 refs/~40 files, widest blast radius in this phase)
  - Four-way input-class consolidation (redesign-scale, still open); U10 z-index
  - LF-1 `useStudioChapter.ts` split — blocked on DC-1a, no payoff since DC-1b closed will-not-delete
- **Milestone 3 backend namespace (006)**
  - Namespace block remainder: rename voice namespace, reserve `plugins/` for app-behavior
    extensions, move engine-owned tests/fixtures into bundles
  - doc-06 cleanup: `transient/` consolidation, `app/infra/subprocess` implement-or-delete,
    `app/infra/{cache,events,db}` stub decision (C-3), API error handling normalization
  - Post-release/opportunistic: react-refresh lint warnings (11, demo stages), demo transport nits
- **Milestone 4 backlog**
  - **007 taxonomy** — C6 copyable icon image-generation prompt (owner direction, separate scope)
  - **008 UX/A11y/Perf** — U4 first-run/startup experience; U13 first-run onboarding (A5 keyboard
    drag-reorder deferred, no Framer Motion public API; U7 dropped 2026-07-14, no confirmed bug)
  - **010 standalone plugin repos** — extract XTTS into its own installable repo; extract Voxtral
    into its own installable repo; E2E acceptance test for the install flow + trust-warning test
    (5.3); `synthesis_mixed` registration items (doc 05 §4.1 Group 4); state/docs updates (6.1–6.3)
    + update-flow test (5.2) *(post-v2)*
- **Chapter editor art-program** — [plan](active/chapter_editor_catalog_completion/README.md), design decisions resolved 2026-06-26, scaffold + all four tool bodies shipped 2026-07-10:
  - Cast mode: mutation-batching collector queue (prerequisite for the rest), brush size selector,
    variation 3-way toggle, Match Voice eyedropper, Stage Direction/Performance Cue + Cue Editor
  - Booth mode: annotation gutter glyphs, playback speed control, session-only margin pins
  - Revise mode: real two-way segment split on buffer overflow (needs a new backend endpoint; the
    balanced-split algorithm itself is built and unit-tested)
  - Render-on-mode-exit (queue changed segments on Cast→any switch) + ambient On Air indicator
  - Kill Script/Source-Text tab pair; kill per-span inline dropdowns; unify generate actions
  - A11y keyboard model: roving-tabindex composite manuscript, `C+N` load-brush, `Shift+Arrow`
    range select *(hard requirement)*

## Release-gating checklist (owner-run, last)

[Full detail](master_fix_plan/tasks/011-release-gating.md) · [release sequence](active/final_release/08_release_sequence.md)

- [ ] Stage 1 (owner): manual render verification + site-redesign validation (see Visual checks above)
- [ ] Stage 2: doc-06 cleanup checkpoint + Phase-11 closeout + doc-01 plan-file corrections
- [ ] Stage 4: voice taxonomy Phase G C6 + standalone plugin repo extraction complete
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
