# Security

```
spec_version: 1.13.1
status: active
updated: 2027-01-02
sources:
  - app/utils/pathing.py
  - app/core/security.py
  - app/api/routers/system.py
  - app/api/routers/cap_guard.py
  - app/api/routers/engines_registry.py
  - app/api/web.py
  - app/core/request_origin.py
  - app/api/tts_api.py
  - app/tts_server/server.py
  - app/engines/tts_auth.py
  - app/tts_server/plugin_staging.py
  - tts_engines/tts_xtts/plugin/core/xtts_inference.py
  - app/domain/voices/bundles.py
  - app/api/routers/projects_assembly.py
  - app/orchestration/tasks/assembly.py
  - app/utils/text/textops_helpers.py
  - app/api/routers/voices_metadata.py
  - app/api/routers/voices_huggingface.py
  - app/api/routers/engines_plugins.py
```

> **TL;DR:** Every path from user input is untrusted and MUST pass through a recognized barrier helper; API key checks use timing-safe comparison; exception text never reaches HTTP responses.

## Changelog

| Version | Date       | Change                  |
|---------|------------|-------------------------|
| 1.13.1  | 2027-01-02 | **A new TTS Server token is sent only after the server names its port (#808).** Before, calls made while the server was starting carried it to the old or default port, which another program may hold. |
| 1.13.0  | 2027-01-01 | **Calls to the TTS Server ignore environment proxies (#808).** See TTS Server Access Token. |
| 1.12.0  | 2027-01-01 | **The TTS Server needs a token (#808).** Every request to it must carry the token Studio made when it started the server. See TTS Server Access Token. |
| 1.11.0  | 2027-01-01 | **Hugging Face token (#115):** Hub failures are logged and returned with the token replaced by `***`, and Settings says where the token is kept. See Settings Redaction. |
| 1.10.0 | 2027-01-01 | **A fifth synthesis failure code, `quota_exceeded`, and the account usage route (#806).** `POST /synthesize` and `POST /preview` answer `detail: {code: "quota_exceeded", message, correlation_id}` when the engine's `TTSResult.exception` (or a raised exception) is a `studio_plugin_sdk.errors.AllowanceExhaustedError`. The choice is still made from the exception TYPE only and `message` is a fixed sentence ("This engine's allowance for this period is used up. Wait for it to reset or upgrade your plan with the engine's service."); the engine's own text is logged under the correlation id and never sent. `GET /engines/{id}/usage` returns only validated numbers and short plain strings (plugin-contract.md 1.33.0); a failed lookup is `502 {code: "usage_unavailable", message, correlation_id}` with the engine's error logged only. The Status Payload Rule is unchanged. The job-side `FAILURE_CODES` set in `app/orchestration/failure_message.py` does not list the new code yet, so a failed line's `reason_code` stays absent for it while the job message carries the fixed sentence. |
| 1.9.0 | 2027-01-01 | **Recent outside requests (#743).** The in-memory list of the last 50 `/api/v1/tts` requests holds time, the caller's User-Agent product, address, method, path, status and duration; never the text, the query string or the key (`api-conventions.md`, Recent requests). The pane's keyless status check now sends `X-Studio-Status-Check: 1` so the list can name it; it still sends no `Authorization` header and no cookies. |
| 1.8.2 | 2026-12-30 | Removed a pointer to the deleted planning folder; no contract change. |
| 1.8.1 | 2026-12-27 | Corrections: `is_relative_to` call sites, plugin import routes, how CodeQL runs. |
| 1.8.0   | 2026-12-23 | **Try it probe and .docx import (#503).** (1) The Integrations "Try it" row asks `GET /api/v1/tts/engines` from the browser with no `Authorization` header and `credentials: 'omit'`, so the key is never sent anywhere new; `verify_api_key` answers it 403 (off) or 401 (on) before `rate_limit` runs, so the probe does not use up the rate limit. (2) Chapter import reads `.docx` with `zipfile` and `xml.etree`: a body over 64 MB unzipped is refused before it is read, a body that declares a DTD or entity, or is not UTF-8 (a UTF-16 body would hide a DTD from that byte check), is refused before parsing (no entity expansion), and any zip or parse error is a 400 with nothing stored. |
| 1.7.0   | 2026-12-21 | **External API switch and generated key (#270):** the external API is off until turned on (`tts_api_enabled`, switch on Integrations). Turning it on generates `tts_api_key` with `secrets.token_urlsafe(32)` when none exists; the key is kept across off and on, and only Regenerate replaces it (the old key stops working at once). There is no open mode: enabled with an empty key is refused 403. The key is compared with `hmac.compare_digest` on bytes and never logged. A client cannot set `tts_api_key` through `POST /api/settings`. `GET /api/settings/tts-api-key` and `POST /api/settings/tts-api-key/regenerate` (no-store) and a write of `tts_api_enabled` are loopback-only (403 from another machine), like `lan_binding_enabled`. `GET /api/settings/tts-api` returns `{enabled, has_key}`. An existing install with a stored key and no stored `tts_api_enabled` is treated as enabled. An install left enabled with no key (open before 1.7.0) is refused until the key is first revealed, which generates and stores one; the key read and write share one state-lock hold so enable, reveal and regenerate never race to two keys. One key for 2.0; no named keys. |
| 1.6.0   | 2026-12-14 | **LAN Binding Protection (#382):** every mutating request (POST, PUT, PATCH, DELETE) from a non-loopback client is now refused (403) unless `lan_binding_enabled`, in place of the `_LAN_GATED_MGMT_PREFIXES` list, which is removed. Gating by method means a new write route can never be missed. Reads stay reachable from the LAN. Owner decision 2026-12-09, follow-up to #367. `lan_binding_enabled` is now settable through `POST /api/settings` (JSON or form) and a LAN Access switch in Settings > General > Network; the gate itself refuses that write from another machine, and `save_settings` refuses any change to it from a non-loopback client (403) even while it is on, so only the machine running Studio can change it. The loopback test (`is_loopback_client`) moved to `app/core/request_origin.py` and now also accepts `::ffff:127.0.0.1` (a dual-stack bind). |
| 1.5.3   | 2026-12-09 | **Production-equivalent root confinement and path preflight rules:** removed the `APP_TEST_MODE`/`PYTEST_CURRENT_TEST` system-temp exemption from `StorageManager.is_safe()` so tests use explicit fixture roots with the same confinement rules as production; plugin ZIP preview and direct import reject Windows-qualified member names (drive letters, backslashes, NUL bytes) before staging writes and boot sweeps orphaned `.import_<32 hex>` directories; saved-backup routes share a flat-name preflight rejecting non-basename inputs with 400; audiobook delete shares filename validation across scoped and unscoped modes and deletes only the exact M4B and owned sidecars. |
| 1.5.2   | 2026-12-08 | **Job failure messages (#278):** a job or task failure message (`TaskResult.message` and anything built from it: progress, queue and websocket fields) never carries an exception class name, exception text, URL or path. Every such message in `app/orchestration` is built by one helper, `failure_message` (`app/orchestration/failure_message.py`): when the exception or anything in its `__cause__`/`__context__` chain carries `error_code` and `correlation_id` (a TTS Server failure), the message is the server's fixed message plus `(code, ref <id>)`; otherwise a fixed generic sentence plus `(ref <id>)` with a fresh 12-hex id. Engine id, task kind and handler name (enumerated values) may follow in brackets. The exception class, text and traceback are logged once under the same id. `TtsServerResponseError` gains `server_message` (the server's fixed message). Status and `retriable` behaviour are unchanged. |
| 1.5.1   | 2026-12-08 | **S20 (TTS Server validation, missing-sample and 503 details, #278):** the two `422 "Request validation failed: {msg}"` responses (`/synthesize`, `/preview`) echoed the engine's validation message, which for a deleted voice sample embeds the absolute sample path. They now return `detail: {code, message, correlation_id}` with `code` `voice_sample_missing` (a `voice_ref` was sent and is not a file on the server) or `request_validation_failed`, and a fixed message per code; the engine's text is logged once under the same id. The app-side containment failure in `ApiSynthesisTask` (job message) now carries a fixed sentence plus `(ref <id>)`, with the path logged under that id. The 503 engine-status details (`not ready (status: ...)`, `failed verification`, `has not passed verification`) were reviewed and stay fixed strings: they interpolate only the loaded plugin's engine id and an enumerated status, never `verification_error` (logged only). The `output_rejected` 422 body still carries the engine's QA `reason` (an owner decision, see the issue). `TtsClient` already reads `error_code` and `correlation_id` from a dict `detail`. The Status Payload Rule is unchanged. |
| 1.5.0   | 2026-12-09 | **HTTP request-origin checks, empty official registry, voice-bundle import limits (#354):** new `request_origin_middleware` in `app/api/web.py` and the TTS Server app, built from the pure helpers in `app/core/request_origin.py` and registered so it runs before `lan_protection_middleware`. A request is refused 400 unless its Host is loopback (`localhost`, any name ending `.localhost`, `127.0.0.1`, `::1`), an IP literal, this machine's own short, `.local` or fully qualified name, an entry in the `allowed_hosts` setting (saved through `POST /api/settings` as a list of bare hostnames), or an entry in the comma-separated `AUDIOBOOK_STUDIO_ALLOWED_HOSTS` environment variable. A refused Host on a page navigation (`Accept: text/html`) gets a small HTML page naming the host and the setting; other requests get a JSON 400. A POST, PUT, PATCH or DELETE is refused 403 when `Sec-Fetch-Site` is `cross-site`, or when `Origin` is present and differs from `Host`; `Sec-Fetch-Site: same-origin` passes that check, and a request with no `Origin` passes. `/ws` applies the same Host check before accepting (close 1008); its Origin comparison is unchanged. `PUT /api/segments/{id}`, `POST /api/chapters/{id}/sync-segments`, `POST /api/speaker-profiles/{name}/settings` and `POST .../versions/ab-test` return 415 unless the Content-Type is `application/json` (`app/api/routers/json_body.py`). The Vite dev proxy rewrites an Origin equal to the dev server's own origin to the backend origin (`frontend/vite.devOrigin.ts`). The official plugin registry (`get_official_registry()`) returns an empty list until the project names repositories it owns and pins each to a commit. Voice-bundle import (`app/domain/voices/bundles.py`) caps the upload at the plugin upload ceiling (413), rejects member names containing a backslash or colon, requires each target to resolve inside the staging root, bounds member count and total uncompressed bytes with the `plugin_staging` helpers, streams members to disk in bounded chunks, requires a supported `voice.json` version (`spec_version` major 1 or legacy `version` 2) and, when `bundle.json` is present, `schema_version` 1, and runs in a threadpool. |
| 1.4.6   | 2026-10-03 | **S21 (parallel-cap refusal, #285):** the refusal is now only for a cap above the hard limit (the safe-maximum formula with the 20 percent reserve at zero), not above the safe maximum. The code stays `parallel_cap_unsafe`; `violations[]` entries add the integer `hard_maximum` next to `safe_maximum`, and the fixed-template `message` carries the smallest `hard_maximum`. No other body rule changes. |
| 1.4.5   | 2026-10-03 | **S21 (parallel-cap refusal contract, #251):** a save-time refusal of an unsafe parallel-render cap returns `detail: {code, message, correlation_id, violations[]}`, following the S20 shape. `message` is a fixed template with one integer; `violations` carry integers and enums only; the sampled memory numbers are logged server-side under the correlation id. The Status Payload Rule is unchanged. A non-numeric cap value is refused with `invalid_cap` in the same shape (no raw value echoed), and the PUT concurrency route's out-of-range body moved to the same coded shape (`cap_out_of_range`). Engines are enumerated from the plugin manifests on disk unioned with the TTS Server registry, so a down server or an unloaded plugin does not hide one. Only when no engine is known at all and the request would raise a cap does the guard fail closed with 503 (plain string `detail`, not the coded shape): a check that cannot see any engine must not pass a raise. A request that cannot raise a cap always succeeds. Non-finite cap values (`Infinity`, `1e400`) get the coded 422 `invalid_cap`, a per-engine `null` is dropped before saving (so the guard checks exactly what is stored), and check plus write run under one lock. Engines found on disk must match the plugin loader's folder rule (`^tts_[a-z][a-z0-9]{1,14}$`). `violations[].engine` is a known engine id (never user text) and `basis` is `memory` or `unmeasurable`. |
| 1.4.4   | 2026-10-03 | **S20 (TTS Server synthesis failure contract, #255):** `POST /synthesize` returned a fixed `500 "Synthesis failed."` with no way to tie it to the real cause. It now returns `detail: {code, message, correlation_id}`: `code` is one of `engine_unavailable`, `invalid_request`, `timeout`, `synthesis_failed`, chosen from the exception TYPE only (never message text; a failed `TTSResult` is classified by its optional `exception` field, and is `synthesis_failed` when absent); `message` is a fixed string per code; `correlation_id` is a random 12-hex id. The full engine error, exception type, and traceback are logged server-side in a single `logger.error` record (with `exc_info`) carrying the same id. The Status Payload Rule is unchanged: no exception class name, traceback, path, or engine text reaches the body. `TtsClient` surfaces `error_code` and `correlation_id` on `TtsServerResponseError`. The external `/api/v1/tts` surface is unchanged. |
| 1.4.3   | 2026-08-28 | **S19 (settings key allowlist, #235):** `POST /api/settings`'s `tts_engine_caps` accepted any string key with no validation against real engine ids (found inert during #228/#229's adversarial review, tracked separately). Now rejected with 400 unless every key matches a currently-loaded `engine_id` from `bridge.describe_registry()` — see Settings Key Allowlist below. |
| 1.4.2   | 2026-08-26 | **S17 correction (#219a):** 1.4.0/1.4.1 claimed "Python's `zipfile` module enforces `file_size` as the stop condition when reading/extracting a member" as a blanket property of the module. Measured directly rather than assumed, and it is not: that truncation-at-declared-size behavior belongs to the streaming reader (`zf.open(member)`, which `extractall()` also uses internally), NOT to `ZipFile.read(name)`, the single-shot convenience method this module called for `manifest.json`/`settings_schema.json`/`requirements.txt`. `read(name)` decompresses a member's entire DEFLATE stream in one call regardless of declared size and only compares against it (via CRC) at the very end. Confirmed empirically: a member declaring 100 bytes while its real content was 800 MB cost +839 MB RSS through `zf.read()` before raising; the identical forgery read through `zf.open()` in a bounded loop cost none, because the streaming reader's own EOF tracking stopped it at the declared size first — meaning `extractall()` was never actually exploitable this way, only the three pre-extraction convenience reads were. Fixed by routing all four reads (those three, plus extraction itself, for defense-in-depth and consistent error handling) through `_safe_read_member`/`_safe_extractall`, which stream via `zf.open()` and count real bytes rather than relying on `zipfile`'s internal bookkeeping. Because a forged declared size and an honest CRC can never coexist (truncating an honest CRC's real content always mismatches), the actual failure mode this closes is not "size ceiling bypassed" but "corrupted/tampered member propagated as an unhandled `zipfile.BadZipFile`" — pre-fix, that surfaced as a bare 500 (extraction) or a misleading 400 "Invalid manifest.json" (mis-caught by the JSON-parse handler). Now a clean, correctly-labeled 400. The stale "single member just under the [uncompressed] ceiling is still read whole into memory by `zf.read(\"manifest.json\")`" note from 1.4.1 no longer applies and is removed below. |
| 1.4.1   | 2026-08-26 | **S17 follow-up (#219a):** the 200 MB upload ceiling was applied only to the TTS server's own `/plugins/import` and `/plugins/preview`. The Studio-side proxy routes (`app/api/routers/engines_plugins.py`), which are the LAN-reachable surface, still did an unbounded `await file.read()` into the Studio process before forwarding to the bridge. Capped there too, answering 413. Phase 0 also now records the two limits it does not provide (Starlette spools the whole body to disk before the handler runs; a single member just under the 2 GB sum is still read whole into memory). |
| 1.4.0   | 2026-08-25 | **S16 (assembly output-path escape, #218):** an untrusted project display name flowed unsanitized into the assembly output filename (`app/api/routers/projects_assembly.py`) and from there into ffmpeg's read directory (`app/orchestration/tasks/assembly.py`, `input_folder = output_path.parent`) — a `../`-laden or absolute project name could steer both outside the project's storage root. Fixed with a new path-safe-stem helper (`safe_path_stem`, `app/utils/text/textops_helpers.py`) feeding the existing `secure_join_flat` barrier for the on-disk filename only — the display title itself keeps flowing unsanitized into job/queue metadata — plus a defense-at-the-point-of-action containment check in `AssemblyTask.run()` via `StorageManager.is_safe()` immediately before ffmpeg is invoked, regardless of who built `output_path`. **S17 (plugin zip-bomb ceilings, #219a):** `/plugins/import` and `/plugins/preview` (`app/tts_server/server.py`, `app/tts_server/plugin_staging.py`) had no size ceiling anywhere on the upload path — an unbounded `file.read()` followed by `extractall()` with no cap on declared uncompressed size or member count. Added three named ceilings (200 MB upload / 2 GB uncompressed / 10,000 members), enforced before extraction, rejecting with 413 (see Plugin Zip Import Security below). **S18 (error-body path leak, #219b):** `str(OSError)` embeds the full filesystem path it failed on; the icon-save handler in `app/api/routers/voices_metadata.py` forwarded it directly into the HTTP response, violating the existing Status Payload Rule below. Fixed there, plus two latent sites of the same shape (`voices_metadata.py`'s metadata-patch handler and `voices_huggingface.py`'s import handler, both wrapping the same `update_voice_metadata` `RuntimeError`) that are not currently leaking a path but were one message change away from it. |
| 1.3.0   | 2026-07-16 | **S13 (deserialization RCE):** the XTTS engine loaded latent `.pth` files with `torch.load(..., weights_only=False)` at four sites (`tts_engines/tts_xtts/plugin/core/xtts_inference.py`), unpickling arbitrary objects from attacker-supplied voice-bundle `latent.pth` → RCE on first synthesis. All four now use `weights_only=True`. **S14 (LAN gating of management writes):** `lan_protection_middleware` extended beyond `/api/v1/tts` to gate the dangerous mutating management endpoints (voice-bundle import, HuggingFace import, settings writes) for non-loopback clients unless `lan_binding_enabled`; reads/UI stay reachable. Reverses the prior "internal routes never LAN-gated" invariant. **S15 (voice_ref hardening):** `_validate_voice_ref` (`app/api/tts_api.py`) now uses the realpath-resolving `safe_join` barrier (was lexical `normpath`, which missed symlink escape) and rejects caller-supplied `.pth` refs (defense-in-depth for S13). |
| 1.2.4   | 2026-07-09 | S12: `/api/v1/tts/docs` and `/api/v1/tts/openapi` were reachable without `verify_api_key`/`rate_limit` (FastAPI's auto-generated docs/openapi routes bypass constructor-level `dependencies=[...]`). Fixed by disabling the auto-generated routes and serving them as ordinary router routes on the sub-app, which do inherit the dependencies. Scope note added above. |
| 1.2.3   | 2026-06-21 | S6: Added WebSocket Origin check to `/ws` to prevent cross-site WebSocket hijacking (CSWSH). Absent Origin → allowed (non-browser clients); present Origin → allowed only if host is localhost/127.0.0.1/[::1] or matches the server's own Host header; otherwise close(1008). LAN exposure note documented. |
| 1.2.2   | 2026-06-21 | Documented the rate limiter's known limitations (S7): in-memory/per-process (resets on restart, not shared across workers) and IP-keyed (shared behind NAT, no per-API-key bucketing). Behavior unchanged — documentation only. |
| 1.2.1   | 2026-06-16 | Code brought into compliance with the no-path-leak invariant: plugin import/preview/install error bodies (`app/tts_server/server.py`) no longer echo the submitted zip member name, `engine_id`, or target folder path — they now return generic messages. (Invariant text unchanged.) |
| 1.2.0   | 2026-06-16 | Recognized-barrier section updated to acknowledge both normpath+startswith and abspath(realpath)+startswith forms; `is_relative_to` carve-out added permitting it as secondary/defense-in-depth barrier |
| 1.1.0   | 2026-06-15 | Added GitHub plugin repository preview security invariants |
| 1.0.0   | 2026-06-10 | Initial canonical spec  |

---

## Path Safety

### Threat model

Any value originating from request data, database columns, uploaded filenames, or user-editable names MUST be treated as untrusted. An attacker-controlled path component can escape the intended storage root via `../` sequences or absolute prefixes.

### Recognized barrier patterns

Two forms are accepted and considered CodeQL-safe:

**Form A — normpath + startswith** (used by `contained_path` at `app/utils/pathing.py:13–15`):

```python
os.path.normpath(candidate).startswith(base + os.sep)
```

**Form B — abspath(realpath) + startswith** (used by `safe_join` at `:40–44`, `secure_join_flat` at `:84–86`, and `find_secure_file` at `:68–70`):

```python
base_dir = os.path.abspath(os.path.realpath(root))
candidate = os.path.abspath(os.path.realpath(os.path.join(base_dir, value)))
candidate.startswith(base_dir + os.sep)
```

Both forms are recognized by CodeQL's `py/path-injection` model as sanitizers when the result is used as a barrier between the untrusted value and any I/O operation.

### Path helper functions (`app/utils/pathing.py`)

| Helper | Input contract | Raises on violation |
|--------|---------------|---------------------|
| `contained_path(base, *parts)` | Joins parts under base; rejects escape | `ValueError` |
| `safe_basename(value)` | Extracts filename only; rejects empty/dot | `ValueError` |
| `safe_join(root, value)` | Joins relative path under root with containment check | `ValueError` |
| `safe_join_flat(root, value)` | Single filename only; rejects `/` or `\` | `ValueError` |
| `find_secure_file(directory, filename)` | Enumerates via `iterdir()`; matches by `entry.name` | Returns `None` |
| `secure_join_flat(root, filename)` | Single filename; explicit containment check | `ValueError` |

### Invariants

- MUST use a helper from `app/utils/pathing.py` before constructing any filesystem path from untrusted input.
- MUST NOT call `open()`, `os.path.join()`, or `Path()` directly on untrusted input without first passing through a barrier helper.
- MUST NOT use `Path.resolve().is_relative_to()` as the **primary** containment barrier for direct file I/O on untrusted strings (CodeQL will flag it as unsanitized). It is PERMITTED as a **secondary / defense-in-depth** check after a primary barrier has already been applied — for example, as a post-extraction walk guard after a zip or clone staging operation. Accepted call sites: the post-extraction walks in `import_plugin_zip` and `preview_plugin_zip` (`app/tts_server/plugin_staging.py`), and `app/orchestration/tasks/assembly.py` (`AssemblyTask.run()`, via `StorageManager.is_safe()`).
- The recognized pattern MUST appear between the untrusted value and any I/O operation on that value.
- An untrusted **display** value that must also appear in an on-disk filename (e.g. a project/book title feeding an assembly output name) MUST be reduced to a path-safe stem — see `safe_path_stem` (`app/utils/text/textops_helpers.py`), which composes the existing `safe_filename` with stripping of `:` and `os.sep`/`os.altsep` — before that stem is handed to a barrier helper. The untrusted value itself MUST NOT be mangled where it only ever flows into metadata/display fields (job titles, queue rows) — sanitize the filename derivation, never the display copy.
- A task or handler that executes I/O against a path it did not itself build (e.g. an `output_path` constructed by an upstream router) SHOULD re-verify containment immediately before that I/O, rather than relying solely on the barrier the caller already applied — defense at the point of action. `AssemblyTask.run()` does this via `StorageManager.is_safe()` before invoking ffmpeg.

---

## API Key Authentication

### Scope

`verify_api_key()` is an HTTPBearer FastAPI dependency applied to the external TTS API sub-app (`/api/v1/tts`) only. It is NOT applied to Studio's own internal routes.

This scope includes the sub-app's own OpenAPI docs (`/api/v1/tts/docs`) and schema (`/api/v1/tts/openapi`). FastAPI's `docs_url`/`openapi_url` auto-registered routes are added via plain Starlette `add_route()`, which bypasses the FastAPI dependency-injection system — `dependencies=[...]` passed to the `FastAPI()` constructor does **not** protect them. `app/api/tts_api.py` therefore disables the auto-generated routes (`docs_url=None`, `openapi_url=None`, `redoc_url=None`) and serves `/docs`/`/openapi` itself as ordinary routes on the sub-app's router, so they inherit `verify_api_key` + `rate_limit` like every other route (found + fixed 2026-07-09).

### Behavior

| Condition | Result |
|-----------|--------|
| `tts_api_enabled` setting is `False` | 403 — checked at request time, not import time |
| `tts_api_key` setting is empty (API enabled) | 403 — there is no open mode |
| Key present but does not match (or missing when a key is configured) | 401 |
| Key matches | Pass through to handler |

### Invariants

- MUST compare keys using `hmac.compare_digest()`.
- MUST NOT use `==` for API key comparison (timing oracle).
- The key MUST be generated by Studio (`secrets.token_urlsafe`), never client-set, and MUST NOT be logged. Reveal, regenerate and enabling are loopback-only.
- `tts_api_enabled` MUST be read from current settings at request time, not cached at startup.

---

## Identifier Validation

`validate_safe_identifier(*, value, field_name)` (keyword-only args) enforces the pattern `^[a-z0-9_-]{1,64}$` and raises `ValueError` on mismatch.

- MUST be applied to any identifier that reaches a filesystem path component (engine IDs, plugin IDs, voice bundle names).
- MUST NOT be used as a substitute for path containment checks — use both when applicable.

---

## Rate Limiting

`rate_limit()` is a FastAPI dependency using a sliding-window algorithm.

| Parameter | Value |
|-----------|-------|
| Window | 60 seconds |
| Limit | 30 requests per client IP |
| Exceeded response | HTTP 429 |

### Documented limitations (S7)

Acceptable for the local-first 2.0 release; **not** a substitute for an edge rate limiter if Studio is exposed publicly:

- **In-memory, per-process.** Counters are **reset on restart** and are **not shared** across worker processes — a restart (or multi-worker deployment) clears/splits the limit.
- **Keyed by client IP.** Callers behind one NAT/proxy/VPN share a bucket (one client can throttle neighbours); a client rotating IPs is not effectively limited. There is no per-API-key bucketing.

### Invariants

- MUST be applied to all external TTS API routes.
- MUST NOT be applied to Studio's own UI routes (no user-facing rate cap on local traffic).

---

## Settings Redaction

`_redact_settings()` in `app/api/routers/system.py` censors sensitive settings values before they are returned to the frontend.

### Redaction rules

Redaction is driven by an explicit allowlist of field names, `_SECRET_FIELDS` (currently `{"tts_api_key", "huggingface_token"}`) — not by substring matching on key names.

| Trigger | Replacement |
|---------|-------------|
| Field name is in `_SECRET_FIELDS` and value is non-empty | `"***"` |
| Field name is in `_SECRET_FIELDS` and value is empty | Empty string `""` |

### Invariants

- MUST NOT write the redacted placeholder `"***"` back to the settings store (round-trip guard).
- Any settings write endpoint MUST discard incoming values that equal `"***"`.

### Hugging Face token

- It is stored as plain text in `state.json`, and the Settings page says so.
- It MUST NOT appear in any response, log line or error. The Hub routes log through `_log_hub_failure`, which replaces the token in the message and traceback (never `logger.exception`: an HTTP error can quote the `Authorization` header), and scrub the echo of a rejected repo id.

---

## Settings Key Allowlist (S19)

`POST /api/settings`'s `tts_engine_caps` field (`app/api/routers/system.py`) is a `dict[str, int]`
keyed by `engine_id`, resolved later by `app.orchestration.scheduler.cap_settings`. Before #235,
any string key was accepted and persisted with no check against real, loaded engines.

`_unknown_engine_cap_keys()` validates every key in an incoming `tts_engine_caps` dict against the
live plugin registry (`bridge.describe_registry()`, the same source `GET /api/home` uses to list
engines) rather than a hardcoded list, so a newly installed plugin's `engine_id` is accepted
without a code change.

### Invariants

- A `tts_engine_caps` key that doesn't match a currently-loaded `engine_id` MUST be rejected with
  HTTP 400 — the whole request fails closed; no partial/silent-drop acceptance of the unknown key.
- Internal synthetic cap keys (e.g. `CHAPTER_ADMISSION_ENGINE_CLASS` / `"chapter_admission"` in
  `app/orchestration/scheduler/resources.py`) are deliberately **not** on the allowlist — they are
  implementation plumbing that happens to share `tts_engine_caps`' storage shape, not a
  user-facing settings surface. If that pool ever needs operator tuning, it needs its own named
  setting, not an allowlist carve-out here.
- The allowlist MUST be sourced from the live registry, never a hardcoded engine-id list, to avoid
  the check itself going stale against installed/removed plugins.

---

## Parallel Cap Refusal (S21)

`POST /api/settings` and `PUT /api/engines/{engine_id}/concurrency` refuse a parallel-render cap above the hard limit, the most the machine can run without exhausting memory (contract: `queue-jobs.md` §7.3d). The refusal body follows the S20 shape and carries nothing a caller could not already know.

- Every route that can raise an effective cap MUST call the guard (`app/api/routers/cap_guard.py`) before writing.
- A refusal MUST save nothing, including unrelated fields sent in the same request.
- The 422 body MUST contain only the fixed `code`, the fixed-template `message`, `correlation_id`, and integer or enum violations (`safe_maximum` and `hard_maximum` are integers). Sampled memory figures go to the server log under the same `correlation_id`, never into the body.
- Engines are enumerated from the plugin manifests on disk, unioned with the TTS Server registry, so an unloaded plugin or a server that is down is still checked. When NO engine is known, a request that could raise a cap MUST fail closed (503, plain string detail); a request that cannot raise one (lowering, re-saving, cap 1, unrelated fields) MUST succeed.
- The check and the write MUST run under one lock on both routes, so two safe saves cannot combine into an unsafe one.
- `violations[].engine` MUST be a known engine id (from a manifest on disk or the registry), never user-supplied text, and `basis` MUST be `memory` or `unmeasurable`.
- The guard MUST run outside any broad `except Exception` in the handler, so a failure cannot be swallowed into a save.

## Plugin Zip Import Security

Plugin zip archives submitted to the TTS server go through validation in `app/tts_server/server.py` and `app/tts_server/plugin_staging.py`.

### Phase 0 — size ceilings (before anything else touches the archive)

Named module-level constants in `app/tts_server/plugin_staging.py`:

| Check | Ceiling | Constant | Action on failure |
|-------|---------|----------|--------------------|
| Upload body size | 200 MB | `MAX_PLUGIN_UPLOAD_BYTES` | 413, enforced by reading capped at `MAX_PLUGIN_UPLOAD_BYTES + 1` bytes, so the handler never holds more than the ceiling in memory |
| Total declared uncompressed size | 2 GB | `MAX_PLUGIN_UNCOMPRESSED_BYTES` | 413, checked (`_reject_oversized_zip`) before `extractall()` |
| Member count | 10,000 | `MAX_PLUGIN_ZIP_MEMBERS` | 413, checked before `extractall()` |

The uncompressed-size check sums `ZipInfo.file_size` (the central-directory declared size) across `zf.infolist()`. This is a fast, honest-case pre-filter, not the sole line of defence: `file_size` is ordinary attacker-controlled metadata, and a member can declare a size smaller than its real content. Both `import_plugin_zip` and `preview_plugin_zip` (the `POST /api/engines/import` and `POST /api/engines/preview` code paths) call `_reject_oversized_zip()` immediately after opening the archive, before `manifest.json` or any other member is read.

The real ceiling — the one that holds even against a forged declared size — is that every subsequent read of member content goes through `_safe_read_member` (manifest.json / settings_schema.json / requirements.txt) or `_safe_extractall` (the extraction step), both in `app/tts_server/plugin_staging.py`. Both stream via `zf.open(member)` in fixed-size chunks and count actual decompressed bytes, rather than trusting `file_size` or relying on `zipfile`'s own internal truncation behavior. See S17's 1.4.2 changelog entry above for what specifically was and was not exploitable before this existed, and why the resulting failure mode is a corrupted-archive rejection (400) rather than a size-ceiling rejection (413) — a forged declared size and an honest CRC cannot both hold at once, so the two are the same underlying defect surfacing through different code paths.

The same 200 MB ceiling MUST also be applied at the Studio-side proxy routes `POST /api/engines/plugins/import` and `/preview` (`app/api/routers/engines_plugins.py`), which are the LAN-reachable surface and read the body into the Studio process before the bridge forwards it. The constant is duplicated there rather than imported, because `app/api` must not import the TTS server's in-process runtime; `test_studio_and_server_upload_ceilings_agree` pins the two values together.

One limit this phase does NOT provide, recorded so nobody reads more into it than it gives. Starlette's multipart parser spools the whole request body to a `SpooledTemporaryFile` (1 MB in memory, then to the system temp dir) *before* the handler runs, so the upload ceiling bounds handler memory, not the bytes an attacker can push onto disk.

### Phase 1 — member name validation (before extraction)

| Check | Action on failure |
|-------|------------------|
| Member name starts with `/` | Reject entire zip |
| Member name contains `\` | Reject entire zip |

### Phase 2 — post-extract containment walk

After extraction to a staging directory, every extracted file MUST have its resolved path verified to start with `staging_dir`. Any file that escapes the staging root causes the entire import to be aborted and the staging directory deleted.

### Error message policy

| Destination | Allowed content |
|-------------|----------------|
| HTTP response body to caller | Generic fixed-string error only (no paths, no exception text) |
| Server log (`logger.exception`) | Full exception details permitted |
| `dev.enabled=True` manifest (localhost only) | Full exception details permitted for plugin authors |

### Invariants

- MUST NOT include filesystem paths in any HTTP error response from plugin import.
- MUST NOT include `type(exc).__name__` or `str(exc)` in any HTTP error response from plugin import.
- Post-extract walk MUST happen even if phase 1 passed (defense in depth).
- MUST reject an oversized upload or zip bomb with 413 (not 500, and not a silent hang) before extraction runs.
- MUST read every member's content through `zf.open()` in bounded chunks (`_safe_read_member`/`_safe_extractall`), never through `ZipFile.read(name)` or `extractall()` directly — the former does not bound decompression by declared size (S17, 1.4.2).
- MUST reject a corrupted or tampered member (`zipfile.BadZipFile`) with a clean 400, not a 500 and not a misleading message from an unrelated handler (S17, 1.4.2).

## Plugin GitHub Repository Preview Security

GitHub repository plugin previews submitted to the TTS server go through a clone-and-stage
flow in `app/tts_server/server.py`.

### URL validation

| Check | Action on failure |
|-------|------------------|
| URL is not `https://github.com/<owner>/<repo>` or `.git` | Reject request |
| URL contains credentials, query string, or fragment | Reject request |
| URL points to another host or protocol | Reject request |

### Clone and staging

| Check | Action on failure |
|-------|------------------|
| `git clone --depth 1` exits non-zero | Delete staging directory and reject request |
| Clone exceeds timeout | Delete staging directory and reject request |
| Cloned repository contains any symlink | Delete staging directory and reject request |
| Manifest fails the loader's manifest contract | Delete staging directory and reject request |

### Invariants

- MUST NOT import or execute plugin code before the user confirms the trust modal.
- MUST validate the preview manifest with the same contract used by plugin discovery.
- MUST NOT return raw subprocess output, filesystem paths, or exception-derived manifest
  details in HTTP response bodies.
- MAY log controlled diagnostic details server-side for local debugging.

---

## Status Payload Rule

Exception-derived content MUST NOT flow into HTTP status payloads anywhere in the application.

**Forbidden patterns in response bodies:**

```python
# MUST NOT do this
{"status": "error", "message": str(exc)}
{"status": "error", "message": type(exc).__name__}
```

**Required pattern:**

```python
logger.exception("Descriptive context message")
return {"status": "error", "message": "A fixed literal string"}
```

This rule applies to all routers, task handlers, and middleware. It is not scoped to plugin import alone.

---

## WebSocket Origin Check (S6)

The `/ws` WebSocket endpoint in `app/api/web.py` enforces an Origin check on upgrade to prevent cross-site WebSocket hijacking (CSWSH).

### Behavior

| Condition | Result |
|-----------|--------|
| `Origin` header absent | ALLOW — non-browser clients (native apps, CLI tools) do not send Origin; the CSWSH attack requires a browser |
| `Origin` host is `localhost`, `127.0.0.1`, or `[::1]` | ALLOW |
| `Origin` host matches the server's own `Host` header host | ALLOW (same-origin request) |
| `Origin` present and host does not match any of the above | REJECT — `close(code=1008)` and return before accepting |

### Implementation

`_ws_origin_allowed(origin, host_header)` parses the Origin URL with `urllib.parse.urlparse`, extracts the hostname, and compares against the loopback set and the server's own Host header (port stripped).

### LAN exposure note

Studio is a local-first app designed to listen on loopback. When `lan_binding_enabled` is `True` (LAN mode), the server may bind on a LAN address. In that case, the server's own `Host` header received from a LAN client will carry the LAN hostname/IP, which is permitted by the "matches server's Host header" rule. A page served from a different LAN origin is still blocked. The Origin check does **not** replace network-level access controls for a public deployment.

### Invariants

- MUST check Origin on every `/ws` upgrade, before `manager.connect()`.
- MUST allow absent Origin (non-browser clients).
- MUST close with code 1008 (policy violation) on a rejected cross-origin request.
- MUST NOT hardcode an explicit allowlist beyond loopback — same-origin is determined dynamically from the `Host` header.

---

## TTS Server Access Token

The TTS Server listens on this computer only, and it also holds the keys for paid cloud engines, so being on the same computer is not enough to use it (#808).

- The watchdog makes a new token with `secrets.token_urlsafe(32)` every time it starts the server, including a restart and a respawn after a crash.
- The token is written to the server's stdin (`--token-stdin`). It MUST NOT appear in a command line, a process environment, a log line or a response.
- Studio MUST NOT send a new token until the server it was made for has printed `READY:{port}`; until then the address may belong to another program.
- `TtsClient` is the only caller and sends it in `X-Studio-TTS-Token` on every request, the watchdog heartbeat and health check included.
- Every `TtsClient` request, the watchdog heartbeat and health check included, passes `trust_env=False`, so `HTTP_PROXY` and `ALL_PROXY` never carry the token off this computer. Calls to the internet keep proxy support.
- The server compares with `hmac.compare_digest` and answers 401 `{"detail": "This voice server only answers Audiobook Studio."}` otherwise. With no token configured it refuses every request, and the entry point exits before listening.
- No route is open, `/health` and `/ready` included: nothing outside Studio reads them, and an open one would only tell other programs the server is there.
- Started by hand for development, the server takes the token from `STUDIO_TTS_SERVER_TOKEN` and removes it from its environment, so engine subprocesses never inherit it.
- Studio never adopts a server that is already running: it stops orphans of the same checkout at boot and starts its own, on the next free port if 7862 is taken.
- Outside apps MUST use `/api/v1/tts` with the key from Settings, which the owner can see and switch off.
- Limit: Studio's own pages and internal API need no key on this computer, so a program running as the same user could still go through them.

## Request Origin and Host Checks

`request_origin_middleware` in `app/api/web.py` applies to every HTTP request, including the mounted external TTS API. The TTS Server app has its own copy of the same middleware built from the shared helpers in `app/core/request_origin.py`.

| Condition | Result |
|-----------|--------|
| `Host` hostname is not loopback (`localhost`, a name ending `.localhost`, `127.0.0.1`, `::1`), an IP literal, this machine's own short name, `.local` name or fully qualified name, an entry in the `allowed_hosts` setting (saved through `POST /api/settings`), or an entry in the `AUDIOBOOK_STUDIO_ALLOWED_HOSTS` environment variable. Any other name is refused | 400 with a JSON `detail`, on every method |
| Method is POST, PUT, PATCH or DELETE and `Sec-Fetch-Site` is `cross-site` | 403 with a JSON `detail` |
| Method is POST, PUT, PATCH or DELETE and `Sec-Fetch-Site` is `same-origin` | Passes the cross-site check (the Host check above still applies) |
| Method is POST, PUT, PATCH or DELETE and `Origin` is present and its host:port differs from the `Host` header (including `Origin: null`) | 403 with a JSON `detail` |
| No `Origin` header | Passes the origin check: non-browser clients (CLI tools, the external TTS API) send none |

### Invariants

- MUST run before `lan_protection_middleware`.
- MUST NOT widen or narrow the WebSocket Origin check or the LAN gate; both keep their own behavior.
- The Host check MUST keep access by LAN IP working (any IP literal passes).
- `testserver` is accepted as a Host only when `APP_TEST_MODE=1`.
- `/ws` applies the Host check before accepting; its Origin check is the S6 check below, which compares hostnames only (a page on another local port passes).
- A refused Host on a navigation returns an HTML page; every other refusal is JSON.

## LAN Binding Protection

`lan_protection_middleware` in `app/api/web.py` guards the external TTS API and every write against unintended LAN exposure. The socket may still bind `0.0.0.0` (so the UI and read endpoints remain reachable from other machines); protection is enforced per-request at the application layer, not by changing the bind host.

Every mutating request (POST/PUT/PATCH/DELETE), on any route, needs the operator's LAN opt-in when it comes from another machine. The gate is by method, not by a route list, so a new write route is covered without anyone adding it. GET/read traffic is never gated outside the external TTS API.

| Setting | Behavior |
|---------|----------|
| `lan_binding_enabled` = `False` (default) | Non-loopback clients are rejected (403) on the external TTS API (all methods) AND on every mutating request. Reads/UI remain reachable. |
| `lan_binding_enabled` = `True` | LAN clients permitted to reach the external TTS API and to make writes. |

### Invariants

- MUST check `lan_binding_enabled` at request time (not cached at startup).
- MUST gate the external TTS gateway sub-app (all methods) and every mutating request; MUST NOT gate read (GET) traffic (so a LAN operator can still browse).
- Loopback clients (`127.0.0.1`, `localhost`, `::1`, `::ffff:127.0.0.1`, `testclient`; `is_loopback_client` in `app/core/request_origin.py`) are never gated.
- Default MUST be `False` (closed by default; user opts in to LAN exposure).
- `lan_binding_enabled` MUST stay changeable only from a loopback client: `POST /api/settings` refuses the key from any other client with 403, whatever its current value.

---

## Deserialization Safety (S13)

Voice bundles are untrusted input (a `.voice.zip`/`.asvoice` a user may receive and import), and `import_voice_bundle` (`app/domain/voices/bundles.py`) writes their `latent.pth` payload to disk. `latent.pth` is a pickle; loading it with `torch.load(..., weights_only=False)` unpickles arbitrary objects and executes any `__reduce__` payload — an RCE the first time the imported voice is synthesized.

### Invariants

- Any `torch.load` of a `.pth`/`.bin` that could originate from an imported bundle, an API-supplied ref, or any non-self-produced source MUST pass `weights_only=True` (or use `safetensors`). `weights_only=False` is prohibited on those paths.
- XTTS latent payloads are dicts of tensors (`gpt_cond_latent`, `speaker_embedding`) plus an optional `profile_fingerprint` string — all supported by `weights_only=True`, so the safe loader does not break legitimate bundles.
- API-supplied `voice_ref` values MUST NOT carry a `.pth` extension (the engine resolves latent files internally; a caller never needs to name one).
- **Future:** migrate the on-disk latent format to `safetensors` (structurally incapable of code execution) under a versioned voice-bundle contract bump. Tracked as a follow-up; `weights_only=True` is the interim guarantee.

## CodeQL Compliance

CodeQL scanning is run by GitHub's default setup (repository settings), not by a workflow file; `.github/codeql-advanced.yml.template` is an inactive template. The shape described in this spec — `safe_join` / `secure_join_flat` / `find_secure_file` barriers, `hmac.compare_digest`, fixed-literal error messages — MUST be preserved to keep CodeQL clean. Deviating from recognized barrier patterns will produce `py/path-injection` findings.
