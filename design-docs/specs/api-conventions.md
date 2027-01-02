# API Conventions

```
spec_version: 1.10.0
status: active
updated: 2027-01-01
sources:
  - app/api/web.py
  - app/api/tts_api.py
  - app/api/ws.py
  - app/core/security.py
  - app/utils/pathing.py
  - app/api/routers/
  - frontend/src/api/index.ts
```

> **TL;DR:** All Studio endpoints live under `/api`, follow a consistent JSON contract with typed error shapes, and treat every path derived from user input as untrusted.

## Changelog

| Version | Date       | Change             |
|---------|------------|--------------------|
| 1.10.0 | 2027-01-01 | **Recent outside requests (#743).** Every request to `/api/v1/tts`, refused ones included, is noted in memory; `GET /api/settings/tts-api/requests` lists the last 50. See External TTS API Endpoints, Recent requests. |
| 1.9.1 | 2027-01-01 | **Failed lines count only spoken lines (#802).** `failed_segments_count` on a chapter and `failed_lines` in `needs_attention` leave out a failed line that is now a stage direction; a chapter whose only failure was such a line is not listed. |
| 1.9.0 | 2026-12-29 | **`GET /api/projects` adds `needs_attention`** to each project: `[{chapter_id, title, failed_lines, total_lines, failed_at}]`. Generation routes answer 503 while engines are still starting. |
| 1.8.0 | 2026-12-27 | **`POST /api/projects/{id}/assemble` takes `allow_stale_ids` (#575).** See §2. |
| 1.7.1 | 2026-12-27 | Corrections: `artifact.mp3`, path helper behavior, `jobs_snapshot` wire shape, source references. |
| 1.7.0   | 2026-12-23 | **Every chapter text save carries its base revision (#360 P2-12).** `PUT /api/chapters/{id}` with `text_content` and no (or an empty) `base_revision` is refused with `428 {status: "error", message}` and nothing written; a title or voice save needs none. Reverses the 1.5.0 "no `base_revision` keeps the old unconditional write": what is new is that the Cast editor was found saving text with no base (and re-sending unchanged text on every rename), so "the editor never sends one" could not be left to convention. Restore writes through the db layer and is unaffected. The Cast editor now sends the revision its draft was edited from, sends text only when it changed, and on a 409 keeps the draft, shows "This chapter changed somewhere else" with Load server copy, and pauses its text saves until the server copy has loaded; Save and prev/next refused for that reason shows the same toast again. |
| 1.6.1   | 2026-12-23 | **Client reading of the envelope (#325).** Every success-path JSON read in `frontend/src/api/index.ts` goes through `parseApiResponse` (the two cap saves included, after their own refusal handling); only the 409 revision-conflict branches read their body directly, to keep the revision fields. A body that is not JSON (a proxy or crash page) no longer surfaces the JSON parser's message: a non-2xx rejects with `Request failed` and the HTTP status, a 2xx rejects with `Unexpected response from the server`. |
| 1.6.0   | 2026-12-23 | **Manuscript import types (#503).** `POST /api/projects/{id}/chapters` with a `file` reads `.docx`, `.txt` and `.md` (text-processing.md Stage 0) and answers `400 {status: "error", message}` with nothing stored for any other type or an unreadable file (it used to decode every upload as UTF-8 text). New `POST /api/chapters/import-preview` (multipart `file`) reads the file the same way and returns `{status: "ok", word_count}`; it stores nothing and refuses the same files with the same 400. The Add chapters sheet uses it for `.docx` and `.md` rows. |
| 1.5.0   | 2026-12-22 | **Chapter text saves carry a base revision (#468).** Chapter payloads (`GET /api/chapters/{id}` and the `PUT` response) carry `text_revision`, the first 16 hex characters of the SHA-256 of the LF-normalized `text_content`. `PUT /api/chapters/{id}` accepts an optional `base_revision` form field; with a `text_content` write, the stored text's revision is compared inside the same `_db_lock` hold as the write, and a mismatch returns `409 {status: "conflict", message, current_revision}` with nothing written. The `PUT` response's `text_revision` is the revision of the text that save wrote (computed inside the lock), even if a later writer's text is already visible in the returned `text_content`, so the editor's next save is refused rather than based on text it never saw. No `base_revision` keeps the old unconditional write (restore, scripts); the editor never sends a text save without one. |
| 1.4.0   | 2026-12-21 | **External API switch (#270):** no open mode (enabled with no key is 403); `GET /api/settings/tts-api`, `GET /api/settings/tts-api-key`, `POST /api/settings/tts-api-key/regenerate`; see security.md 1.7.0. |
| 1.3.1   | 2026-12-09 | **Retired legacy cover route, unified audiobook delete sidecar/guard rules, and saved-backup basename preflight:** `GET /out/covers/{filename}` is retired (returns 404; migrated covers are served at `/projects/{project_id}/cover/{filename}`). `DELETE /api/audiobook/{filename}` applies the same filename guard across scoped (`project_id` set) and unscoped modes (403 `{"status":"error","message":"Invalid filename"}`) and removes only the exact `.m4b`, `<filename>.description`, and `<stem>.{jpg,png,jpeg,webp}` cover sidecars in that project's `m4b` directory. All four saved-backup endpoints (`download`, `PATCH`, `DELETE`, `restore`) reject non-basename or invalid-extension names with 400 before lookup. |
| 1.3.0   | 2026-12-09 | **Project backups, restore and deletes (#357).** Backup archives are written to a uniquely named temp file beside the target and linked into place without replacing anything, so a save whose name is taken (two saves in the same second) gets a `_2`, `_3` ... suffix and the response `filename` is the name actually used; downloads stream from disk. `Content-Disposition` on backup downloads carries an ASCII fallback `filename` plus `filename*=UTF-8''<percent-encoded>`. `POST /projects/{id}/backups/{filename}/restore` returns 409 with `busy_chapter_ids` when a chapter in the backup has an active or cancelling job, checked up front and again just before each chapter commits. Each chapter is staged (audio and timing beside the live files) and then committed as one unit: audio, timing sidecar and chapter row are all replaced or all left as they were, and undo files are kept (and their paths logged) if a put-back itself fails. A chapter deleted during the restore is skipped. A failure part way returns 500 with `restored_chapter_ids` and `failed_chapter_id`, so the guarantee is per chapter. `DELETE /projects/{id}` and `DELETE /chapters/{id}` cancel the affected active jobs before removing rows and files. |
| 1.2.0   | 2026-07-16 | External TTS API: document the queued-job download flow (`status == "done"` gates `download_url` + `/jobs/{id}/audio`, served from `TRANSIENT_DIR/api` via the containment barrier), the `text` length bound (1–100,000), the `/preview` `>= 500` boundary, and the caller-safe (no internal-path-leaking) job `message`. Reflects the PR-10 gateway fixes. |
| 1.1.0   | 2026-06-23 | Add § Live reads & caching (mutable read endpoints MUST bypass the browser HTTP cache via `cache: 'no-store'`); document that `GET /api/projects/{id}` schedules the per-book segment-orphan GC via `BackgroundTasks` |
| 1.0.1   | 2026-06-16 | WebSocket endpoint source corrected to `app/api/web.py:209` (`ws.py` holds connection manager/broadcast helpers only) |
| 1.0.0   | 2026-06-10 | Initial canonical spec |

---

## REST Conventions

| Rule | Value |
|------|-------|
| URL prefix | `/api` for all Studio endpoints |
| ID format | UUIDs (project IDs, chapter IDs, job IDs) |
| Timestamps | `float` — unix epoch seconds (REAL in SQLite) |
| Request body | `Content-Type: application/json` |
| File uploads | `multipart/form-data` |
| Success shape | Domain-specific; always a JSON object |

---

## Error Response Shape

All error responses follow a single envelope:

```json
{
  "status": "error",
  "message": "Human-readable description"
}
```

| Error class | Behavior |
|-------------|----------|
| `AnalysisError` | `status_code` from exception; body = `{"status": "error", "message": exc.message}` |
| `HTTPException` | FastAPI default shape |

Error messages MUST NOT include exception class names, stack traces, or internal path fragments. See `_public_job_message` in `app/api/tts_api.py`.

**Client side.** `frontend/src/api/index.ts` reads every success-path JSON body through `parseApiResponse`, which rejects on a non-2xx status or a `status: "error"` body, with the envelope's `message` (or `detail`) and the HTTP status on the error. A body that is not JSON rejects with `Request failed` (non-2xx) or `Unexpected response from the server` (2xx), never the parser's own text.

---

## Chapter text saves and conflicts

`PUT /api/chapters/{id}` with `text_content` MUST carry `base_revision`, the `text_revision` the text was edited from; without one the server refuses the write with 428 and writes nothing. Title and voice saves need no base, and an editor sends `text_content` only when the text changed. Every chapter text editor (Write and Cast) sends the `text_revision` it loaded (or last saved), and a background reload that keeps a local text edit does not move that base; a stale base is refused with 409 and the editor keeps the local draft, never replacing it with server text without the user's choice; autosave pauses and leaving the editor is guarded while that draft is unsaved. With no revision (the full chapter read failed) the editor does not save at all. `GET /api/chapters/{id}` is read with `cache: 'no-store'` because it supplies the base. The editor also flushes a waiting edit on `pagehide` with `fetch` `keepalive` (browsers cap a keepalive body near 64 KB, so a very long chapter may not flush on close; a refused flush leaves the edit waiting, so a page restored from the back/forward cache still saves it).

## Live reads & caching

GET endpoints that return **live, mutable render state** MUST NOT be served from the browser HTTP cache. They carry no cache validators (`ETag`/`Last-Modified`) and no `Cache-Control`, so on soft (in-app) navigation a browser will replay a stale earlier response — e.g. a `script-view` payload captured while segments were rendered will paint a stale "rendered" prefix even though the server now reports `draft`. The client MUST request these with `{ cache: 'no-store' }` (see `frontend/src/api/index.ts`):

| Endpoint | Reason |
|----------|--------|
| `/api/chapters/{id}/script-view` | per-segment render status; changes on every render/reset |
| `/api/chapters/{id}/segments` | per-segment audio state |
| `/api/projects/{pid}/chapters/{cid}/render_groups` | render-group composition/count |

Rule: a hard reload (which bypasses the HTTP cache) and a soft navigation MUST yield the same data. If they differ, a mutable read is being cached — add `no-store`.

**Side effect on book open:** `GET /api/projects/{project_id}` schedules the per-book segment-orphan GC (`reconcile_orphan_segment_files_for_project`) via FastAPI `BackgroundTasks` — after the response is sent, so it adds no latency. This is the on-demand reconciliation hook (see [data-model.md § Segment audio artifacts](data-model.md#segment-audio-artifacts--orphan-reconciliation), [ADR-0013](../decisions/ADR-0013-segment-orphan-reconciliation.md)); it is deliberately NOT a boot-time library-wide sweep.

---

## Router Domains

| Prefix | Domain |
|--------|--------|
| `/api/projects` | Project CRUD, chapter reordering, assembly, backup |
| `/api/chapters` | Chapter CRUD, segments, exports, script-view |
| `/api/speaker-profiles` | Voice profile management |
| `/api/speakers` | Speaker management |
| `/api/voices` | Voice management |
| `/api/processing_queue` | Queue management |
| `/api/generation` | Synthesis submission, pause/resume/cancel |
| `/api/engines` | Engine management, plugin import, verification |
| `/api/system` | Settings, stats reset, TTS server restart |
| `/api/migration` | Legacy data import |

`POST /api/projects/{id}/assemble` (form fields): `chapter_ids` (JSON list; omitted means all chapters; an empty list or an id that is not in the book is a `400`), `allow_stale_ids` (JSON list of changed chapters whose old audio is accepted) and `allow_stale` (`true` accepts every changed chapter). A changed chapter that was not accepted is refused with `409 {"error", "stale_chapters": [title], "stale_chapter_ids": [id]}`, both lists in the same order. Other refusals are `400 {"error"}` with text meant for the reader (#575).

---

## Authentication

Authentication applies **only** to the external TTS API sub-app mounted at `/api/v1/tts`. The main Studio API has no authentication — it is local-only.

### External TTS API (`/api/v1/tts`)

| Condition | Behavior |
|-----------|----------|
| `tts_api_enabled` = `false` | 403 Forbidden — always, regardless of key |
| `tts_api_key` empty string | 403 Forbidden — no open mode; turning the API on generates a key |
| `tts_api_key` set | Bearer token required; validated via `hmac.compare_digest()` (timing-safe) |

Dependency: `verify_api_key()` in `app/core/security.py`.

The external TTS API has its own OpenAPI docs at `/api/v1/tts/docs` (separate FastAPI sub-app instance). It MUST NOT share route state with the main Studio API.

### Rate Limiting

`rate_limit()` dependency in `app/core/security.py`:

- Sliding-window: 30 requests per minute per client IP
- Exceeded → 429 Too Many Requests

---

## WebSocket (`/ws`)

Single connection per client. All frames are JSON. The `/ws` endpoint and `jobs_snapshot_request` → `jobs_snapshot` handling live in `app/api/web.py` (`websocket_endpoint`); `app/api/ws.py` holds the connection manager and `broadcast_*` helpers only.

### Incoming frames (client → server)

| `type` | Purpose | Response |
|--------|---------|----------|
| `jobs_snapshot_request` | Request current job state | `jobs_snapshot` frame |

### Outgoing frames (server → client)

| `type` | Class | Notes |
|--------|-------|-------|
| `jobs_snapshot` | Control frame | `{"type": "jobs_snapshot", "jobs": [...]}` — responds to explicit request |
| Studio live events | Domain events | See [live-events.md](live-events.md) for envelope shape |

`jobs_snapshot` is a **control frame**, not a domain live event: it carries no `eventKind` field on the wire. It MUST NOT be processed by domain event handlers. Frontend MUST NOT poll for snapshots on a timer — hydration is event-driven only.

---

## External TTS API Endpoints

Mounted at `/api/v1/tts`. All routes require `verify_api_key` + `rate_limit`.

### Synthesis

| Method | Path | Notes |
|--------|------|-------|
| `POST` | `/synthesize` | `text` length 1–100,000 (else 422). Inline audio for `< 500` chars; text `>= 500` is queued and returns `{ job_id, status, poll_url }` |
| `POST` | `/preview` | Inline only; rejects `text` of `>= 500` chars with 422 (so it always matches the inline threshold) |

### Engine Discovery

| Method | Path | Notes |
|--------|------|-------|
| `GET` | `/engines` | List all registered engines |
| `GET` | `/engines/{id}` | Engine details by ID |

### Job Management

| Method | Path | Notes |
|--------|------|-------|
| `GET` | `/jobs/{job_id}` | Job status. Returns `{ job_id, status, message, progress }`; adds `download_url` once `status == "done"` (terminal success). `message` is a fixed caller-safe string — raw engine/bridge error text (which can carry internal paths) MUST NOT be surfaced. Unknown id → 404 |
| `GET` | `/jobs/{job_id}/audio` | Download rendered audio. Only when `status == "done"` (else 400); the file is served from `TRANSIENT_DIR/api/<job_id>.<ext>` via the containment barrier (a non-API job id can never reach a Studio render's audio); missing file → 410 |

### Recent requests

A middleware on the sub-app notes every request after it is answered, including ones refused for the switch, the key or the rate limit. The list is a 50-entry ring in memory (`app/api/tts_request_log.py`): it is empty after a restart and is never written to disk or a log.

`GET /api/settings/tts-api/requests` (main app, `Cache-Control: no-store`) returns `{ version: 1, requests: [...] }`, newest first. Each entry is `{ at, app, client, method, path, status, result, duration_ms }`:

- `app` is the first product of the caller's `User-Agent`, printable ASCII only, 60 characters at most, or `Unknown app`. A request carrying `X-Studio-Status-Check` (the Outside apps pane's own keyless check) is named `Studio status check`.
- `client` is the caller's address; `path` is the URL path with no query string, printable ASCII only, 200 characters at most.
- `result` is `ok` (under 400), `wrong_key` (401), `refused` (403), `rate_limited` (429), `bad_request` (other 4xx) or `failed` (5xx).

An entry MUST NOT hold the request body, the query string, any header other than the `User-Agent` product, or the key.

### Output Formats

Supported: `wav`, `mp3`, `ogg`, `flac`.

The format value MUST be validated against a constant tuple before use. User-supplied format strings MUST NOT flow to the filesystem or subprocess arguments without validation. Invalid format → 400.

---

## Static File Serving

| Mount | Path pattern | Notes |
|-------|-------------|-------|
| React build | `/assets/` | Served from `frontend/dist/assets` |
| Voice samples | `/out/voices/{path}` | Only `sample.mp3`, `sample.wav` and `artifact.mp3`; no traversal |
| Project covers | `/projects/{project_id}/cover/{filename}` | Containment-checked |
| M4B audiobooks | `/projects/{project_id}/m4b/{filename}` | `.m4b`, images, metadata sidecars |
| SPA catch-all | `/{full_path}` | → `index.html` |

---

## Path Safety

### Invariant

Any path value derived from request data, DB values, file uploads, or user-editable names is **UNTRUSTED**. It MUST be validated before any filesystem operation.

### Required Helpers (`app/utils/pathing.py`)

| Helper | Use case |
|--------|---------|
| `contained_path()` | General containment check |
| `safe_join()` | Join and verify under a root |
| `secure_join_flat()` | Flat (no subdirectory) join |
| `find_secure_file()` | Locate a file with strict name validation |

These helpers join and then check `startswith(base + os.sep)`. `contained_path` normalizes with `os.path.normpath`; `safe_join`, `secure_join_flat` and `find_secure_file` use `os.path.abspath(os.path.realpath(...))`.

**MUST NOT** use `Path.resolve()` + `Path.is_relative_to()` as the barrier — this is explicitly disallowed. One of the two normalize + `startswith` forms above is the required implementation (see `security.md`).

### Traversal violations

Any path that fails the containment check MUST be **rejected with an error response** (typically 400 or 404). Callers MUST NOT silently normalize traversal attempts.

### CodeQL

The path safety shape is designed to be detectable by CodeQL security scanning. Do not introduce alternative path-joining patterns that bypass the helpers, even if they appear equivalent — CodeQL guards must remain intact.

---

## Plugin Import Security

Engine plugin manifests loaded from user-provided archives MUST be validated for:

- `engine_id` follows the allowed identifier pattern (regex-validated)
- Plugin directory is placed under `PLUGINS_DIR` (barrier enforced by `get_plugin_dir()`)
- No symlinks that escape the plugins root

See `design-docs/engineering-rules/backend-paths.md` for the full plugin path security contract.

---

## Cross-references

- Job status values and transitions: [queue-jobs.md](queue-jobs.md)
- Live event envelope shape: [live-events.md](live-events.md)
- Data model (DB tables, state.json): [data-model.md](data-model.md)
