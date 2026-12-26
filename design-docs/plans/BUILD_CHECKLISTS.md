# Build checklists

Every open issue sits in exactly one checklist below. A checklist is one clay run: what one writer
builds in one pass because the work shares an area of code or a document set. Each checklist's done
lines live in `.checklists/templates/<key>.toml`; a line tied to an issue is done when that issue is
closed. Run `python3 ~/.claude/plugins/cache/skill-arsenal/checklist-gate/0.28.1/scripts/checklist.py` as `checklist.py`.

Written 2026-12-19 from the plan audit the owner approved ("apply your recommended fixes"). The new
runs were started as drafts the same day; continue one with `checklist.py next <key> <run>`.

## 2.0 checklists (new)

| Checklist | Scope (one clay run) | Issues | Cut | Start command |
|---|---|---|---|---|
| `legacy-project-details-retirement`: Retire the legacy project-details editor and the uploads folder | frontend/src/pages/ProjectDetail/, ChapterEditor/ChapterEditorPage.tsx, CharacterSidebar.tsx, EditorTabs.tsx, the per-span select in ScriptView.tsx, their tests; UPLOAD_DIR and COVER_DIR in app/core/config.py and app/storage/manager.py | #443, #444 | 2.0 | `checklist.py start legacy-project-details-retirement v2.0.0 --draft` |
| `queue-recovery-and-render-cancel`: Queue recovery naming, server-side render cancel and cancelled-chapter progress | app/orchestration/ (recovery, segment_synthesis retry, generation_shared skip check), app/tts_server/server.py cancel markers, the plugin-contract note, the chapter orb after cancel | #393, #396, #388 | 2.0 | `checklist.py start queue-recovery-and-render-cancel v2.0.0 --draft` |

## Post-2.0 checklists (new, parked)

| Checklist | Scope (one clay run) | Issues | Cut | Start command |
|---|---|---|---|---|
| `snap-parity-and-span-save-tests`: UTF-16 snap parity and span-save regression tests (post-2.0) | frontend ScriptView.tsx selection offsets, the two word-boundary snap twins (TypeScript and app/domain/chapters/operations.py), useChapterPersistence.ts, one shared JSON fixture, an API-route pytest | #433, #434, #191 | post-2.0 | `checklist.py start snap-parity-and-span-save-tests post-2.0 --draft` |
| `orchestrator-throttle-and-boot-recovery`: Auto-throttle under memory pressure and resume or discard at boot (post-2.0) | app/orchestration/scheduler/ (cap_settings.py, resolve_effective_cap), a MemoryPressureMonitor fed by the TTS /health heartbeat, app/core/boot.py, startup reconciliation, the waiting_reason copy | #435, #448 | post-2.0 | `checklist.py start orchestrator-throttle-and-boot-recovery post-2.0 --draft` |
| `isolated-plugin-environments`: Isolated plugin environments for conflicting dependencies (post-2.0) | plugin install and preview (plugin_staging.py, the install route), a new env_provisioner, studio_plugin_sdk.subprocess_worker, design-docs/specs/plugin-contract.md, the Engines page install UI | #436 | post-2.0 | `checklist.py start isolated-plugin-environments post-2.0 --draft` |
| `jobs-move-and-large-file-splits`: Move app/jobs and split the three oversized frontend files (post-2.0) | app/jobs/ and its importers (boot.py, orchestration, routers, tests), the boundary guards, the affected specs; useStudioChapter.ts, EngineCard.tsx, PredictiveProgressBar.tsx | #437, #439 | post-2.0 | `checklist.py start jobs-move-and-large-file-splits post-2.0 --draft` |
| `audio-finishing-and-export-presets`: ACX loudness QA, silence trim and export presets (post-2.0) | a new app/engines/audio_qa.py, the post-render and assembly chain (wav_to_mp3, export_chapter_audio), the loudness sidecar and route, the Contents table, per-project audio settings | #308, #445, #447 | post-2.0 | `checklist.py start audio-finishing-and-export-presets post-2.0 --draft` |
| `performance-cue-export`: Send performance cues to ElevenLabs and SSML engines (post-2.0) | the export layer on resolve_rendering() (app/domain/chapters/rendering.py), export_capabilities_for() and the manifest capability fields, the senigami/studio-tts-elevenlabs repo and its registry pin; capability matrix and translators (W-PERF tasks 010 and 011 merged here) | #432 | post-2.0 | `checklist.py start performance-cue-export post-2.0 --draft` |
| `cloud-engines-with-stock-voices`: Cloud engines with stock voices: Fish Audio, Polly, Azure, Google (post-2.0) | one new senigami/studio-tts-* repo per engine, app/engines/official_registry.json pins, the stock-voice capability already in the contract, Voice Lab voice listing | #411, #412, #413, #414, #408 | post-2.0 | `checklist.py start cloud-engines-with-stock-voices post-2.0 --draft` |
| `editor-casting-and-review-tools`: Pronunciation, auditions, AI casting and listening notes in the chapter editor (post-2.0) | the Director's Console Cast and Listen tools, CastPalette.tsx, the lexicon (app/db/lexicon.py, routers/projects_lexicon.py, app/domain/text/pronunciation.py), audition render jobs; AI casting is one pointer item to proposals/ai_studio_agent/ | #428, #430, #429, #450 | post-2.0 | `checklist.py start editor-casting-and-review-tools post-2.0 --draft` |
| `voice-sharing-and-trained-models`: Hugging Face voice sharing and trained voice models (post-2.0) | the voice bundle and Hugging Face routes (routers/voices_huggingface.py, HuggingFaceDiscover.tsx), voice bundle storage, a trained-checkpoint workflow beside the voice | #115, #20 | post-2.0 | `checklist.py start voice-sharing-and-trained-models post-2.0 --draft` |
| `localization-and-multilingual-voice`: Interface localization and multilingual voice (post-2.0) | frontend/src/i18n/ (scaffold kept by owner ruling), the app root provider, string catalogs, a CI missing-key check, design-docs/specs/interface-localization.md; a short multilingual voice plan | #451, #375 | post-2.0 | `checklist.py start localization-and-multilingual-voice post-2.0 --draft` |
| `book-overview-insights-and-templates`: Book progress overview, local insights and series templates (post-2.0) | the book Contents view and library pages, the #232 chapter-summary function, read-only queries over the existing database, project create and series flows | #253, #449, #446 | post-2.0 | `checklist.py start book-overview-insights-and-templates post-2.0 --draft` |
| `security-follow-ups`: Device pairing, plugin signing and secrets at rest (post-2.0) | the LAN gate (#382) and Settings > Network, per-device credentials; verified-plugin checksum or signature checks in plugin install; encryption of plugin secret settings | #384, #307 | post-2.0 | `checklist.py start security-follow-ups post-2.0 --draft` |

## Existing runs that already hold the rest

These runs were already in progress. Their templates are not changed here, except that AR-2 left
release-4. Release run templates live in `active/final_release/checklists/`; the other two in
`.checklists/templates/`.

| Run | Scope | Issues |
|---|---|---|
| `release-2-0` | Release master work order: decisions, post-2.0 labels, the order of the cluster runs | #198 (post-2.0 capture epic), #326, #344 |
| `release-cd` | Stage 1 queue and parallel-render clusters C and D | #193, #249, #250, #286, #336, #337, #360, #387 |
| `release-h` | Stage 3 plugin contract and SDK readiness | #207, #209 |
| `release-4` | Stage 4 standalone engine repos, registry pins, Intel Mac message | #189, #365 |
| `release-i` | Integrations and chapter switching | #270, #366 |
| `release-j` | Stage 5 frontend polish: accessibility, UX, theme, library | #196, #321, #322, #438, #441 |
| `release-k` | Test quality and frontend testability | #78, #192, #213, #368, #372 |
| `release-ship` | Stage 6 docs, licence, distribution, owner gates, tag | #79, #190, #194, #195, #197, #201, #205, #323, #325, #343, #378, #379, #440, #442 |
| `188-chapter-editor-console` | Director's Console catalog tasks 001 to 018 and 020, plus the voice pickers | #188, #422 |
| `north-star-gaps` | Editor and text-safety gaps from the North Star review | #423, #424, #425, #426, #427, #431 |

New issues filed 2026-12-19 that fold into a release run: #438 and #441 (release-j), #440 and #442
(release-ship). #365's remaining work is the in-app message on the Engines page (release-4); the
install docs already say an Intel Mac can run Studio but not XTTS.

## Owner rulings, 2026-12-19

- AR-2 isolated plugin environments: post-2.0, out of epic #189 and release-4 (#436).
- BE-6 `app/jobs` move: post-2.0 (#437).
- #422 voice pickers: 2.0, built inside run 188. #431: 2.0 (north-star-gaps).
- #428, #429, #430, #432: post-2.0. AI casting (#429) is scoped as a high-level proposal in
  `proposals/ai_studio_agent/`; the W-PERF extraction hold stays until then.
- First-run onboarding: a small 3-step empty-library checklist in 2.0 (doc 10 U13); a tour later.
- No plan archive: done plans are deleted (doc 20).
- North Star text ownership: Write mode wins; round 4 is marked superseded.
- Hugging Face (#115): fast-follow, rewritten to the remaining gaps.
- Per-chapter parallel render cap: stays in FUTURE_WORK.
- Cap fixes: F5 (a cleared cap map beats the env var) and the #286 admission-clamp trade approved.
- `BUILTIN_PLUGINS` allowlist: struck; the per-manifest `built_in` key is what ships.
- LF-1, LF-2, LF-3: the 600-line norm is waived for 2.0; split when next touched (#439).
- Intel Mac XTTS (#365): unsupported, said in the docs and the app.
- Generic plugin setup loop in `run.sh` and `run.ps1`: deferred, reason in FUTURE_WORK.
- i18n scaffold: kept, post-2.0 (#451).
- The `--accent` rename question is moot: it shipped 2026-07-16 (design-system.md 1.17.0).
