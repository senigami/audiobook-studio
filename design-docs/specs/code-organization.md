# SP10 — Code Organization Spec

```
spec_version: 1.8.3
status: active
created: 2026-06-10
updated: 2027-01-01
sources: app/api/web.py, app/api/tts_api.py, app/api/ws.py,
         app/core/boot.py, app/core/config.py, app/core/security.py,
         app/db/state.py, app/engines/bridge.py, app/engines/registry.py,
         app/orchestration/tasks/base.py, app/utils/pathing.py,
         frontend/src/app/, frontend/src/pages/, frontend/src/components/,
         frontend/src/theme/, frontend/tests/, scripts/check_hardcoded_styles.py,
         frontend/vite.demo.config.ts, frontend/src/demo/, frontend/src/help/,
         scripts/check_demo_build.py
```

> **TL;DR:** Every file has exactly one home; new code goes in the narrowest matching bucket, and modules that cross bucket boundaries are bugs.

## Changelog

| Version | Date       | Summary                                                     |
|---------|------------|-------------------------------------------------------------|
| 1.8.3 | 2027-01-01 | **The demo keeps text typed in Write (#687).** §5.1: the sample server answers a chapter text save and cuts the chapter's lines again in memory. |
| 1.8.2 | 2027-01-01 | **A Help topic's own address is a build seam (#690).** `@/help/topicHref` is `/help/<topic>` in the app and `#/handbook/<topic>` in the public build, where a topic opened in a new tab has no `/help` page. |
| 1.8.1 | 2027-01-01 | Section 3.8: `handle_voice_job` has no caller now that the SDK's `run_voice_job` and the `tts_xtts` `voice_adapter` are removed (#752). |
| 1.8.0 | 2026-12-31 | **The public demo has real sound.** §5.1: recorded clips of the sample lines in the demo's three voices. |
| 1.7.1 | 2026-12-30 | Plans and open work live on the GitHub board and in issues. |
| 1.7.0 | 2026-12-28 | **Help in the app, and the handbook is the same pages (#675).** `frontend/src/help/` holds the pages (Markdown), their order and the one reader; §5.1 gains `#/handbook` and how a scene figure is addressed. The jQuery handbook, its JSON content and its build script are deleted; `docs/handbook/index.html` only forwards. |
| 1.6.2 | 2026-12-28 | §5.1: the public build also aliases out the dev routes and developer mode; a scene page takes `theme=` in its address. |
| 1.6.1 | 2026-12-27 | §5.1: a scene page is a stage frame plus a caption bar at every width, and a step's target must be visible. |
| 1.6.0 | 2026-12-27 | **The public demo is the real app on sample data (#675).** §5.1 rewritten: `demo/sampleServer/`, self-playing scenes, `demo/scenePlayer/`; the site-mockup tour stage, its redirect and `demoAsset()` are deleted. |
| 1.5.6 | 2026-12-27 | Corrections: repository and frontend trees match the folders on disk. |
| 1.5.5   | 2026-12-24 | **Three small modules split out (#529, #531).** `app/db/state_job_audio.py` (finished-audio lookup and the ffprobe run before the state lock) and `app/db/state_job_maintenance.py` (bulk job delete, clear, per-chapter purge) come out of `state_jobs.py`, which stays under the size limit; `app/domain/chapters/render_output.py` holds the engine-agnostic chapter render helpers the orchestrator and generation route used to import from the Mixed handler. |
| 1.5.4   | 2026-12-22 | **`app/jobs/` described as it is.** Section 3.8 no longer calls it a legacy worker loop: it is the job-handler registry plus `worker_voice.handle_voice_job`, which stays only as the target the SDK wraps for the `tts_xtts` `voice_adapter`. The registry no longer registers `handle_voice_job` as a host handler for the `voice_build`, `voice_test`, `sample_build` and `sample_test` kinds: no task produces the `voice_*` kinds, and for an engine without its own `worker_logic` (ElevenLabs) the `sample_*` registrations intercepted `SampleBuildTask`/`SampleTestTask` before their own `run()`, then skipped synthesis whenever a sample file already existed. Corrects the 1.5.2 note. |
| 1.5.3   | 2026-12-17 | **Installed engines land in `tts_engines/` but are not tracked.** Voxtral and ElevenLabs left the checkout (they install from their own repos, see engines-and-plugins.md 1.8.0); `.gitignore` ignores `tts_engines/*` except `__init__.py`, `tts_xtts` and `tts_mixed`, and §4 lists only those two as shipped. |
| 1.5.2   | 2026-12-09 | **Legacy and v1 surface cleanup.** Retired `app/infra/`, the four duplicate `app/studio_plugin_sdk/{_import_utils,context,errors,plugin_utils}.py` shims (only `app/studio_plugin_sdk/__init__.py` remains as a host-compatibility shim), the unused `app/jobs/worker_metrics.py` module, `app/domain/voices/{preview,samples}.py`, the shadowed chapter-cancel route, and the frontend marker/stub factories (`editor-session.ts`, `notifications.ts`, throwing `api/client.ts` and `api/queries/index.ts` factories, null route/provider/shell factories) plus the eleven unprefixed v1 Vite proxies. `app.jobs.worker_voice` remains only as the live host dispatch target for `tts_xtts`'s `voice_adapter`. |
| 1.5.1   | 2026-10-06 | **§5.1 clarified.** The file allowlist applies to the tour build only; `build:demo:full` still uses all of `frontend/public`. The stage index also sits behind the `demoExtras` seam, so the tour bundle carries no index or styleguide text, and `check_demo_build.py` flags it. |
| 1.5.0   | 2026-10-06 | **Public demo is the app tour only.** New §5.1: `build:demo` is tour-only by default (other stages, scenes and the styleguide are aliased out via `demoExtras`), `build:demo:full` keeps the internal showcase; demo images resolve through `demoAsset()` (no root-absolute asset paths); the tour build ships only the files in `frontend/demo-public-allowlist.json`; the app tour stage has no transport bar; `scripts/check_demo_build.py` and `scripts/demo_subpath_crawl.mjs` are the checks. |
| 1.4.0   | 2026-07-16 | **Namespace rename: `plugins/` → `tts_engines/` (PR brief 006).** The engine-plugin directory (§2, §4) is renamed repo-wide: `plugins/tts_xtts`, `plugins/tts_voxtral`, `plugins/tts_mixed` are now `tts_engines/tts_xtts`, `tts_engines/tts_voxtral`, `tts_engines/tts_mixed`. Pure rename — every importer (`app/core/config.py`'s `PLUGINS_DIR` default, `conftest.py`, `pytest.ini` `testpaths`, `plugin_loader.py`/`plugin_manifest.py` discovery-root docstrings) updated in the same change; `plugins/` is reserved going forward for app-behavior (non-engine) extensions. No behavior change; HTTP routes under `/plugins/*` (refresh/import/preview/confirm/staging) are unaffected — those are API paths, not filesystem paths, and keep their existing names. |
| 1.3.0   | 2026-07-16 | **`app/tts_server/plugin_loader.py` split.** Documented the new `plugin_manifest.py` module (§3.6): manifest load/validate/dependency-check/concurrency-limit surface extracted; `plugin_loader.py` retains plugin instantiation and the registry. |
| 1.2.0   | 2026-07-10 | **Styling-separation plan complete (ST-1–ST-4).** Documented the `theme/components.css` monolith split into `theme/components/` (11 domain-scoped files: `core.css`, `nav.css`, `book.css`, `book-tabs.css`, `publish.css`, `activity.css`, `shared.css`, `player.css`, `voice-lab.css`, `review-tools.css`, `misc.css`), assembled via `@import` in `theme/index.css` in load-bearing cascade order. Added `theme/` subtree detail to the frontend layout tree. Recorded the new CI regression guard (`scripts/check_hardcoded_styles.py`, wired into `.github/workflows/ci.yml`) that rejects new hardcoded hex/rgb color literals in `style={{}}` blocks repo-wide, in `theme/components/*.css`, and in 5 named co-located stylesheets this plan added, plus raw px spacing literals that exactly match a `--space-*` token (scoped to the ST-3-converted file set) — a targeted, named-file guard, not a blanket repo-wide CSS scan (adversarial review, 2026-07-10). |
| 1.1.0   | 2026-06-16 | Fix page entry convention to `<Page>Route.tsx`; describe actual `api/` shape; add missing `frontend/src/` dirs; carve out `app.jobs.registry` from import ban |
| 1.0.0   | 2026-06-10 | Initial spec documenting Studio 2.0 layout and conventions  |

---

## 1. Purpose

This spec is the authoritative map of where code lives and where new code MUST
go.  It defines the directory layout for both the Python backend and the React
frontend, documents module boundary rules, and provides placement guidance for
common extension points (new engines, routes, task types, path helpers, pages,
components, hooks).

Cross-references: import-time side effect rules are in
[system-architecture.md §10](system-architecture.md); path-safety rules are in
`design-docs/engineering-rules/backend-paths.md`; boot-sequence ordering is in
[system-architecture.md §4](system-architecture.md).

---

## 2. Top-Level Repository Layout

```
audiobook-factory/
  app/                   # Studio main-process Python package
  tts_engines/           # Self-contained engine plugins
  frontend/              # React + TypeScript UI
  tests/                 # Backend pytest suite (mirrors app/ layout)
  docs/                  # Public GitHub Pages site (landing page, demo, handbook)
  design-docs/specs/     # Canonical specs (this directory)
  design-docs/decisions/ # Architecture Decision Records
  wiki/                  # End-user documentation + Changelog
  run.py                 # App entry point (exposes `app` from app/api/web.py)
  tts_server.py          # TTS Server subprocess entry point
  pytest.ini             # Collects from BOTH tests/ and tts_engines/; runs --cov=app
  pyproject.toml         # Ruff config (line-length 120)
```

(The former top-level `audiobook.py` / `audit_routes.py` legacy utilities and the
empty `app.db` / `database.sqlite` placeholders were removed in the foundation
cleanup — see `wiki/Changelog.md` 2026-06-20.)

---

## 3. Backend Layout (`app/`)

### 3.1 `app/api/`

| Path | Responsibility |
|---|---|
| `web.py` | FastAPI app object; `startup_event`/`shutdown_event`; mounts routers + static roots + SPA catch-all |
| `ws.py` | WebSocket manager (`/ws`); `broadcast_*` helpers |
| `tts_api.py` | External TTS gateway sub-app (mounted at `/api/v1/tts`); guarded by `verify_api_key` + `rate_limit` |
| `routers/` | One module per domain, registered in `web.py`: `projects`, `chapters`, `voices`, `queue`, `settings`, `generation`, `system`, `analysis`, `migration`, `engines`. (Several domains span multiple files, e.g. `projects*.py`, `chapters*.py`, `voices*.py`.) |

New API endpoints MUST go in `app/api/routers/<domain>.py`.  Adding a new
domain MUST include registering the router in `web.py` via `app.include_router`.

### 3.2 `app/core/`

| Path | Responsibility |
|---|---|
| `boot.py` | Explicit boot sequence — the ONLY place for startup side effects |
| `config.py` | Env var resolution; all storage roots derived here |
| `security.py` | `verify_api_key`, `rate_limit`, HMAC compare helpers |

### 3.3 `app/db/`

| Path | Responsibility |
|---|---|
| `state.py` | Facade re-exporting from decomposed modules below |
| `state_jobs.py` | In-memory job store (`state.json`); job listeners; authoritative for live status |
| `state_job_audio.py` | Finished-job audio lookup; ffprobe before `update_job` takes the state lock |
| `state_job_maintenance.py` | Bulk job removal: delete, clear, per-chapter purge |
| `state_settings.py` | Settings read/write within `state.json` |
| `state_performance.py` | Performance sample read/write |
| `state_helpers.py` | Shared atomicity primitives (`_atomic_write_text`, locks) |
| `queue.py` | SQLite `processing_queue` table operations |
| `speakers.py` | Voice profile filesystem + DB operations |
| `__init__.py` | Re-exports for external callers; MUST NOT auto-migrate on import |

The job-tracking contract (dual-store semantics, terminal reset, reconciliation)
is documented in [queue-jobs.md](queue-jobs.md).

### 3.4 `app/engines/`

| Path | Responsibility |
|---|---|
| `bridge.py` | `VoiceBridge` — single routing point for synthesis requests |
| `bridge_remote.py` | HTTP dispatch to TTS Server |
| `registry.py` | Engine metadata cache (5-second TTL; sourced from TTS Server `GET /engines`) |
| `tts_client.py` | Low-level HTTP client to the TTS Server (`ping()` hits `/ready`) |
| `voice/sdk.py` | SDK dataclasses: `TTSRequest`, `TTSResult`, `TimingEvent`, etc. |
| `voice/base.py` | `StudioTTSEngine` ABC + base engine helpers shared by all engine implementations |

### 3.5 `app/orchestration/`

| Path | Responsibility |
|---|---|
| `tasks/base.py` | `StudioTask`, `TaskContext`, `TaskResult` base classes |
| `tasks/<type>.py` | One module per task type (`synthesis`, `api_synthesis`, `assembly`, `segment_synthesis`, `sample_build`, `sample_test`) |
| `scheduler/orchestrator.py` | Job execution lifecycle: `submit`, `cancel`, `recover`, `dispatch` |
| `scheduler/policies.py` | Queue ordering and fairness (priority modes) |
| `scheduler/resources.py` | Resource gates (GPU, exclusive) and pause state |
| `scheduler/recovery.py` | Startup recovery: snapshot + re-submit interrupted tasks |
| `progress/service.py` | Progress math and reconciliation |
| `progress/broadcaster.py` | Progress broadcast to WebSocket |

New task types MUST go in `app/orchestration/tasks/<type>.py`, deriving from
`tasks/base.py`.

### 3.6 `app/tts_server/`

Code in this directory is loaded inside the **TTS Server subprocess**, not the
Studio main process.

| Path | Responsibility |
|---|---|
| `server.py` | FastAPI app for the TTS Server |
| `plugin_loader.py` | Discovers, loads, and registers engine plugins from `tts_engines/` (instantiation + registry surface) |
| `plugin_manifest.py` | Manifest load/validate/dependency-check/concurrency-limit surface for plugins (split out of `plugin_loader.py`) |
| `health.py` | Engine status computation for `GET /health` |
| `settings_store.py` | Per-plugin settings persistence |
| `verification.py` | Plugin contract verification helpers |

### 3.7 `app/utils/`

| Path | Responsibility |
|---|---|
| `pathing.py` | Path-safety helpers: `contained_path`, `safe_join`, `secure_join_flat`, `find_secure_file`, `safe_basename` |
| `text/` | Text processing utilities: cleaning, splitting, grouping |

New path helpers MUST go in `app/utils/pathing.py`.  Any path derived from
request data, DB values, uploads, or user-editable names MUST be treated as
untrusted and routed through a helper from this module.

### 3.8 `app/jobs/` (job-handler registry)

`app/jobs/` holds the job-handler registry (`registry.py`) and
`worker_voice.handle_voice_job`. The registry is filled only from plugin
manifests (`worker_logic`): it maps an engine id, then a job kind, to a
handler, with the `voice_task` and `standard` kind fallbacks after that. The
host registers no handlers of its own, so a task whose engine has none runs its
own `run()`. Nothing calls `handle_voice_job` since the SDK's `run_voice_job` and the
`tts_xtts` `voice_adapter` were removed (#752); it is left for a later cleanup. The v1 worker loop is gone. Studio 2.0 routes all
background work through `app/orchestration/`, which calls the registry from its
dispatch step.

New modules MUST NOT import `app/jobs/` for task dispatch.

---

## 4. Plugin Layout (`tts_engines/`)

```
tts_engines/
  tts_<id>/
    manifest.json     # engine_id, capabilities, behavior, resource needs; studio_tts_manifest version required
    interface.py      # Engine entry class (implements StudioTTSEngine ABC from app/engines/voice/base.py)
    plugin/           # Implementation code
    tests/            # Plugin-local tests; collected by pytest via pytest.ini
    fixtures/         # Optional test fixtures
```

Plugin directory names MUST match `^tts_[a-z][a-z0-9]{1,14}$`.

New TTS engines MUST be added as `tts_engines/tts_<id>/` directories.  No engine
registration is needed in core code; discovery is automatic via
`app/tts_server/plugin_loader.py`.

Shipped plugins: `tts_xtts`, `tts_mixed`. Engines installed from the Engines page (Voxtral, ElevenLabs, community repos) also land in `tts_engines/tts_<id>/`; `.gitignore` ignores everything there except the bundled engines.

---

## 5. Frontend Layout (`frontend/`)

```
frontend/
  src/
    app/              # App shell, routing, global layout
    pages/            # Route screens
      <Page>/
        <Page>Route.tsx   # Route/entry component (always present)
        <Page>Page.tsx    # Inner page component (present when logic is split from routing)
        components/       # Page-owned subcomponents (not shared outside this page)
    components/       # Cross-page shared UI components
    hooks/            # Custom React hooks
    api/
      index.ts        # Consolidated fetch functions for all domains
      types.ts        # Shared API TypeScript types
      contracts/      # TypeScript types for API payloads and live-event frames
      hydration/      # Response hydration utilities
    store/            # Global stores (socket bus, live jobs, audit)
    theme/            # CSS variables, design tokens, base styles
      tokens.css      # Token source of truth (hex/rgb values live here only)
      index.css       # @import entry point; wires components/ in cascade order
      components/     # Domain-scoped component CSS (core, nav, book, book-tabs, cast-inspector, inset, workspace,
                       #   publish, activity, shared, player, voice-lab,
                       #   review-tools, misc) — split from the former
                       #   components.css monolith; import order is load-bearing
    config/           # App-level configuration constants
    constants/        # Shared constant values
    demo/             # Demo-mode build (separate Vite config; public build is the real app on sample data, see 5.1)
    help/             # Help pages (Markdown), their order and the one reader, see 5.1
    types/            # TypeScript domain types
    utils/            # Pure helpers (jobEventAdapters, jobSelection, etc.)
  tests/
    unit/             # Vitest unit tests; mirrors src/ layout
    e2e/              # Playwright end-to-end tests
    helpers/          # Test utilities and shared fixtures
    setup/            # Vitest/Playwright setup files
```

Placement rules:

| What | Where |
|---|---|
| New route screen | `frontend/src/pages/<Page>/<Page>Route.tsx` (add `<Page>Page.tsx` when routing and page logic are split) |
| Subcomponent used only by one page | `frontend/src/pages/<Page>/components/` |
| Component used by two or more pages | `frontend/src/components/` |
| New custom hook | `frontend/src/hooks/` |
| New fetch function | `frontend/src/api/index.ts` (consolidated; not per-domain files) |
| New TypeScript payload type | `frontend/src/api/contracts/` or `frontend/src/types/` |
| New global store | `frontend/src/store/` |
| New pure utility | `frontend/src/utils/` |

Tests MUST mirror the source layout.  A test for
`frontend/src/hooks/useJobs.ts` lives at
`frontend/tests/unit/hooks/useJobs.test.ts`.

Live-event test frames MUST use types from
`frontend/src/api/contracts/liveEvents.ts` and be published via
`publishStudioSocketMessage`.  Untyped hand-rolled frame literals are forbidden
(see [testing-standards.md](testing-standards.md)).

---

### 5.1 Public demo build

- `frontend/vite.demo.config.ts` builds `frontend/src/demo/` into `docs/demo/` for GitHub Pages. The public build is the real `App` with no server: `#/` is the app, `#/scene/<id>` is one self-playing scene. `--mode full` (`npm run build:demo:full`, also `dev:demo`) adds the internal stages, the stage index (`#/stages`) and the styleguide.
- Internal pages sit behind the `@/demo/demoExtras` seam, aliased to `demoExtras.tour.ts` in the public build, as are `@/app/runtimeDebug` (dev routes) and `@/utils/devMode` (always off). New code that needs them MUST go through the seam, never a direct static import from `DemoApp.tsx`.
- `demo/sampleServer/audio/` holds the demo's sound: every sample line in each of its three voices, as small MP3s, listed in `clips.json` (`version` 1). `scripts/record_demo_audio.py` makes them from the bundled demo voices; run it when a sample line changes. A chapter's sound is its lines' clips joined. A changed line or an added voice has no clip, and Play says so.
- `demo/sampleServer/` answers every request the app makes, from recorded answers in `data/*.json` over one in-memory store, and drives renders through a fake socket. A chapter text save (`chapterText.ts`) sets the text and cuts its lines again: a line whose words are unchanged keeps its id, voice and clip, new words become new unrendered lines, and a save from an older revision gets the real 409. An unknown write is refused with the demo toast; an unknown read is listed on `window.__demoMisses`.
- `data/*.json` is written only by `frontend/tests/e2e/seeded/record_demo_data.py` (a real app on throwaway data). `tests/test_demo_sample_data.py` fails when a recorded route or field is gone.
- The demo MUST work from any folder: the app runs in a `MemoryRouter` and server paths are rewritten before they reach the DOM. It MUST NOT request anything but its own files.
- Scenes live in `demo/scenes/` and are played by `demo/scenePlayer/`. A step targets a control by CSS selector (optionally `:text("Label")`), never by coordinates. A control that is missing, off the stage, covered or invisible ends the scene in `error`, naming scene, step and selector. At every width a scene page is two parts: a same-origin stage frame (1100 by 700, inert and `aria-hidden`) that runs the steps and draws the pointer, and a caption bar with Pause in the outer page. The stage is scaled to fit, never below 0.8, and pans to keep the control in use in sight; the two talk by `postMessage`. An embedding page sets the first theme with `theme=light|dark` in the scene's address and later changes with a `studio-scene` message.
- The public build copies only the files listed in `frontend/demo-public-allowlist.json`.
- Help lives in `frontend/src/help/`: one Markdown file per page under `pages/`, their order in `toc.ts`, a small parser that refuses anything outside its subset (`parseMarkdown.ts`), and `HelpReader`, which has no router. The app shows it at `/help/*` (`pages/Help/`, its own chunk); the public build shows it alone at `#/handbook/<section>/<page>`, with no "Open this screen". `docs/handbook/index.html` forwards old `#section/page` addresses there. How to add a page: `frontend/src/help/README.md`.
- A Help topic link inside Studio carries the topic's own address for a new tab or a copied link: `@/help/topicHref` gives `/help/<topic>` in the app and, in the public build (`topicHref.demo.ts`, aliased in `vite.demo.config.ts`), `#/handbook/<topic>`, the demo page's own handbook.
- A Help page shows a scene as a lazy frame at `<sceneBase>#/scene/<id>?embed=1&theme=light|dark`. `@/help/sceneBase` is `/demo/` in the app (served by `app/api/web.py`; the Vite dev server proxies it) and, in the public build, `./?scene-figure`: a browser refuses a frame whose address matches two of the pages around it, so the figure's address has to differ from the page's. A stage never touches the page that shows it (`scenePlayer/keepToStage.ts`): `scrollIntoView` moves only the stage's own scrollers, `focus()` and `select()` do nothing, and media plays muted. An embedded scene's caption is not announced, because it loops. `/demo/` answers 404 when the folder is missing, and its page is never cached. `tests/test_help_scenes_in_demo_build.py` fails when the committed build lacks a scene a page names, or the current text of any page.
- Checks: `python scripts/check_demo_build.py`, `node scripts/demo_subpath_crawl.mjs <dist>`, and `DEMO_DIST=<dist> npx playwright test -c playwright.scenes.config.ts`; for Help, after `npm run build` and `npm run build:demo`, `npx playwright test -c playwright.help.config.ts`.

## 6. Test Layout (`tests/`)

```
tests/
  api/                  # Route and endpoint tests
  db/                   # State, queue, and DB layer tests
  orchestration/        # Scheduler, task, recovery tests
  engines/              # Bridge and watchdog tests
```

`conftest.py` at the repo root redirects storage paths to a session temp dir,
points `PLUGINS_DIR` at the real `tts_engines/` directory, and sets
`APP_TEST_MODE=1`. `StorageManager.is_safe()` no longer exempts the system
temp directory in test mode; tests use explicit fixture roots.

Plugin-local tests live at `tts_engines/<id>/tests/` and are collected by pytest
via `pytest.ini`.

Default per-test timeout: 15 seconds.  Override with
`@pytest.mark.timeout(N)` or `PYTEST_TEST_TIMEOUT_SECONDS`.

---

## 7. File Size Norms

- Files over **500 lines** are candidates for splitting.
- Files over **600 lines** SHOULD be refactored when touched for meaningful
  changes, along existing domain boundaries (not mechanically by line count).
- Splitting MUST follow existing semantic boundaries (e.g. separate the
  scheduler's policies from its orchestrator, not split `orchestrator.py` in
  half arbitrarily).

---

## 8. Module Boundary Rules

### 8.1 Import prohibitions

New Studio 2.0 modules MUST NOT import:

- `app.api.web` directly (except from `run.py` and test monkeypatching).
- `app.jobs` modules other than `registry` for task dispatch.

**Carve-out:** `app.jobs.registry` (the handler registry) MAY be imported
for re-export as patch targets (as in `app/orchestration/scheduler/orchestrator_helpers.py`).
The other `app.jobs` modules (`worker_voice`, `worker_helpers`) remain banned.

### 8.2 Engine-ID branching prohibition

Core code (routes, orchestrator, queue, VoiceBridge) MUST NOT branch on engine
IDs for core behavior.  Engine-specific behavior belongs in the plugin manifest
(`behavior` fields) and the `StudioTTSEngine` interface.

### 8.3 Side-effect prohibition on import

See [system-architecture.md §10](system-architecture.md).  Importing any module
MUST NOT start threads, register listeners, mutate global settings, or
reconcile state.

### 8.4 Path safety

Any path derived from request data, DB values, file uploads, or user-editable
names MUST be validated with helpers from `app/utils/pathing.py`.  Traversal
attempts MUST be rejected, not silently corrected.

---

## 9. Canonical Extension Points

| Adding... | Where it goes | Notes |
|---|---|---|
| New TTS engine | `tts_engines/tts_<id>/` | Manifest + interface; no core changes needed |
| New API endpoint | `app/api/routers/<domain>.py` | Register router in `web.py` |
| New task type | `app/orchestration/tasks/<type>.py` | Derive from `tasks/base.py` |
| New path helper | `app/utils/pathing.py` | Must pass containment check |
| New DB operation | `app/db/<domain>.py` | Match existing facade pattern |
| New frontend page | `frontend/src/pages/<Page>/<Page>Route.tsx` | Add route in `app/` shell; split `<Page>Page.tsx` if routing and logic are large |
| New shared component | `frontend/src/components/` | Only if used by 2+ pages |
| New hook | `frontend/src/hooks/` | Mirror test in `tests/unit/hooks/` |
| New API contract type | `frontend/src/api/contracts/` | Required for live-event test frames |

---

## 10. Documentation Conventions

- `design-docs/specs/` — machine-readable canonical specs (this directory); follow the
  spec format in this file.
- `design-docs/decisions/` — Architecture Decision Records (ADRs); one file per
  decision with date and status.
- `wiki/` — end-user documentation.  `wiki/Changelog.md` MUST receive a dated
  entry for every shipped behavior change.
- Plans and open work live on the GitHub project board and in issues, not in the repository.

---

## 11. Invariants

**MUST:**

- I1. New TTS engines MUST be placed in `tts_engines/tts_<id>/` with a `manifest.json` declaring `studio_tts_manifest` (currently `"1.0"`).
- I2. New API endpoints MUST live in `app/api/routers/<domain>.py` and be registered in `app/api/web.py`.
- I3. New task types MUST live in `app/orchestration/tasks/<type>.py` and derive from `tasks/base.py`.
- I4. Path helpers MUST be added to `app/utils/pathing.py`; all untrusted paths MUST pass through a helper from this module.
- I5. Frontend tests MUST mirror the `src/` layout under `frontend/tests/unit/`.
- I6. Live-event test frames MUST use types from `frontend/src/api/contracts/liveEvents.ts`.
- I7. `wiki/Changelog.md` MUST receive a dated entry for every shipped behavior change.
- I8. Plugin directory names MUST match `^tts_[a-z][a-z0-9]{1,14}$`.

**MUST NOT:**

- I9. New Studio 2.0 modules MUST NOT import `app.api.web` or `app.jobs` modules other than `registry` for task dispatch. `app.jobs.registry` (handler registry) is permitted for re-export as patch targets.
- I10. Core code MUST NOT branch on engine IDs for core behavior.
- I11. Page-owned subcomponents MUST NOT be imported by other pages; use `components/` for shared UI.
- I12. `app/db/__init__.py` MUST NOT auto-migrate on import.
- I13. Files over 600 lines MUST NOT grow further when touched for meaningful changes without a refactor along existing boundaries.
