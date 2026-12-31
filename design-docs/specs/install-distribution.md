# Install & Distribution

```
spec_version: 1.10.0
status: active
updated: 2026-12-30
sources:
  - run.sh
  - run.ps1
  - requirements.txt
  - requirements-dev.txt
  - requirements.lock
  - tts_engines/tts_xtts/requirements.txt
  - tts_engines/tts_xtts/requirements.lock
  - scripts/lock_requirements.sh
  - .github/workflows/ci.yml
  - app/core/config.py
  - app/domain/demo_bundle.py
  - demo/demo.zip
  - app/db/core.py
  - app/db/state_helpers.py
  - app/tts_server/server.py
  - app/engines/official_registry.py
  - frontend/vite.config.ts
```

> **TL;DR:** `./run.sh` provisions both Python envs, builds the frontend, and launches uvicorn on port 8123; the Pinokio wrapper handles end-user distribution and optional demo restore.

## Changelog

| Version | Date       | Change                 |
|---------|------------|------------------------|
| 1.10.0 | 2026-12-30 | The open Pinokio blockers (PK3, PK4, PK8, #323) are listed here. |
| 1.9.2 | 2026-12-27 | The public web demo is now the real app on sample data with self-playing scenes (code-organization.md §5.1). No change to install or distribution behavior |
| 1.9.1 | 2026-12-27 | Correction: GitHub preview returns `official`. |
| 1.9.0   | 2026-12-25 | Install path (#637, #638, #639): with no system Python 3.11 the launchers try `uv python install 3.11` before conda, and retry a failed `conda create` once with `--solver classic` (not for mamba). The demo restore (`demo_restore_needed`) now needs a true first run: empty `projects/` and `voices/` AND a database that is missing, empty, or has no applied row in `schema_migrations`; a database with settings is never replaced, and a file SQLite cannot read is left alone. Launchers use `npm ci` when `frontend/package-lock.json` exists (`npm install` only without one). A failed XTTS environment install is a warning in every mode, `--setup-only` included: setup finishes and XTTS reports as unavailable. Dev tools (pytest, pytest-cov, ruff) moved from `requirements.txt` to `requirements-dev.txt` (which includes `requirements.txt`); `requirements.lock` is regenerated without them; CI installs the dev file. XTTS supported platforms declared (README, wiki). |
| 1.8.0   | 2026-12-25 | Pinned installs (#323 PK9): `requirements.lock` (app venv) and `tts_engines/tts_xtts/requirements.lock` (XTTS env) pin every package from one universal resolve for Python 3.11; `run.sh`/`run.ps1` install each `requirements.txt` with `-c` and the lock beside it, and the env stamp holds the requirements file plus its lock, so a lock change alone reinstalls. The XTTS lock leaves the CUDA runtime wheels (`nvidia-*`, `cuda-*`, `triton`) to the PyTorch index. `scripts/lock_requirements.sh` refreshes both. CI's XTTS resolve uses the XTTS lock. Tests: `tests/core/test_requirements_lock.py` (R1 revert-checked) |
| 1.7.0   | 2026-12-25 | Studio 2.0 demo bundle (#343, #323 PK7): `demo/demo.zip` is now native 2.0 (all schema migrations recorded, `project.json` v2, `voices/<voice>/voice.json` v2 plus `<variant>/profile.json` with `engine: xtts`), XTTS only, produced by upgrading the v1 demo with the 2.0 migration, so restoring it runs no migration. Restore checks every entry before writing and removes a stale `audiobook_studio.db-wal`/`-shm`/`-journal` before writing the database. The `status` check's output is discarded by `run.sh`/`run.ps1` (exit code only) |
| 1.6.0   | 2026-12-25 | `AUDIOBOOK_STUDIO_DATA_DIR` (#323): one variable moves the whole library (every user-data folder, `state.json`, both databases) out of the checkout, so the Pinokio launcher's Reset cannot delete it; each folder's own variable still wins; unset keeps the old layout exactly. `run.sh`/`run.ps1` restore the demo into it. Env table now lists `DB_PATH`, `STUDIO_DB_PATH`, `STATE_FILE`, `LOG_DIR`, `TRASH_DIR`, `REPORT_DIR` |
| 1.5.0   | 2026-12-21 | Retire the `uploads/` folder (#444): `UPLOAD_DIR` and `COVER_DIR` are gone; the v1 cover migration reads an explicit `LEGACY_COVER_DIR` |
| 1.4.0   | 2026-12-09 | Launcher fixes: the PyTorch index is added with `--extra-index-url` beside PyPI (cpu and cuda) instead of replacing it; a failed XTTS env step warns and Studio still starts (`--setup-only` still fails); uvicorn reload is off by default (`--reload` / `AUDIOBOOK_STUDIO_RELOAD=1` / `-Reload` turn it on); torch family and transformers have upper bounds; the XTTS plugin falls back to `TTS_ENV_DIR` like the launchers |
| 1.3.0   | 2026-07-16 | Document the GitHub install/trust flow contract: URL validation rule, two-phase preview/confirm staging, symlink rejection, and the registry-membership trust model (pinned by `tests/tts_server/test_install_flow_e2e.py`) |
| 1.2.0   | 2026-06-16 | Fix XTTS requirements path to `tts_engines/tts_xtts/requirements.txt`; note `XTTS_ENV_DIR`/`TTS_ENV_DIR` override; correct demo restore default (`ask`) and mechanism; add `AUDIOBOOK_STUDIO_PORT` and `AUDIOBOOK_STUDIO_DEMO_ZIP` env vars |
| 1.1.0   | 2026-06-15 | Clarified v2 plugin distribution paths and post-v2 GitHub search/update scope |
| 1.0.0   | 2026-06-10 | Initial canonical spec |

---

## Quick Start

```bash
./run.sh               # macOS / Linux — provision + launch
.\run.ps1              # Windows
./run.sh --setup-only  # provision without launching
```

The app is available at `http://127.0.0.1:8123` after launch.

---

## run.sh / run.ps1

### What it does

| Step | Detail |
|------|--------|
| 0. Find Python | System `python3.11`/`python3`/`python` at 3.11+, else `uv python install 3.11`, else `conda create` (retried once with `--solver classic`) |
| 1. Provision `./venv` | Python 3.11; installs `requirements.txt` with `-c requirements.lock` |
| 2. Provision XTTS env | Python 3.11; installs `tts_engines/tts_xtts/requirements.txt` with `-c tts_engines/tts_xtts/requirements.lock` (cpu and cuda add the PyTorch index with `--extra-index-url`; PyPI stays the main index); a failure (an unsupported platform or Python, say) warns and the launch continues, `--setup-only` included, with XTTS reported as unavailable; defaults to `~/xtts-env` (overridable via `XTTS_ENV_DIR`/`TTS_ENV_DIR`) |
| 3. Build frontend | `npm ci` (`npm install` only when there is no `package-lock.json`), then `npm -C frontend run build` → `frontend/dist` |
| 4. Launch uvicorn | `uvicorn run:app --port 8123` (default) |

### Flags

| Flag | Behavior |
|------|----------|
| `--setup-only` | Run steps 1–3 only; do not launch uvicorn |
| `--reload` | Enable uvicorn auto-reload (also `AUDIOBOOK_STUDIO_RELOAD=1`; PowerShell `-Reload`). Off by default |
| `--no-reload` | Accepted; auto-reload is already off by default |
| `--port <n>` | Override the default port (8123) |

### Invariants

- MUST provision both `./venv` and `~/xtts-env`; skipping either leaves the XTTS engine non-functional.
- Frontend MUST be built before launch; the SPA catch-all in `app/api/web.py` serves from `frontend/dist` and will 404 on missing assets.
- The demo library installs only on a true first run (no applied migrations in `audiobook_studio.db`, empty `projects/` and `voices/`); it MUST NOT replace a database that holds settings.
- A launcher run MUST NOT fail only because XTTS cannot be installed.
- MUST NOT require the user to run any manual steps beyond `./run.sh` for a functional first install.

### Pinned versions (`requirements.lock`)

Each `requirements.txt` stays the loose, hand-edited list. The `requirements.lock` beside it pins every package (direct and transitive) to the version one known-good resolve picked, and the launchers pass it to pip as constraints (`-c`), so every install of a commit gets the same versions.

| Lock | Pins | Installed with |
|------|------|----------------|
| `requirements.lock` | the app venv (`requirements.txt`) | `run.sh` / `run.ps1` step 1 |
| `tts_engines/tts_xtts/requirements.lock` | the XTTS env (`tts_engines/tts_xtts/requirements.txt`) | `run.sh` / `run.ps1` step 2, and CI's XTTS resolve job |

- Each lock is a universal resolve for Python 3.11 and up (every OS in one file, environment markers where a pin differs).
- The XTTS lock does not pin the CUDA runtime wheels (`nvidia-*`, `cuda-*`, `triton`): which ones torch needs depends on the PyTorch index the launcher adds (cpu, cu128 or PyPI). `torch==2.11.0` matches the index's local build (`2.11.0+cpu`, `2.11.0+cu128`).
- The env stamp (`<env>/.requirements.stamp`) holds the requirements file followed by its lock; a change to either one reinstalls on the next launch.
- A missing lock is logged and the install runs unpinned.
- `requirements-dev.txt` (`-r requirements.txt` plus pytest, pytest-cov, ruff) is for contributors and CI; the launchers never install it, and the lock does not pin it.
- Refresh: edit `requirements.txt`, run `scripts/lock_requirements.sh` (needs `uv`, a maintainer tool), commit both. The script resolves from scratch (`--upgrade`), so nothing carries over from the old lock. `tests/core/test_requirements_lock.py` fails when a lock no longer pins every requirement at an allowed version.

---

## Python / Node Requirements

| Runtime | Required version |
|---------|-----------------|
| Python  | 3.11 (CI-tested) |
| Node    | 20 (CI-tested)   |
| Backend invocation | `./venv/bin/python` |

---

## XTTS Separate Environment

XTTS has dependency conflicts with the core Studio requirements. It lives in a dedicated virtualenv.

| Attribute | Value |
|-----------|-------|
| Location | `~/xtts-env` (`$HOME/xtts-env`) by default; overridable via `XTTS_ENV_DIR` (preferred) or legacy `TTS_ENV_DIR` (`run.sh:6`) |
| Requirements file | `tts_engines/tts_xtts/requirements.txt` |
| Lock file | `tts_engines/tts_xtts/requirements.lock` (see Pinned versions) |
| Core requirements file | `requirements.txt` (deliberately excludes XTTS deps and dev tools) |
| Supported platforms | Apple Silicon Mac, 64-bit Windows and Linux, Python 3.11; elsewhere (an Intel Mac) Studio installs and starts with XTTS unavailable |
| Provisioned by | `./run.sh` (both envs in one command) |

### Invariants

- MUST NOT add XTTS deps to `requirements.txt`; they conflict with Studio's core deps.
- The XTTS plugin MUST detect and use `~/xtts-env` at runtime, not `./venv`.
- Removing `~/xtts-env` must not break Studio startup — the XTTS engine will be unavailable but Studio MUST still boot.

---

## Environment Variables

All storage roots are resolved in `app/core/config.py` (databases in `app/db/core.py`, `state.json` in `app/db/state_helpers.py`). Code lives under `AUDIOBOOK_BASE_DIR`; the user's library lives under `DATA` below, which is `AUDIOBOOK_STUDIO_DATA_DIR` when set and `BASE_DIR` when not. A folder's own variable always wins over both.

| Variable | Default | Purpose |
|----------|---------|---------|
| `AUDIOBOOK_BASE_DIR` | Parent of `app/` | Root of the code (`tts_engines/`, `frontend/dist`) |
| `AUDIOBOOK_STUDIO_DATA_DIR` | unset (`DATA` = `BASE_DIR`) | Parent of the whole library: every row marked `DATA/...` and both databases. A relative value is made absolute against the working directory at load; an empty value counts as unset. The Pinokio launcher sets it to a folder beside the checkout |
| `LEGACY_COVER_DIR` | `DATA/uploads/covers` | v1 shared covers; read only by the v1 to v2 cover migration (`migrate_legacy_project_covers`). Project covers live in each project folder under `cover/` |
| `VOICES_DIR` | `DATA/voices` | Voice profiles and samples |
| `PROJECTS_DIR` | `DATA/projects` | User projects |
| `TRANSIENT_DIR` | `DATA/transient` | Temporary working files |
| `TRASH_DIR` | `DATA/trash` | Deleted items kept for undo |
| `REPORT_DIR` | `DATA/reports` | Analysis reports |
| `LOG_DIR` | `DATA/logs` | `studio.log` and its rotations |
| `PLUGINS_DIR` | `BASE_DIR/tts_engines` | TTS plugin bundles (code, not library) |
| `PLUGIN_DATA_DIR` | `DATA/plugin_data` | Plugin persistent data (engine settings, test results) |
| `STATE_FILE` | `DATA/state.json` | App settings and live job state |
| `DB_PATH` | `audiobook_studio.db` in the working directory; `AUDIOBOOK_STUDIO_DATA_DIR/audiobook_studio.db` when that is set | Main database |
| `STUDIO_DB_PATH` | `studio.db` in the working directory; `AUDIOBOOK_STUDIO_DATA_DIR/studio.db` when that is set | Settings and performance database |
| `STUDIO_RECOVER_ON_STARTUP` | `"1"` | Re-submit interrupted tasks on restart; set `"0"` to disable |
| `APP_TEST_MODE` | unset | Set to `"1"` in tests; redirects all storage to a session temp dir |
| `AUDIOBOOK_STUDIO_PORT` | `8123` | Override the uvicorn listen port (`run.sh:8`) |
| `AUDIOBOOK_STUDIO_DEMO_ZIP` | `<repo>/demo/demo.zip` | Override the demo bundle path (`run.sh:9`) |
| `VITE_BACKEND_URL` | `http://127.0.0.1:8123` | Vite dev server proxy target |
| `VITE_FRONTEND_PORT` | `5173` | Vite dev server port |

### Invariants

- MUST NOT assume any storage path is absolute at config load time: code roots derive from `AUDIOBOOK_BASE_DIR`, library roots from `AUDIOBOOK_STUDIO_DATA_DIR` when set, else `AUDIOBOOK_BASE_DIR`.
- With `AUDIOBOOK_STUDIO_DATA_DIR` unset, every path MUST equal the pre-1.6.0 layout (pinned by `tests/core/test_data_dir.py`).
- Nothing the app writes for the user (projects, voices, settings, databases, logs, trash, reports, plugin data) may be placed under `BASE_DIR` when `AUDIOBOOK_STUDIO_DATA_DIR` is set. The one exception is engines installed from the Engines page: they are code and land in `PLUGINS_DIR` (`BASE_DIR/tts_engines`), so deleting the checkout removes them and they are installed again with **Get**; their settings in `PLUGIN_DATA_DIR` are kept.
- The Pinokio launcher detects that the app reads `AUDIOBOOK_STUDIO_DATA_DIR` by finding that name in `app/core/config.py` (pinned by `tests/core/test_data_dir.py`).
- Tests MUST set `APP_TEST_MODE=1` (handled by `conftest.py`); production MUST leave it unset.
- `STUDIO_RECOVER_ON_STARTUP` defaults to `"1"`; disabling it is a deployment override, not a code change.

---

## First-Run Defaults (Owner Directives)

These are binding defaults that MUST ship with every release.

| Item | Value | Notes |
|------|-------|-------|
| Default engine | XTTS | Ships installed via `~/xtts-env` |
| Default voice | "Studio Voice" | Owner's personal voice; ships free with the install |
| Demo project | `demo/demo.zip` | REQUIRED; ships with Pinokio install when `AUDIOBOOK_STUDIO_INSTALL_DEMO=1` |

### Invariants

- MUST NOT remove or rename `demo/demo.zip`.
- `demo/demo.zip` is in native Studio 2.0 format: restoring it MUST run no schema, voice or project migration. Its top-level entries are exactly `audiobook_studio.db`, `projects/` and `voices/` (`ALLOWED_TOP_LEVEL`); the database records every migration in the registry; each project has a version 2 `project.json`; each voice is `voices/<voice>/voice.json` (version 2) with `<variant>/profile.json` (`engine: xtts`, `variant_name`), `sample.mp3` and `latent.pth`. Only XTTS voices ship in it. The book has a default voice, every voice name it references is one the voice list shows, and the rendered chapter ships with its line audio. Pinned by `tests/domain/test_demo_bundle.py::test_shipped_demo_bundle_is_native_2_0_and_xtts_only`.
- Demo restore validates every archive entry before writing any file, and removes `audiobook_studio.db-wal`, `-shm` and `-journal` beside the database before writing it, so SQLite never replays an earlier database's journal into the restored one.
- The "Studio Voice" voice bundle MUST be present in `VOICES_DIR` after a default install without any user action.

---

## Pinokio Distribution

Pinokio is the primary end-user distribution channel for Studio. The wrapper lives at `~/pinokio/api/audiobook-studio.pinokio.git/`.

### Goals

- Minimize visible terminal windows during install and launch.
- Work on macOS, Windows, and Linux without manual env setup.
- Support one-click demo restore.

### Demo restore trigger

Demo restore runs in `run.sh` during provisioning (not at first boot inside the app). The
`AUDIOBOOK_STUDIO_INSTALL_DEMO` variable controls the behavior:

| Variable value | Effect |
|----------------|--------|
| `1` / `true` / `yes` | Demo bundle is restored unconditionally |
| `0` / `false` / `no` | Skipped without prompting |
| Unset (default `ask`) | In an interactive shell: user is prompted (default Y); in a non-interactive shell: installs automatically |

The `status` check (`python -m app.domain.demo_bundle status`) answers with its exit code (0 = restore needed); the launchers discard its printed word so it does not appear in the install log.

### Library location

The launcher sets `AUDIOBOOK_STUDIO_DATA_DIR` to a `data/` folder beside the `app/` checkout, so its Reset (which deletes `app/`) keeps the library. Before the app starts, the launcher moves an existing library out of `app/` into `data/` once, by rename only, never overwriting and undoing every move on failure. `run.sh`/`run.ps1` check for and restore the demo library in `AUDIOBOOK_STUDIO_DATA_DIR` when it is set.

### Post-v1 blockers

Open blockers, tracked in #323. None is required for the v2.0.0 release, but all MUST be resolved before Pinokio is the primary download link:

- **PK3:** publish the wrapper as its own public repository, without the cloned `app/` or `env/` folders (the owner approves the name and contents first). A fresh Pinokio install from that URL completes with no manual steps.
- **PK4:** the published wrapper contains no absolute machine paths, and the hardcoded paths in Pinokio's root `condarc` are confirmed to be generated by Pinokio.
- **PK8:** first-run smoke test on macOS and Windows: default engine XTTS, default voice Studio Voice, and the demo restore honors `AUDIOBOOK_STUDIO_INSTALL_DEMO`.

### Invariants

- MUST NOT delete `demo/demo.zip` from the repo.
- The Pinokio wrapper MUST invoke `./run.sh` (or `.\run.ps1`) rather than reimplementing provisioning logic.
- `AUDIOBOOK_STUDIO_INSTALL_DEMO` controls demo restore; setting it to `0`/`false`/`no` is the only reliable way to suppress it non-interactively. No hardcoded hostname or platform checks are permitted.

---

## Plugin Distribution

Studio 2.0 supports three plugin acquisition paths:

| Mechanism | Status |
|-----------|--------|
| Official owner-controlled registry | v2.0 release scope |
| Paste-a-GitHub-repo-URL install | v2.0 release scope |
| Upload plugin `.zip` | v2.0 release scope |
| Manual drop into `PLUGINS_DIR` | Supported |
| Broad GitHub topic search/browse | Post-v2 |
| Rich installed-plugin update/pull UX | Post-v2 |

### Invariants

- MUST NOT block the v2.0.0 release on broad GitHub topic search/browse.
- Registry and pasted-URL installs MUST use the same staging, manifest validation, and trust
  confirmation model as plugin ZIP import.
- Manual plugin installation (drop a plugin directory into `PLUGINS_DIR`) MUST work without any UI changes.

### GitHub install/trust flow (contract)

The paste-a-GitHub-URL install path (`POST /api/engines/preview_github` → TTS Server
`app/tts_server/plugin_staging.py`) behaves as follows. This contract is pinned by
`tests/tts_server/test_install_flow_e2e.py` (local git fixtures, no network).

1. **URL validation** — only `https://github.com/<owner>/<repo>[.git]` is accepted
   (`_normalize_github_repo_url`). `file://`, `http://`, non-github hosts, embedded
   credentials, query strings, fragments, SSH forms, and bare paths are rejected with 400.
   This is a security property and MUST NOT be weakened.
2. **Two-phase staging** — the repo is shallow-cloned (`--depth 1`) into
   `PLUGINS_DIR/.preview_<token>` (`_clone_and_stage`, the post-validation body of
   `preview_github_repo`). The preview response returns manifest metadata
   (`engine_id`, `display_name`, `version`, parsed `requirements`) plus an opaque
   32-hex `staging_token`. **No plugin code is loaded at preview time.** Only
   `POST /plugins/confirm/{token}` moves the staged dir to `tts_<engine_id>/` and
   triggers a plugin reload; `DELETE /plugins/staging/{token}` discards it. Orphaned
   `.preview_*` dirs are swept at server startup.
3. **Validation before staging completes** — the cloned repo must contain a
   `manifest.json` passing `_validate_manifest`, and MUST NOT contain symlinks
   (rejected 400, staging dir removed).
4. **Trust model** — official trust is registry membership: entries in
   `app/engines/official_registry.py` carry `trust_level: "official"` and their
   `repo_url` matches the in-tree manifest `distribution.git_url`. A URL with no
   registry entry is community-trust; the UI renders the Community badge and the
   consent dialog (`PluginTrustModal`) before confirm. `POST /api/engines/preview_github`
   also returns `official`, true only when the TTS Server reports it staged the commit
   the registry pins.

---

## CI Environment

| Check | Command |
|-------|---------|
| Backend lint | `ruff check .` |
| Backend tests | `./venv/bin/python -m pytest -q` |
| Frontend lint | `npm -C frontend run lint` |
| Frontend tests | `npm -C frontend run test -- --run` |
| Frontend build | `npm -C frontend run build` |
| Security scan | CodeQL (`codeql.yml`) |

CI uses Python 3.11 and Node 20. All checks MUST pass before merging to `main`.

---

## Manual Launch (Advanced)

After provisioning with `./run.sh --setup-only` and building the frontend, uvicorn can be started directly:

```bash
source ./venv/bin/activate
uvicorn run:app --port 8123
```

`run.py` exports `app` via `from app.api.web import app`. The `run:app` import target MUST remain stable — Pinokio and deployment scripts depend on it.
