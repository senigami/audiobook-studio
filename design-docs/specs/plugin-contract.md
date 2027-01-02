# Plugin Contract

```
spec_version: 1.34.3
updated: 2027-01-02
status: active
sources:
  - app/engines/voice/sdk.py
  - studio_plugin_sdk/engine.py
  - studio_plugin_sdk/types.py
  - app/tts_server/plugin_loader.py
  - app/tts_server/plugin_manifest.py
  - app/tts_server/server.py
  - app/tts_server/stock_voices.py
  - app/tts_server/account_usage.py
  - studio_plugin_sdk/errors.py
  - app/engines/registry.py
  - app/engines/engine_ids.py
  - app/version.py
  - app/tts_server/settings_store.py
  - studio_plugin_sdk/testing.py
  - studio_plugin_sdk/__init__.py
  - studio_plugin_sdk/engine_adapter.py
  - studio_plugin_sdk/context.py
  - tts_engines/tts_xtts/plugin/core/plugin_storage.py
  - studio_plugin_sdk/text.py
  - scripts/validate_plugin_manifests.py
  - tts_engines/tts_xtts/manifest.json
  - tts_engines/tts_xtts/plugin/core/implementation.py
  - tts_engines/tts_xtts/plugin/server/engine.py
  - tts_engines/tts_mixed/manifest.json
```

> **TL;DR:** Every TTS plugin is a folder with a `manifest.json` and a class implementing `StudioTTSEngine`; Studio treats the manifest as the source of truth for discovery, capabilities, resource requirements, and chunk limits.

## Changelog

| Version | Date       | Change                 |
|---------|------------|------------------------|
| 1.34.3 | 2027-01-02 | **A requirement's version range blocks an update, not a load.** An installed version outside the range is logged at load and the engine stays ready. |
| 1.34.2 | 2027-01-02 | **A plugin update skips the package check for `dependency_check: "external"`**, as the loader does, so such an engine is no longer refused for packages that belong to its own environment. |
| 1.34.1 | 2027-01-02 | **A failed `account_usage` lookup logs only the exception type, HTTP status and correlation id**, never the engine's text or a traceback. |
| 1.34.0 | 2027-01-01 | **SDK 1.9: `AccountUsage.period_starts_at` (#806).** Optional Unix time the current allowance period began, so the host can show where today falls between it and `resets_at`. An engine sets it only from a period length its service states, never a guess. The TTS Server drops it unless `resets_at` is present and later. Additive, answer `version` stays 1: an engine that leaves it out is unaffected; a plugin that sets it declares `sdk_version` `"1.9"` and `min_studio` of the first Studio that ships it (2.1.0). |
| 1.33.0 | 2027-01-01 | **SDK 1.8: optional account usage, and a typed "allowance used up" failure (#806).** (1) An engine that can say how much of its account's allowance is spent declares the `account_usage` feature and implements `account_usage(settings) -> AccountUsage \| None` (default on the ABC: `None`). `AccountUsage` (`studio_plugin_sdk.types`) is `{used, limit, unit, resets_at, plan, fetched_at, version}` with `version` = `ACCOUNT_USAGE_VERSION` = 1; a plain dict of the same keys is accepted. The TTS Server validates the answer before it leaves (`app/tts_server/account_usage.py`): `used` and `limit` are finite, non-negative numbers (`limit` may be null for "no cap"), `unit` matches `^[a-z][a-z ]{0,23}$`, `plan` keeps letters, digits, space and `-_.` up to 40 characters, `resets_at` and `fetched_at` are Unix seconds or dropped (the server fills `fetched_at`), unknown keys are dropped, and any other version or shape is a failed lookup. The method is only called from `GET /engines/{id}/usage`, which a person triggers; nothing polls. (2) `studio_plugin_sdk.errors.AllowanceExhaustedError`: an engine puts it in `TTSResult.exception` when the account has nothing left, and `/synthesize` and `/preview` answer with the new code `quota_exceeded` and a fixed sentence (security.md 1.10.0). Additive: an engine that does neither is unaffected, and `sdk_version` values up to `"1.8"` load. Tests: `tests/tts_server/test_account_usage.py`, `tests/tts_server/test_synthesize_error_detail.py`. |
| 1.32.0 | 2027-01-01 | **`logo` paths are checked at load (#484).** The optional `logo` object (`svg`, `png`) is what the Engines page shows as the engine's icon; it was never validated. Now `logo` must be an object with only those two keys, and each value a relative, forward-slash path to a file of that type inside the plugin's `assets/` folder (no `..`, no empty part, no leading `/`): anything else is a `PluginLoadError` naming the key. The engine list skips a logo that fails the same check, so one refused plugin (listed as `invalid_config`) can no longer break `GET /engines`; before, a `logo` that was a string raised there. No version field moves: the field and its shape are unchanged. An engine's icon is a file committed in its own repository and is never fetched from a vendor's site. Tests: `tests/engines/test_manifest_logo.py`. |
| 1.31.0 | 2027-01-01 | **`ctx.run_voice_job` is removed in SDK 1.7 (#752).** It passed `job.extra` (a dict) to a handler that reads job attributes, so it failed for every caller, and no task reached it: its one caller was the `tts_xtts` `voice_job_dispatch_adapter`, registered for the `voice_build`, `voice_test` and `voice_task` kinds that no task produces. The method, its fake in `studio_plugin_sdk.testing`, the XTTS adapter and those three `kind_handlers` entries are gone. `JobSpec` and `JobResult` stay. The XTTS plugin version does not move, so its passed check is kept. Test: `tests/engines/test_sdk_voice_job_removed.py`. |
| 1.30.0 | 2027-01-01 | **SDK 1.7: the engine test audio lives in plugin data (#647).** `StudioTTSEngine.test_output_path()` returns `plugin_data/<engine_id>/test_output.wav` (the id comes from the plugin's `manifest.json`; the folder is resolved by the host through `ctx.get_plugin_data_dir`, so it has the same containment). The shared `run_test` writes there and no longer creates or writes `assets/`; an engine with its own `run_test` passes `self.test_output_path()` as `output_path` and declares `"sdk_version": "1.7"`. With no Studio host (an engine repo's own tests) the path is `STUDIO_PLUGIN_DATA_DIR` when set, else a new temporary folder. Studio reads the audio from plugin data first and, only when it has none, from `assets/test_output.wav` in the plugin folder, so an engine still on SDK 1.6 or older (ElevenLabs and Voxtral until their pins move) keeps its Play button. The template and guide use the new path. Tests: `tests/engines/test_engine_test_audio_location.py` (revert-checked). |
| 1.29.0 | 2026-12-30 | **Optional `resource.download_mb`.** Additive and information only, so no manifest or SDK version moves: a plugin that declares it loads unchanged on an older Studio, which ignores it, and nothing a plugin calls is new. |
| 1.28.1 | 2026-12-30 | Corrections to the StudioPluginContext table: the bridge error type, forced job writes, and `update_queue_row` and `update_queue_item` defaults. |
| 1.28.0 | 2026-12-30 | New "StudioPluginContext" section: every context method, written from `context.py`. |
| 1.27.0 | 2026-12-29 | `cue_support` adds `values`, `labels` and `default`, so a voice that saves its own value can be judged; `cue_unsupported` accepts `intensity`. New `GET /api/engines/{id}/busy`. |
| 1.26.0 | 2026-12-29 | Optional `behavior.cue_unsupported`; an engine already on may change a setting while unverified (turning one on still needs a passed check). |
| 1.25.0 | 2026-12-29 | New optional `behavior.cue_models` and the engine detail field `cue_support`. |
| 1.24.3 | 2026-12-29 | Correction: `run_test` takes the engine's saved settings (`settings`) and writes `assets/test_output.wav`, which the Engines page plays. The template implements it and imports only `studio_plugin_sdk`, so a copy passes **Verify** (#190). No contract change. |
| 1.24.2 | 2026-12-29 | The loader now rejects a manifest whose `text_split_target` exceeds `text_chunk_limit`, or where either is not a whole number of 1 or more. The rule was already written here but not checked (#660). |
| 1.24.1 | 2026-12-27 | Corrections: the four version fields are listed as required; SDK source paths; `SDK_VERSION` is 1.6. |
| 1.24.0  | 2026-12-25 | **SDK 1.6: `STUDIO_PLUGIN_DATA_DIR` is real, and XTTS keeps its model and latent cache in plugin data (#648).** (1) Doc 02 section 4.5 said the TTS Server exports `STUDIO_PLUGIN_DATA_DIR` to the engine subprocess, but nothing set it. Engines run inside the TTS Server process and launch their own children, so there is no single server-owned spawn to put it on; the host now offers the seam instead: `ctx.subprocess_env(base=None)` returns a copy of `base` (default `os.environ`) with `STUDIO_PLUGIN_DATA_DIR` set to that engine's `plugin_data/<engine_id>/` (created), built with `settings_store.plugin_data_dir`, which validates the id (a single safe name, so it cannot leave the root) and joins without resolving symlinks, so `plugin_data/xtts` may be a link to another drive. An engine that spawns a child passes it as `env=`. `ctx.get_plugin_data_dir` uses the same function. Additive, so `SDK_VERSION` is `"1.6"` and a plugin that calls it declares `"sdk_version": "1.6"` (`tts_xtts` does). (2) Section 4.5 stays the only allowed write location. XTTS no longer writes `~/.cache/audiobook-studio/voices/` (speaker latents for reference audio with no voice profile now go to `plugin_data/xtts/latent_cache/`; a cache, nothing migrates) and no longer lets coqui download to its per-user default: the subprocess sets `TTS_HOME=<plugin_data>/models` before coqui loads, so the 2 GB model lands in `plugin_data/xtts/models/tts/`. (3) One-time move: when the model is missing there and coqui's old default (`get_user_data_dir("tts")`: `TTS_HOME`, then `XDG_DATA_HOME`, then `~/Library/Application Support` on macOS, `%LOCALAPPDATA%` on Windows, `~/.local/share` elsewhere) holds `tts_models--multilingual--multi-dataset--xtts_v2`, only that folder moves (a same-volume rename, or a copy to a temp name inside the new folder, validated, renamed, then the old copy deleted). Other models in the old folder are never touched, and a failed move deletes nothing and lets coqui download as usual. A model counts as present only when `config.json`, `model.pth`, `vocab.json` and `hash.md5` all exist and are non-empty (`hash.md5` because coqui downloads again without it). Two processes starting together take a lock file in the new folder, so one waits for the other's move. (4) **Removing the engine does not delete plugin data:** `DELETE /engines/{id}` removes the plugin folder and `last_test.json` only, so `plugin_data/xtts/` (model included) stays until the user deletes it (engines-and-plugins 1.18.0). Pinned by `tts_engines/tts_xtts/tests/test_plugin_data_storage.py` and `tests/tts_server/test_plugin_data_env.py`. |
| 1.23.0  | 2026-12-24 | **SDK 1.5: `VoiceEngineAdapter` drops `validate_environment` and `build_voice_asset` (plan 06 PL-5, owner decision in Repo Hub item-96).** The Protocol now requires seven methods. No engine implemented either one (every adapter raised `NotImplementedError`) and the host never called them: readiness comes from `describe_health()`, and no engine builds voice assets through its adapter. The raising stubs are gone from the bundled `XttsVoiceEngine` and from the host's `BaseVoiceEngine`; `tts_mixed` has no app adapter. **Why minor, not major:** removing a required member only loosens the check. `isinstance` against a `runtime_checkable` Protocol tests that the required methods are present, so an adapter written for SDK 1.4 or earlier that still defines the two keeps satisfying it, and nothing calls the extra methods. `sdk_version` 1.0 to 1.4 manifests keep loading under the same-major, at-or-below-minor rule, so the extracted engines at their registry pins (`studio-tts-elevenlabs` declares 1.0, `studio-tts-voxtral` 1.4) load and verify unchanged. An engine that deletes the two methods should test against SDK 1.5 or later, since an older SDK's Protocol still lists them. `contract_version` (the manifest and `StudioTTSEngine` contract) is untouched and stays `"1.0"`. Pinned by `tests/engines/test_sdk_engine_adapter.py` (a seven-method stand-in and a nine-method legacy stand-in both satisfy the Protocol) and `tests/engines/test_manifest_sdk_version_check.py` (every 1.0 to 1.4 declaration loads). |
| 1.22.0  | 2026-12-24 | **Optional `model_warm()` hook, now documented and shown (#586).** Additive, no version field moves. An engine MAY define `model_warm() -> bool`: true when its model is already loaded in memory. It is not on the ABC. The TTS Server already read it for `/health` (the load-aware ETA); `/engines` and `/engines/{id}` now carry it as `model_warm` (`null` when the engine has no hook or the hook raises), and the Engines page uses it to say a verification will start with a model load. XTTS answers from its warm worker pool. Tests: `tests/engines/test_tts_server_health.py`. |
| 1.21.0  | 2026-12-23 | **Optional `x-ui.links` in a settings schema (senigami/studio-tts-voxtral#1).** Additive, no version field moves: a schema's top-level `x-ui` MAY carry `links`, a list of `{label, url}`, shown on the Engines page as buttons beside the `help_url` button, each opening in a new tab. An item without a non-empty string `label` or with a URL that is not `http(s)` is dropped. `help_url` now gets the same `http(s)` check. Lets Voxtral add "Open Mistral console" next to its key instructions. See §Settings schema — panel links. Test: `EngineMetadataPanel.test.tsx`. |
| 1.20.0  | 2026-12-23 | **A finishing attempt no longer clears a user cancel that a running retry still needs (#462).** When an attempt of a task finished, `POST /synthesize` cleared the whole-task cancel marker as well as its own, so a timed-out attempt that finished after a user cancel let the running retry keep rendering. The server now counts the live attempts of each task id: a finishing attempt clears its own marker, and the whole-task marker only when it was the last live attempt of that task. `tests/tts_server/test_attempt_scoped_cancel.py::test_user_cancel_survives_a_late_finishing_attempt` (R1 revert-checked). |
| 1.19.0  | 2026-12-21 | **`ctx.get_plugin_data_dir(engine_id)` validates the id.** A plugin could pass `../x` and create a directory outside `plugin_data/`; the id now goes through `validate_engine_id` (`ENGINE_ID_RE`) and raises `ValueError` first, so a plugin writes only under `plugin_data/<engine_id>/`. `tests/engines/test_plugin_data_containment.py` pins it with the settings-store containment. The template (`docs/plugin-sdk/plugin-template/`) is covered by `tests/engines/test_plugin_template_lifecycle.py`: it installs, synthesizes, and is absent from production discovery. |
| 1.18.0  | 2026-12-21 | **Cancel is scoped to one attempt (issue #393).** `POST /synthesize` accepts an optional `attempt_id`; `POST /tasks/{task_id}/cancel` accepts an optional JSON body `{"attempt_id": ...}`. The server keys its cancel marker by (task id, attempt id): a cancel with an attempt id cancels only that attempt, a cancel with none cancels every attempt of the task (the user-cancel path, unchanged). `TtsClient.synthesize` generates a fresh attempt id per call when a task id is given, and on a client timeout it cancels that attempt on the server, so a retry with the same task id renders instead of being cancelled by the stale marker. Both fields are optional, so older callers and plugins are unaffected; plugins still only see `req.cancel_check()`. |
| 1.17.0  | 2026-12-21 | **Studio enforces the contract in one place (Release H).** (1) `min_studio` is checked by `_validate_manifest`: a manifest that needs a newer Studio than `app.version.STUDIO_VERSION` is refused with a `PluginLoadError` naming both versions; the field stays optional and accepts numeric `MAJOR[.MINOR[.PATCH]]` only (pre-release suffixes such as `-beta` are refused). (2) One engine-id rule, `app/engines/engine_ids.py`: `ENGINE_ID_RE = ^[a-z][a-z0-9]{1,14}$`, folder rule `^tts_[a-z][a-z0-9]{1,14}$`. The zip import and preview paths used `[a-z0-9_]` and installed an id the loader then skipped; they now share the rule, and also run the full `_validate_manifest` (all four version fields, `min_studio`, id) before anything is extracted. (3) Built-in status is Studio's, not the manifest's: `engine_ids.BUILT_IN_ENGINE_IDS = {"mixed"}` feeds health, the uninstall guard, the registry and the bridge; a manifest that declares `built_in` for another id is loaded as not built-in with a warning. (4) pip entry-point discovery (`studio.tts` group) is removed; plugins are folders. (5) `studio_plugin_sdk.testing.FakeStudioPluginContext` is a no-`app.*` test double for `StudioPluginContext` (see the plugin guide, "Test without Studio"). (6) `POST /plugins/refresh` loads only folders added since the last scan and unloads only removed ones; a plugin that stays loaded is never shut down or re-instantiated, so a folder changed in place is not reloaded (restart the TTS Server, or reinstall through the Engines page, which reloads) (still refused with 409 while a synthesis runs). (7) Engine `settings.json`/`state.json` are written atomically (temp file plus `os.replace` under a lock), a corrupt file is copied to `.bak` and logged as an error before defaults are used, and `settings.json` is mode 0600. (8) The TTS Server announces `READY` from the ASGI lifespan, uvicorn's graceful-shutdown deadline is shorter than the watchdog's SIGTERM grace, and the watchdog never leaves a child running after `stop()`. |
| 1.16.0  | 2026-12-17 | **Voxtral and ElevenLabs are separate repos (#407); no contract field changes.** The engines that used SDK 1.4's `ctx.get_setting` and the extended `generate_via_bridge` now live in `senigami/studio-tts-voxtral` and `senigami/studio-tts-elevenlabs`, and the host tests that pinned them (`tests/engines/test_sdk_voxtral_capabilities.py`) use temporary plugin folders instead of the removed in-tree ones. The zero-`app.*` import gates travel with each engine. |
| 1.15.0  | 2026-12-17 | **SDK 1.4 (#204, #407): two additive context capabilities, and `tts_voxtral` joins the zero-import rule.** (1) `ctx.get_setting(name, default=None) -> Any`: a read of one host setting by name, limited to the calling plugin's own names (its settings-schema properties, its manifest `setting_aliases` keys and `required_settings` names) plus the non-secret `enabled_plugins`; any other name, such as another plugin's API key, returns `default` and never raises. Values are deep copies. Voxtral reads `mistral_api_key`, `voxtral_model` and `enabled_plugins`; there is deliberately no accessor for the whole settings dict. (2) `ctx.generate_via_bridge(...)` gains optional `voice_profile_dir`, `voice_asset_id`, `reference_sample` and `model`, forwarded to the host bridge helper, which already accepted them; before 1.4 the wrapper dropped them, so a cloud engine with a stored voice id or a reference clip could not use the context. `SDK_VERSION` is `"1.4"`. A plugin that calls either needs `"sdk_version": "1.4"` in its manifest, so an older host refuses it by the 1.9.0 rule; `tts_voxtral` declares it. Existing manifests at `"1.0"` stay valid. (3) `tts_voxtral` has zero `app.*` imports at any scope in every file of its folder, tests and conftest included (gate: `tests/test_voxtral_liftability.py`, the same shape as `tts_elevenlabs`'s; the old `test_s5_import_cleanliness.py`, which walked module scope only, is gone). Its adapter satisfies `VoiceEngineAdapter` structurally and no longer subclasses the host's `BaseVoiceEngine`. Chapter reads that were raw SQL in the handler (chapter text, per-segment profile check) now use `ctx.get_chapter_segments`, which also resets stale `processing` segments as it does for every other caller. (4) Both engine folders are valid standalone repo roots (README with install-from-Studio steps, LICENSE, .gitignore, pyproject, manifest `distribution` pointing at `senigami/studio-tts-<name>`); their tests run from the folder alone given the SDK on `STUDIO_SDK_PATH`, with no Studio host and no `app` package. |
| 1.14.0  | 2026-12-17 | **Optional `stock_voices` feature and `list_voices(settings)` method (additive, no version field moves).** An engine that offers a list of ready-made voices declares `"stock_voices"` in `behavior.features` and implements `list_voices(self, settings: dict) -> list[dict]`, each item `{id, name, labels, preview_url, category}` (`id` required, the rest optional). The TTS Server exposes it as `GET /engines/{id}/voices` (404 when the feature or the method is absent; 502 with a fixed message and a correlation id when the engine raises, the engine's text only logged). The method is NOT on the `StudioTTSEngine` ABC and the SDK is unchanged (SDK_VERSION stays), so no `sdk_version` or `contract_version` bump: it is the same class of change as the `segment_orchestration` and `delegation_only` flags (1.6.0, 1.12.0), detected by the manifest flag plus the method's presence, and the plugin loader signature-checks `list_voices(settings)` when present. The app route is `GET /api/engines/{id}/voices` (cached about a minute per engine, dropped when that engine's settings are saved; `?refresh=true` skips the cache). Voice Lab shows its voice picker only for engines declaring the flag (voice-bundles.md §11.3). New bundled engine `tts_elevenlabs` (cloud, `elevenlabs_api_key`, no `standard_rendering`/`worker_logic`: declaring `standard_rendering` would hand its chapters to another plugin's handler); its app adapter satisfies `VoiceEngineAdapter` structurally and imports nothing from `app.*`. The `secret` marker (Settings schema section) is used by its key field. |
| 1.13.1  | 2026-10-03 | **Documentation clarification (#251), no schema change:** `resource.vram_mb` is the engine's declared per-worker memory footprint and is also read by the host's save-time parallel-cap safety check; when no VRAM is measurable the host charges it against system RAM. A local or heavy engine (`resource.gpu`, `resource.cpu_heavy`, or `local: true`) MUST declare `vram_mb` above 0 or the host cannot bound its parallel renders; a footprint of 0 means "no memory limit". A guard test (`tests/engines/test_manifest_resource_footprint.py`) enforces this for the shipped manifests. A dedicated `ram_mb` field is a deferred follow-up. |
| 1.13.0  | 2026-10-03 | **SDK 1.3 (#255): optional `TTSResult.exception`.** Additive: an engine that catches its own exception and returns `ok=False` MAY also set `exception` to it. The TTS Server uses its TYPE to pick the `/synthesize` failure code (`timeout`, `engine_unavailable`, `invalid_request`, `synthesis_failed`, see security.md 1.4.4) and logs its traceback under the response's correlation id; it is never sent to a client. Absent keeps prior behavior (`synthesis_failed`). `tts_xtts` sets it. Shipped manifests stay valid (derived `sdk_version` rule, 1.9.0). |
| 1.12.0  | 2026-08-26 | **New optional `behavior.features` flag: `delegation_only`.** Additive, same class of change as `segment_orchestration`/`cps_eta` (see 1.6.0). Marks an engine that dispatches every segment to a real sub-engine and does no synthesis itself — today, only `tts_mixed`. Frontend's per-engine concurrency-cap control (`EngineCard.tsx`) previously gated on `segment_orchestration` to hide itself for delegation-only engines, but that flag actually means "this engine's chapters use Studio's chunk-group fan-out with resumable recovery" (`app/engines/behavior.py`), which `tts_xtts` also declares despite being a real synthesizer with genuine, capped per-engine concurrency. The conflation hid the control for XTTS entirely — the one engine an operator would most want to tune — leaving it visible only for Voxtral, whose manifest caps it at 1 anyway. `tts_mixed/manifest.json` now also declares `delegation_only`; `EngineCard.tsx` gates on that instead. Also fixed in the same change: the control's own description text claimed "takes effect on next app restart", stale since 1.12.0 of `queue-jobs.md` (task 014, 2026-07-11) made both `tts_parallel_cap` and `tts_engine_caps` live, re-resolved fresh on every admission attempt. |
| 1.11.0  | 2026-08-24 | **Issue #200 Stage C: `tts_xtts` reaches zero `app.*` imports in shipped plugin code, and the gate has no exemptions left. SDK 1.2.** The v1.10.0 entry's `_STAGE_C_EXEMPT` (`app_adapter.py`'s guarded `from app.studio_plugin_sdk import BaseVoiceEngine, ...`) is deleted along with its companion test, because the reason for it is gone. Four changes, all additive to the SDK: (1) **The engine bridge error tree moved into `studio_plugin_sdk/engine_errors.py`.** All six classes (`EngineBridgeError`, `EngineRequestError`, `EngineUnavailableError`, `EngineNotReadyError`, `EngineExecutionError`, `EngineOutputRejectedError`) were stdlib-only with no imports at all, so they moved verbatim; `app/engines/errors.py` is now a re-export shim with identical object identity. The whole tree moves as ONE unit and `EngineBridgeError` keeps rooting at `RuntimeError`, deliberately NOT at the SDK's own `StudioException`: seven live `except EngineBridgeError` sites in the host plus the `tts_mixed` and `tts_voxtral` handlers depend on that single root, and re-parenting any class silently stops those clauses matching without raising anything. Verified by mutation, not by reasoning: with `EngineExecutionError` re-parented under `StudioException`, the entire engine and plugin suite (768 tests) still passed. `tests/engines/test_engine_error_hierarchy.py` now pins every direct parent by name against hand-written literals and asserts every class is caught by both `except EngineBridgeError` and `except RuntimeError`. (2) **`ResourceProfile`, `EngineManifestModel` and `EngineHealthModel` moved into `studio_plugin_sdk/engine_models.py`**, frozen dataclasses over stdlib only; `app/engines/models.py` re-exports them and keeps `EngineRegistrationModel`, which pairs a manifest with a resolved engine object and flattens both for `/api/engines`. That is host orchestration glue, not plugin contract, and it stays app-side. (3) **New `studio_plugin_sdk.VoiceEngineAdapter`, a `runtime_checkable` Protocol** over the nine app-adapter methods, plus the four PL-3 request helpers (`normalize_output_format`, `resolve_output_path`, `resolve_on_output`, `resolve_cancel_check`) published as module-level SDK functions. (4) **`BaseVoiceEngine` did NOT move and is still not exported by the SDK** (`test_sdk_module_identity.py::test_base_voice_engine_stays_in_app` stands, now with the reasoning recorded on it). Publishing it would ship nine `NotImplementedError` stubs and four concrete method bodies into the contract and put a second engine base class next to `StudioTTSEngine`. It keeps working for anything still using it, and now BINDS the SDK's four helper functions with `staticmethod` rather than holding a second copy, so `self.normalize_output_format(...)` and `studio_plugin_sdk.normalize_output_format(...)` cannot drift. `XttsVoiceEngine` subclasses nothing and declares all nine methods itself, including the three (`validate_environment`, `current_settings`, `build_voice_asset`) it used to inherit, with the behavior the base gave them. **SDK 1.1 to 1.2:** additive surface plus relocations behind re-exports, nothing removed or reshaped, so shipped manifests stay at `"sdk_version": "1.0"` and remain valid under the derived rule from 1.9.0. **Not done here, flagged:** `tts_voxtral` still has the identical guarded import and is untouched; `tts_engines/tts_xtts/tests/conftest.py` still has four `app.*` imports, which the gate does not cover, and `studio_plugin_sdk/context.py` still has ~30 function-body `app.*` imports, so the SDK an extracted plugin depends on is itself host-coupled at call time. |
| 1.10.0  | 2026-08-24 | **Issue #200 Stage B: `tts_xtts/plugin/studio/` reaches zero `app.*` imports, and the gate that proves it is live.** The 31 function-body `app.*` imports the v1.9.0 entry counted are gone from `adapter.py`, `bake.py`, `segments.py`, `standard_handler.py`, and `app_adapter.py`. Every one of them sat inside a module-level alias function; the alias NAMES are unchanged (tests patch them as module attributes), only what they resolve to changed, from `app.*` to the SDK context. `test_studio_zero_app_imports_at_any_scope` is no longer `xfail` and now fails on any new `app.*` import at any scope. One exemption remains, named in `_STAGE_C_EXEMPT` and keyed on (file, module) so it cannot cover anything else: `app_adapter.py`'s guarded `from app.studio_plugin_sdk import BaseVoiceEngine, ...`. Removing that needs a plugin-facing registration contract in the SDK rather than a re-export of the app-side base class, which is Stage C. A companion test fails if the exemption ever outlives the import it names. Two SDK gaps the migration exposed, fixed in the SDK rather than absorbed at the call site: (1) **`ctx.wav_to_mp3` now takes `on_output` and `cancel_check` and returns `int`** (was: dropped both, returned `None`). The wrapped `app.engines.audio_ops.wav_to_mp3` has always accepted both and returned the ffmpeg exit code, so a plugin swapping a direct import for the ctx method silently lost cancellation in a render path and could no longer tell a failed transcode from a good one. (2) **`ctx.get_chapter_dir` gains an optional `project_id`.** It previously took only `chapter_id` and re-derived the project from the DB; a caller already holding a project id now passes it, skipping the read and keeping its own id authoritative. Both are additive, so shipped manifests stay at `sdk_version: "1.0"` and SDK stays at 1.1. **Shape traps for anyone migrating another plugin the same way, all three found here:** `ctx.get_speaker_wavs` returns a **split `list[str]`**, while the render path downstream still parses the legacy comma-joined **string** (`str(sw).split(",", 1)[0]`) - `adapter._get_speaker_wavs` and `app_adapter.select_voice` re-join before returning; `ctx.get_chapter_dir` / `ctx.get_voices_dir` / `ctx.get_voice_profile_dir` return **`str`**, not `Path`; and `ctx.update_queue_item` forwards every field explicitly by keyword, so a test asserting the old positional `(job_id, status)` call shape must be updated even though the values are identical. |
| 1.9.0   | 2026-08-24 | **SDK 1.1 (issue #200): two new capabilities, one corrected return type, one new load-time check, and a reversal of v1.3.0's import tolerance.** (1) `ctx.get_lexicon(project_id) -> list[dict]` added to the §3.3 Text Preparation group: a scoped read of the project's pronunciation-substitution entries, shaped like the existing `ctx.get_chapter_segments` (plain dicts, never a DB handle). (2) `apply_lexicon(text, entries) -> str` MOVED into the SDK as `studio_plugin_sdk/text.py`, a stdlib-only pure utility matching the `audio.py` / `proc.py` shape; it depended only on `re`, so it is a mechanism rather than a host-policy wrapper. `app/utils/text/lexicon.py` is now a re-export shim and Studio's own caller (`app/orchestration/tasks/synthesis.py`) imports from the SDK, so there is one implementation reached by two paths. (3) **Corrected return type (breaking for any caller relying on the old shape, of which there were none in production):** `ctx.split_long_sentences(text, char_limit)` now returns `str`, not `list[str]`. The wrapped `safe_split_long_sentences` has always returned a string; the SDK wrapped it as `[result]`, so a plugin swapping its local alias for the ctx method would have fed a list into a synthesis script. (4) **New load-time check:** the manifest's declared `sdk_version` is now validated against the installed `studio_plugin_sdk.SDK_VERSION` (same major, at or below its minor), replacing the hardcoded `{"1.0"}` entry in `_SUPPORTED_VERSION_FIELDS`. Nothing previously compared the two, so the field was decorative and would have gone stale on the first bump; the rule is now derived from the package and cannot drift. Mismatch raises `PluginLoadError` naming both the declared and the installed version. `scripts/validate_plugin_manifests.py` applies the same derived rule. The other three version fields keep their `{"1.0"}` allow-lists. Shipped manifests stay at `"sdk_version": "1.0"` and remain valid. `app/studio_plugin_sdk/__init__.py` re-exports `SDK_VERSION` instead of declaring its own literal. (5) **Reversal of v1.3.0 note (6).** That entry tolerated function-body `app.*` imports in bake/segments/standard_handler because tests monkeypatch those targets, resolving "with S9 dispatcher integration". Owner decision 2026-08-24: the tolerance is withdrawn, ahead of that trigger, because `tts_xtts` cannot be extracted into its own public repo (issue #189) while it reaches into `app.*`, and the first published plugin is the example third-party authors copy. The rule for in-tree plugins is now the same as for standalone ones: zero `app.*` imports at any scope. A new xfail(strict) gate in `tts_engines/tts_xtts/tests/test_s4_import_cleanliness.py` walks the full AST and currently reports **31** such imports across `adapter.py`, `bake.py`, `segments.py`, `app_adapter.py`, and `standard_handler.py`; issue #200 Stage B removes them and the gate turns green. `tts_mixed` keeps its `built_in: true` exemption. |
| 1.8.0   | 2026-07-17 | **BUG 1 fix: optional top-level `dependency_check: "external"` manifest field** (see §Optional `dependency_check` field). Additive — absent preserves prior "bundled" behavior (`requirements.txt` checked against the server venv). `tts_xtts/manifest.json` now declares it, since its inference deps (torch, coqui-tts, transformers, ...) are installed only into the separate `~/xtts-env` by `run.sh`, never the server venv — the prior unconditional check permanently reported xtts `needs_setup` on any install where the server venv doesn't happen to carry those deps. `tts_xtts`'s `check_env()` (`plugin/server/engine.py`) no longer does an in-process `import TTS` (checks the wrong interpreter); it now calls the plugin's new `xtts_env_ready()` (`plugin/core/implementation.py`), a filesystem-only check of the external env (no import, no subprocess — cheap enough for the 5s heartbeat and every `/synthesize` call). `POST /engines/{id}/install` (`app/tts_server/server.py`) now refuses (400) for `dependency_check: "external"` engines rather than pip-installing their deps into the server venv. Readiness is keyed off the `coqui_tts-*.dist-info` completion marker (not the bare `TTS` package dir, which pip populates before an install finishes — avoids ready/not-ready flapping mid-install) and scans every candidate `site-packages` dir under the env root (not just the first by sort order, which could pick a stale `lib/pythonX.Y` left behind by a Python upgrade). Known limitation documented in-spec: the opt-out is all-or-nothing across the whole `requirements.txt`, including any genuinely server-side base packages a plugin author mixes into the same file. |
| 1.7.0   | 2026-07-16 | **Optional `distribution` manifest block (plan 05 §1.2, repo-ready plugin folders).** Manifests MAY declare a top-level `distribution` object (`host`, `base_url`, `repo`, `git_url`, `topic`, `pin_ref`, `official`) pointing at the plugin's standalone GitHub repo. Shape-validated when present by `_validate_manifest` (dict; string fields typed; `pin_ref` string-or-null; `official` boolean); no field required, block optional — additive, no manifest version bump. In-tree `tts_xtts`/`tts_voxtral` manifests now carry final-shape blocks matching `app/engines/official_registry.py` repo URLs (placeholder `audiobook-studio/*` repos). Standalone-repo plugins never set `built_in`. Also: `tts_voxtral` manifest `license` corrected `"Commercial API"` → `"MIT"` (plugin code license; API usage stays under Mistral's terms). |
| 1.6.0   | 2026-07-16 | **W-PERF safe-foundation: optional export-layer capability fields.** New optional `behavior` sub-fields `export_format` (enum: `ssml_w3c`/`ssml_azure`/`elevenlabs_text`/`ssml_polly`/`plain_text`), `supports_per_span_voice`, `supports_emotion_style`, `supports_prosody`, `supports_break` (booleans, default `false`). Additive/backward-compatible — no manifest version bump, same class of change as prior `behavior.features` additions (`segment_orchestration`, `cps_eta`). Consumed only by the export layer (task 011, not yet built) via new `app.engines.behavior.export_capabilities_for()` helper — distinct from the render-pipeline's `has_behavior(engine_id, "ssml_directives")` feature-string gate (sibling `chapter_editor_catalog_completion` plan's task 006, not yet landed). No real plugin manifest declares these fields; validated as optional (type/enum-checked when present, absent is fine) in `plugin_loader.py`. |
| 1.5.0   | 2026-07-11 | Closes the last real Stage 3 residue: `tts_engines/tts_xtts/plugin/studio/app_adapter.py` and `tts_engines/tts_voxtral/plugin/studio/app_adapter.py` (11 module-level `from app.*` imports total, flagged as a factual regression by a 2026-07-01 audit — these files were never in the S4/S5 import-cleanliness tests' target list, so the original "zero module-level imports" sign-off never covered them). `studio_plugin_sdk` gains five new app-adapter-contract exports: `BaseVoiceEngine`, `EngineHealthModel`, `EngineManifestModel`, `EngineExecutionError`, `EngineRequestError` — the app-side engine-registry base class and its data/error types a plugin's `app_adapter.py` subclasses/raises to register with the app's `VoiceBridge`, distinct from `StudioTTSEngine` (the server-side, per-job contract already exported). Both `app_adapter.py` files migrated to the SDK exports plus existing `ctx.get_voices_dir()` / `ctx.resolve_voice_preview_inputs()` context methods (note: `ctx.resolve_voice_preview_inputs` returns a dict `{voice_ref, voice_profile_dir}`, not the raw function's tuple — callers must adapt). Both import-cleanliness test suites (`test_s4_import_cleanliness.py`, `test_s5_import_cleanliness.py`) now include `app_adapter` in their target-module list, closing the scope gap that let this regression through. A dead, never-called `run_managed_subprocess_async` import was deleted from tts_xtts's `app_adapter.py` rather than migrated. |
| 1.0.0   | 2026-06-10 | Initial canonical spec |
| 1.1.0   | 2026-06-11 | Additive: optional `behavior.sanitize_categories` list; unknown names cause load error; absent means all categories applied (backward-compatible) |
| 1.2.0   | 2026-06-11 | Additive: optional `check_output(req, result) -> tuple[bool, str]` method on `StudioTTSEngine`; default accept-all; TTS Server calls this after synthesize() and deletes artifact + returns `output_rejected` on (False, reason); crashing hook is failure-isolated (logs + accepts) |
| 1.4.0   | 2026-06-21 | S10: secret-aware plugin settings — `settings_schema.json` properties may carry `"secret": true`; the TTS Server masks such fields as `"***"` on all read-to-client paths (`GET /engines/{id}/settings`, `PUT /engines/{id}/settings` response, `build_engine_detail` `current_settings`); posting the sentinel back never overwrites the stored value; see §Settings schema — secret fields |
| 1.3.1   | 2026-06-16 | Corrected resource-profile documentation: `gpu`, `vram_mb`, `cpu_heavy` are nested inside an optional `resource` object, not top-level manifest keys; mirrors actual manifest layout and `manifest.resource` / `ResourceProfile` in `app/engines/models.py` |
| 1.3.0   | 2026-06-12 | S10 closeout: (1) loader now validates all five required method signatures + declared optional overrides via `inspect.signature` at load time (wrong param name / insufficient arity → `PluginLoadError` naming the method and expected signature; extra optional params tolerated); (2) all four manifest version fields (`contract_version`, `sdk_version`, `settings_schema_version`, `event_envelope_version`) are hard-required since S8; (3) `check_output` §2.3 stale "does not exist yet" note corrected — the method has been in `base.py` since v1.2.0; (4) `ctx.stitch_segments` gains `on_output` and `cancel_check` optional params plus `pdir` (defaults to parent of `out_wav`); returns `int` (was `None`); (5) `ctx.finalize_sample_artifact`, `ctx.run_voice_job`, and `ctx.resolve_voice_preview_inputs` added to §3.3 tables; (6) in-tree plugin wrapper-boundary note: function-body `app.*` imports are tolerated in bake/segments/standard_handler because tests monkeypatch those targets directly (resolves with S9 dispatcher integration); standalone plugins must have zero `app.*` imports at any scope |

---

## Plugin discovery

### Folder plugins

The TTS Server scans the `tts_engines/` directory at startup. A folder qualifies as a
plugin when it contains a `manifest.json` and its folder name matches:

```
^tts_[a-z][a-z0-9]{1,14}$
```

Folders that do not match this pattern are silently skipped (not an error).

### Entry-point plugins

Removed in 1.17.0. The `"studio.tts"` pip entry-point group is not read; a plugin
is a folder under `tts_engines/` (installed by zip or GitHub import).

---

## manifest.json schema

The manifest root object MUST carry `"studio_tts_manifest": "1.0"`. Any other value
(or absence) causes the plugin to be rejected with status `invalid_config`.

### Required fields

| Field          | Type   | Constraint                                                       |
|----------------|--------|------------------------------------------------------------------|
| `studio_tts_manifest` | string | MUST be `"1.0"` — only supported version |
| `engine_id`    | string | Regex `^[a-z][a-z0-9]{1,14}$` (`app/engines/engine_ids.py`, the only engine-id rule); MUST be unique across loaded plugins |
| `display_name` | string | Human-readable label shown in Studio UI |
| `entry_class`  | string | `"module:ClassName"` — regex `^[a-z_][a-z0-9_.]*:[A-Za-z_][A-Za-z0-9_]*$` |
| `capabilities` | array  | MUST include `"synthesis"`; MAY include `"preview"`, `"voice_cloning"` |
| `sdk_version` | string | Same major as the installed `studio_plugin_sdk.SDK_VERSION`, minor at or below it |
| `contract_version` | string | MUST be a version the loader supports |
| `settings_schema_version` | string | MUST be a version the loader supports |
| `event_envelope_version` | string | MUST be a version the loader supports |

### Optional fields — behavior

All keys live inside an optional `behavior` object:

| Key                  | Type    | Purpose |
|----------------------|---------|---------|
| `text_chunk_limit`   | int     | Maximum characters per synthesis call; see [Chunk limit ownership](#chunk-limit-ownership) |
| `text_split_target`  | int     | Preferred split size (must be ≤ `text_chunk_limit` when both present) |
| `progress_pattern`   | string  | Regex the engine logs against for progress extraction |
| `timing_markers`     | object  | Named timing event labels emitted during synthesis |
| `features`           | array   | Feature-flag strings consumed by Studio UI. `stock_voices` (1.14.0): the engine implements `list_voices(settings)`; Voice Lab then shows a searchable voice picker. `account_usage` (1.33.0): the engine implements `account_usage(settings)`; the Engines page shows how much allowance is left |
| `sanitize_categories`| array   | Ordered subset of sanitization category names to apply (absent → all; unknown name → load error). Valid names: `quotes`, `acronyms`, `fractions`, `dashes`, `punct_spacing`, `ascii`, `terminal` |
| `required_settings`  | array   | `[{name, message}]` — settings that must be populated before synthesis |
| `synthesis_settings` | array   | Names of settings that are switchable per-synthesis call |
| `cue_models`         | object  | Optional: which values of one setting act performance cues: `{setting, values[], recommended, recommended_label, labels?}`. `recommended` must be in `values`; `labels` names other values for people. Absent means every value acts what `supports_*` declares. A wrong shape is refused at load. The engine detail payload carries the result as `cue_support`: `{status: acts|needs_setting|none, setting, current, current_label, recommended, recommended_label}`; `recommended` is null when the setting's schema enum does not offer it. Additive, no contract version bump. It also carries `values`, `labels` and `default` (the schema default). A voice profile that saved the same setting overrides the engine on every render, even with an empty value (which reads as the built-in default), so the editor judges each line with its voice's value, and a switch there saves that voice only (`POST /api/speaker-profiles/{name}/settings`). A switch of the engine is refused while `GET /api/engines/{id}/busy` answers `{"busy": true}` (a queued or running job has lines for it), because saving clears verification and those lines would fail. |
| `cue_unsupported`    | array   | Optional: cue fields the engine cannot act: `pace`, `pitch`, `volume`, `emotion`, `acting_note`, `pause_before_ms`, `pause_after_ms`, `intensity`, or `<field>_number` for a typed number only. Any other entry is refused at load. Carried as `cue_support.unsupported`. |
| `export_format`      | string  | W-PERF: one of `ssml_w3c` \| `ssml_azure` \| `elevenlabs_text` \| `ssml_polly` \| `plain_text`. Optional; absent = no export capability declared. Read via `app.engines.behavior.export_capabilities_for()`; a live render carries it with the line's cue. The ElevenLabs plugin declares `elevenlabs_text`. |
| `supports_per_span_voice` | bool | Export-layer capability flag, default `false` when absent. Nothing consumes it yet. |
| `supports_emotion_style` | bool | Default `false`. A live render carries the line's emotion and acting note to an engine that declares it. |
| `supports_prosody`   | bool    | Default `false`. A live render carries pace, pitch and volume to an engine that declares it. |
| `supports_break`     | bool    | Default `false`. A live render carries the pauses before and after to an engine that declares it. |

### Optional fields — resource profile

All keys live inside an optional `resource` object (exposed in Studio as `manifest.resource` / `ResourceProfile`):

| Key        | Type | Purpose |
|------------|------|---------|
| `gpu`      | bool | Plugin requires exclusive GPU access |
| `vram_mb`  | int  | Per-worker memory footprint in MB. Charged against system RAM when no VRAM is measurable (host policy). Local or heavy engines MUST declare it above 0; 0 means no memory limit |
| `cpu_heavy`| bool | Plugin saturates CPU and should not share concurrency slot |
| `download_mb` | int | Optional: size of the first-use model download in whole megabytes; 0 or absent means unknown. Anything but a whole number of 0 or more is refused at load. Shown to people only (`download_mb / 1000`, one decimal, as GB); the scheduler and `ResourceClaim` never read it |

### Optional fields — deployment & metadata

| Key           | Type   | Purpose |
|---------------|--------|---------|
| `local`       | bool   | Runs entirely on local machine |
| `cloud`       | bool   | Requires outbound network (cloud API) |
| `network`     | bool   | Any network access (superset) |
| `languages`   | array  | BCP-47 language codes supported |
| `version`     | string | Plugin semver |
| `min_studio`  | string | Minimum Studio version required; enforced at load (1.17.0), refused when above `app.version.STUDIO_VERSION` |
| `author`      | string | Author/org name |
| `license`     | string | SPDX identifier |
| `homepage`    | string | URL |

### Optional fields — verification assets

| Key           | Type   | Purpose |
|---------------|--------|---------|
| `test_text`   | string | Short text used by `run_test()` |
| `test_sample` | string | Path (relative to plugin dir) to reference audio sample |
| `logo`        | object | `{svg: path, png: path}`, each a file inside the plugin's `assets/` folder (for example `assets/logo.svg`); checked at load. The Engines page shows it as the engine's icon, SVG first, and falls back to the engine's first letter |

### Optional fields — advanced wiring

| Key                  | Type   | Purpose |
|----------------------|--------|---------|
| `dev`                | object | `{enabled: bool, scenarios: path}` — dev-mode only |
| `app_adapter_class`  | string | App-side bridge class name |
| `app_adapter_module` | string | Module path for app-side bridge |
| `worker_logic`       | object | `{engine_handlers: {engine_id: "module:fn"}, kind_handlers: {kind: "module:fn"}}` |

---

## StudioTTSEngine ABC

Every plugin's `entry_class` MUST be a class that inherits from `StudioTTSEngine`
(defined in `studio_plugin_sdk/engine.py`; the SDK dataclasses below live in
`studio_plugin_sdk/types.py`).

### Required abstract methods

All five methods MUST be implemented or plugin load fails:

| Method | Signature | Contract |
|--------|-----------|---------|
| `info` | `() -> dict` | Return runtime metadata (GPU device, model version loaded, etc.) — MUST be cheap; no I/O |
| `check_env` | `() -> tuple[bool, str]` | Validate environment without loading models; called frequently — MUST NOT load weights |
| `check_request` | `(req: TTSRequest) -> tuple[bool, str]` | Pre-flight validation of a single request; MUST NOT synthesize |
| `synthesize` | `(req: TTSRequest) -> TTSResult` | Generate audio to `req.output_path` |
| `settings_schema` | `() -> dict` | Return a JSON Schema dict describing configurable settings |

### Optional methods

| Method | Signature | Default behaviour when absent |
|--------|-----------|-------------------------------|
| `hooks` | `() -> VoiceProcessingHooks` | No-op hooks |
| `preview` | `(req: TTSRequest) -> TTSResult` | Delegates to `synthesize` |
| `verify` | `(req: TTSRequest) -> VerificationResult` | Skipped; engine treated as unverifiable |
| `run_test` | `(settings: dict \| None) -> VerificationResult` | Engine can never reach `ready` status. Writes its audio to `self.test_output_path()` (`plugin_data/<engine_id>/test_output.wav`, SDK 1.7), never into the plugin folder |
| `check_output` | `(req: TTSRequest, result: TTSResult) -> tuple[bool, str]` | Returns `(True, 'OK')` — accept all; called after synthesize() succeeds; return `(False, reason)` to reject artifact |
| `shutdown` | `() -> None` | No cleanup on unload |
| `list_voices` | `(settings: dict) -> list[dict]` | Only read when the manifest declares `stock_voices`; each item `{id, name, labels, preview_url, category}`. Not on the ABC (1.14.0) |
| `account_usage` | `(settings: dict) -> AccountUsage \| None` | Returns `None`: nothing to report. Only called when the manifest declares `account_usage`; raise on a failed lookup. On the ABC since SDK 1.8 (1.33.0) |
| `model_warm` | `() -> bool` | Reported as `model_warm: null`: nothing to load, so the Engines page says nothing. True when the model is already in memory; false means the next synthesis, verification included, starts by loading it. Not on the ABC (1.22.0) |

---

## SDK types

```python
@dataclass(frozen=True)
class TTSRequest:
    text: str
    output_path: str
    voice_ref: Optional[str]           # profile name or explicit file path
    settings: dict                     # merged engine settings
    language: str                      # BCP-47
    script: Optional[list[dict]]       # structured chunks with per-chunk metadata
    task_id: Optional[str]
    cancel_check: Optional[Callable[[], bool]]
    on_timing_event: Optional[Callable[[TimingEvent], None]]

@dataclass  # NOTE: not frozen, unlike the others
class TTSResult:
    ok: bool
    output_path: Optional[str]
    duration_sec: Optional[float]
    warnings: list[str]
    error: Optional[str]
    timing: Optional[TTSTimingResult]   # structured timing, not a plain dict
    exception: Optional[BaseException] = None  # optional, host-only, never sent to a client (SDK 1.3)

@dataclass(frozen=True)
class VerificationResult:
    ok: bool
    message: str
    details: dict

@dataclass(frozen=True)
class TimingEvent:
    event_name: str          # TimingEventName literal
    timestamp: float
    segment_id: Optional[str]
```

### cancel_check contract

`synthesize` SHOULD poll `req.cancel_check()` at each chunk boundary (at minimum).
When it returns `True` the method MUST return a `TTSResult(ok=False, error="cancelled")`
promptly and MUST NOT leave partial output at `req.output_path`.

---

## App-adapter contract (Studio-process registration)

Distinct from `StudioTTSEngine` (the server-side, per-job contract above), a
plugin's `plugin/studio/app_adapter.py` implements the **reverse-direction**
adapter: a class the Studio process's own engine registry / `VoiceBridge`
instantiates and calls into. As of spec 1.11.0 the contract is **structural**:
the adapter satisfies a Protocol and subclasses nothing host-side, so it never
imports `app.*` at any scope.

```python
from studio_plugin_sdk import (
    VoiceEngineAdapter,     # the Protocol the adapter satisfies (no inheritance)
    EngineHealthModel,      # return type of describe_health()
    EngineManifestModel,    # constructor arg: parsed manifest.json
    EngineExecutionError,   # raised on synthesis/preview failure
    EngineRequestError,     # raised on invalid request shape
)
from studio_plugin_sdk.engine_adapter import (
    normalize_output_format,  # request helpers, module-level functions
    resolve_output_path,
    resolve_on_output,
    resolve_cancel_check,
)


class MyVoiceEngine:  # no base class
    ...
```

`VoiceEngineAdapter` requires all seven of `hooks`, `describe_health`,
`validate_request`, `synthesize`, `preview`, `settings_schema`,
`current_settings`. Being
`runtime_checkable`, `isinstance` against it checks method **presence** only,
never signatures, which is the same guarantee the TTS Server's plugin loader
gives for `StudioTTSEngine`. Nothing is inherited, so an adapter must declare
all seven even where the host has a fallback (no hooks, empty schema, empty
settings).

SDK 1.5 (spec 1.23.0) dropped `validate_environment` and `build_voice_asset`
from the Protocol. An adapter written for an earlier SDK that still defines them
keeps satisfying it; the host never calls them, so they can be deleted at the
engine's convenience once it tests against SDK 1.5 or later.

`BaseVoiceEngine` is the host's own base class and is **not** part of this
contract: it is not exported by `studio_plugin_sdk` and a plugin must not
import or subclass it. It shipped `NotImplementedError` stubs and four
concrete method bodies, which is app implementation detail that plugin authors
would inherit without being able to see it. It remains for host-side use and
binds the four SDK helper functions above rather than holding its own copies.

The four request helpers were previously inherited methods and are now plain
functions. They take everything they need as arguments (`request`,
`engine_name`), so the only call-site change is dropping the `self.` prefix.

The four error and data types listed above moved INTO the SDK in 1.11.0 (they
were re-exported from `app.*` between 1.5.0 and 1.10.0). `app/engines/errors.py`
and `app/engines/models.py` re-export them with identical object identity, so
`except EngineBridgeError` and every existing host importer keep working.

`app_adapter.py` files also commonly need a `StudioPluginContext` instance
(`get_plugin_ctx(engine_id)`) for two context methods that predate this
version but are easy to get wrong when migrating an app_adapter off a direct
`app.*` import:

- `ctx.get_voices_dir() -> str` — returns a **string**, not a `Path`; wrap in
  `Path(...)` if the call site needs path operations (`.mkdir()`,
  `tempfile.mkdtemp(dir=...)`, etc.).
- `ctx.resolve_voice_preview_inputs(profile_name) -> dict` — returns
  `{"voice_ref": str | None, "voice_profile_dir": str | None}`. This is **not**
  the same shape as the raw `app.engines.voice_engines.resolve_voice_preview_inputs`
  function it wraps, which returns a 2-tuple `(speaker_wav, voice_profile_dir: Path)`.
  A call site migrating from the raw function to `ctx.resolve_voice_preview_inputs`
  must unpack the dict keys and re-wrap `voice_profile_dir` in `Path(...)` if it
  needs to remain a `Path` downstream.
- `ctx.get_speaker_wavs(profile_name) -> list[str]`: returns the **split
  list**, deliberately, so plugins never parse the legacy comma-separated
  string. The render path downstream has not caught up: it still does
  `str(speaker_wavs).split(",", 1)[0]`, so a call site feeding a `speaker_wav`
  into the bridge must re-join with `","`. Handing the list straight through
  produces `"['a.wav', 'b.wav']"` at the far end.
- `ctx.get_voice_profile_dir(profile_name) -> str | None`: a **string**, where
  the wrapped `app.db.speakers.get_profile_dir` returns a `Path`. Wrap in
  `Path(...)` at any call site doing path arithmetic.
- `ctx.get_setting(name, default=None)` (SDK 1.4): one of your plugin's own host
  settings by name (declared in its schema or manifest, plus `enabled_plugins`), as a
  deep copy; other names return `default`.
- `ctx.generate_via_bridge(...)` (SDK 1.4): also forwards `voice_profile_dir`,
  `voice_asset_id`, `reference_sample` and `model`.
- `ctx.update_queue_item(job_id, **fields)`: forwards **every** field of the
  wrapped function explicitly by keyword, filling the same defaults the real
  signature declares. Behaviour is identical, but a test asserting the old
  positional `(job_id, status)` call shape will fail and needs updating.

---

## StudioPluginContext

`studio_plugin_sdk.StudioPluginContext` is how Studio-side plugin code (job handlers
and app adapters) reaches the host, instead of importing `app.*`. A plugin gets it
with `get_plugin_ctx(engine_id)`, one instance per engine id. The job handlers named
in the manifest's `worker_logic` are called with the host's job arguments, not with a
context. Each method is a thin wrapper over a host function;
`studio_plugin_sdk/context.py` holds the signatures.

`JobSpec` (`id`, `engine`, `kind`, `chapter_id`, `project_id`, `segment_ids`,
`speaker_profile`, `is_bake`, `make_mp3`, `safe_mode`, `extra`) and `JobResult`
(`status` of `done`, `failed` or `cancelled`, `error`, `output_wav`, `output_mp3`,
`progress`) are the job data types.

| Area | Method | Does |
|---|---|---|
| Job | `update_job_progress(job_id, ...)` | Writes the job fields passed (`None` means unchanged). Listeners are told whenever a field changes. `broadcast=True` (the default) is a forced write: it also tells them when nothing changed, and it skips the guards against moving status or progress backwards. On a finished job it can change fields or the final status, but it never puts the job back to running (a `queued` or `preparing` status resets a finished job, forced or not). |
| Job | `update_job_fields(job_id, broadcast=False, ...)` | Writes any job fields, for render tracking that `update_job_progress` does not cover. |
| Job | `is_cancelled(job_id)` | True when the job's status is `cancelled`; poll it at the top of each render loop. |
| Events | `emit_segment_progress(chapter_id, segment_id, job_id, progress)` | Sends a `segments.progress` frame (0.0 to 1.0 within the segment). |
| Events | `emit_segment_started(chapter_id, segment_id, job_id)`, `emit_segment_saved(..., audio_file_path, duration_sec)` | Pass an `event` field to the job broadcaster. They do not send a `segments.progress` frame: they send `jobs.lifecycle` and `chapters.progress` frames with status `queued`. No bundled plugin calls them. |
| Events | `broadcast_segments_updated(chapter_id)` | Tells browsers to reload the chapter's segments. |
| Events | `update_queue_row(job_id, status, progress, ...)` | Sends a queue invalidation only. Nothing is persisted. `message` is the reason text; without one, the reason text is built from `progress` and `status`. `eta_seconds` is not sent. |
| Events | `update_queue_item(job_id, ...)` | Writes the queue row (`status`, `audio_length_seconds`, `force_chapter_id`, `output_file`, `error`, `chapter_scoped`). Leaving out `status` writes an empty status. |
| Voice | `get_speaker_wavs(profile)` | Reference WAV paths as a list, empty when there are none. |
| Voice | `get_voice_profile_dir(profile)` | The profile folder as a string. |
| Voice | `get_voice_settings(profile)` | The profile's saved voice settings. |
| Voice | `resolve_voice_preview_inputs(profile)` | `{"voice_ref", "voice_profile_dir"}` (see the app-adapter contract). |
| Segments | `get_chapter_segments(chapter_id)` | The chapter's segment rows in order. |
| Segments | `build_chunk_groups(segments, char_limit=None, default_profile=None)` | One render group per spoken row, as dicts with a `segments` list. `char_limit` is ignored. |
| Segments | `load_chunk_segments(chapter_id, char_limit)` | The two calls above in one. |
| Segments | `group_needs_render(group, pdir, force_rerender=False)` | True unless the group's WAV is a valid artifact and every member row is `done` and names it. |
| Segments | `is_valid_segment_artifact(path)` | Exists, is not empty and, when it parses as WAV, lasts more than 0 and at most 3600 seconds. |
| Segments | `update_segment(segment_id, ...)` | Updates one row. |
| Segments | `update_segments_status_bulk(segment_ids, status)` | Sets the status of several rows without a broadcast. |
| Segments | `cleanup_orphaned_segments(chapter_id)` | Deletes audio files in the chapter's segments folder that no row names. It deletes no rows. |
| Segments | `get_chapter_segments_counts(chapter_id)` | `(done, total)`. |
| Synthesis | `generate_via_bridge(engine, text, out_wav, ...)` | Synthesizes through the TTS Server; returns 0 on success, raises `EngineBridgeError`. |
| Synthesis | `get_behavior(engine_id)` | The manifest's normalized `behavior` dict. |
| Text | `get_text_chunk_limit(engine_id)`, `get_sanitize_categories(engine_id)` | The engine's chunk limit and safe-mode categories. |
| Text | `sanitize_text(text, categories=None)`, `split_long_sentences(text, char_limit)` | Safe-mode cleanup; both return a string. |
| Text | `get_lexicon(project_id)` | The book's `{"word", "replacement"}` entries, oldest first. |
| Audio | `stitch_segments(segment_wavs, out_wav, ...)`, `wav_to_mp3(in_wav, out_mp3, ...)` | ffmpeg concat and transcode; both return the exit code and accept `on_output` and `cancel_check`. |
| Audio | `get_audio_duration(path)`, `finalize_sample_artifact(wav_path)` | Seconds; and convert a sample to MP3, keeping the WAV if that fails. |
| Paths | `get_chapter_dir(chapter_id, project_id=None)`, `get_voices_dir()` | Strings. |
| Paths | `get_plugin_data_dir(engine_id=None)`, `subprocess_env(base=None)` | The plugin's writable folder, and a child-process environment with `STUDIO_PLUGIN_DATA_DIR` set. |
| Settings | `get_setting(name, default=None)` | One of the plugin's own host settings. |
| Logging | `log(message, level="info", job_id=None, engine_id=None)` | Server log plus the `tts.logs` topic. The queue never infers state from it. |

---

## Chunk limit ownership

`behavior.text_chunk_limit` in the manifest is the **authoritative** maximum character
count per synthesis call for that engine. Studio reads this value via
`get_text_chunk_limit(engine_id)`.

`DEFAULT_SENT_CHAR_LIMIT` is a fallback used only when no engine is in scope (e.g.
pure text-splitting utilities). Queue code, orchestration, and UI MUST NOT hard-code
a per-engine limit.

---

## Engine isolation invariants

**MUST:**
- Plugin code MUST run only inside the TTS Server process, never the Studio main process.
- File access MUST be confined to the plugin's own directory unless an explicit
  path is passed in via `TTSRequest`.
- `check_env()` MUST return quickly without network calls or model loads.

**MUST NOT:**
- Plugins MUST NOT import `app.api.web`, `app.jobs`, or any Studio internal module directly.
- Plugins MUST NOT mutate global interpreter state (module-level globals, `sys.path`,
  logging root handlers) on import.
- Plugins MUST NOT start threads, async tasks, or subprocesses on import.
- Plugin code MUST NOT branch on `engine_id` values of other plugins — capabilities
  are expressed through the manifest and SDK, not inter-plugin knowledge.

---

## Manifest validation invariants

**MUST:**
- `engine_id` MUST be unique across all loaded plugins; duplicate IDs cause the
  later-discovered plugin to be rejected.
- `capabilities` MUST contain `"synthesis"` or the plugin is rejected.
- `entry_class` string MUST import cleanly at load time; import failure sets status
  to `invalid_config`.

**MUST NOT:**
- `text_split_target` MUST NOT exceed `text_chunk_limit` when both are present.
- `text_chunk_limit` and `text_split_target` MUST NOT be anything but whole numbers of 1 or more.
- `studio_tts_manifest` MUST NOT be any value other than `"1.0"`.

### `sdk_version` compatibility (spec 1.9.0, issue #200)

`sdk_version` is the one version field NOT checked against a literal allow-list.
It is compared at load time against the installed
`studio_plugin_sdk.SDK_VERSION`, currently `"1.9"`:

- The **major** MUST match exactly.
- The **minor** MUST be at or below the installed SDK's minor. A plugin written
  against an earlier minor of the same major still loads; one requiring a newer
  minor than this install provides does not.
- A missing or malformed value is rejected.
- Any rejection raises `PluginLoadError` naming both the declared value and the
  installed `SDK_VERSION`, so the engine card says which side is out of date.

The reference value is read from the package rather than restated in the loader.
A hardcoded list is a second source of truth that goes stale on the first bump,
leaving the field decorative: before 1.9.0 nothing compared the two at all.
`scripts/validate_plugin_manifests.py` applies the same derived rule so CI and
the runtime loader cannot disagree. The other three version fields
(`contract_version`, `settings_schema_version`, `event_envelope_version`) keep
their exact-match `"1.0"` allow-lists.

### Optional `distribution` block (plan 05 §1.2)

A manifest MAY carry a top-level `distribution` object describing the plugin's
standalone-repo source (final-shape example: `host`, `base_url`, `repo`,
`git_url`, `topic`, `pin_ref`, `official`). When present it is shape-validated
by `_validate_manifest` (`app/tts_server/plugin_manifest.py`): it MUST be a
JSON object; `host`/`base_url`/`repo`/`git_url`/`topic` MUST be strings when
present; `pin_ref` MUST be a string or `null`; `official` MUST be a boolean.
No field inside the block is required, and the block itself remains optional
(additive — no manifest version bump). Standalone-repo plugins MUST NOT set
`built_in`; that field is reserved for in-tree built-ins (`tts_mixed`). Studio ignores the manifest field: built-in status comes from `engine_ids.BUILT_IN_ENGINE_IDS` (1.17.0).

### Optional `dependency_check` field

A manifest MAY carry a top-level `dependency_check` string, valid values
`"external"` or `"bundled"`. Absent is equivalent to `"bundled"` (writing it
explicitly is accepted but has no effect): the TTS Server checks every
package in the plugin's `requirements.txt` against its OWN interpreter (the
server venv) via `importlib.metadata`, and gates the engine `needs_setup` if
any are missing. An installed version outside a line's range is logged at load and
gates nothing. An engine update runs the check on the staged version and is refused when a
package is missing or outside its range.

`"external"` opts a plugin out of that check entirely (at load and on update) — for an engine whose
heavy inference deps are installed into a separate, plugin-managed
environment and never expected in the server venv (`tts_xtts`: torch/
coqui-tts/transformers live only in `~/xtts-env`, provisioned by `run.sh`,
never the app's own `venv`). Such a plugin's own `check_env()` becomes
solely responsible for verifying its external environment is ready — it
MUST check that environment on disk (e.g. an installed-package marker),
never via an in-process `import`, since an in-process import checks the
wrong interpreter and a subprocess import is too slow for a check called on
every `/synthesize` request and every heartbeat poll (`app/engines/watchdog.py`,
5s interval). `POST /engines/{id}/install` also refuses (400) for
`dependency_check: "external"` engines, since `pip install -r
requirements.txt` there would install into the server venv instead of the
external one it's meant for.

**Known limitations, by design:** the opt-out is all-or-nothing — it skips
the check for every line in `requirements.txt`, not just the heavy/external
ones. A plugin author who mixes genuinely server-side base packages into the
same file (as `tts_xtts` does, for `requests`/`pydantic`) gets no
verification of those either; they must be transitively guaranteed present
some other way (see the comment atop `tts_xtts/requirements.txt`), or split
into a separate, still-checked manifest of their own. A disk-marker check
(package directory or dist-info) is also inherently a proxy for "installed",
not "installed correctly" — a broken or version-mismatched install can still
report ready; `tts_xtts`'s `xtts_env_ready()` mitigates the common case (a
mid-install/interrupted state) by requiring the completion marker
(`coqui_tts-*.dist-info`) pip writes only once an install finishes, rather
than the package directory alone (which exists well before that point).

---

## Settings schema — panel links

The schema's top-level `x-ui` object styles the engine's settings panel on the
Engines page. Besides `help_url` and `help_label` (one help button), it MAY carry
`links`, extra buttons shown beside the help button:

```json
"x-ui": {
  "help_label": "Open Mistral API key instructions",
  "help_url": "https://docs.mistral.ai/getting-started/quickstart/",
  "links": [{ "label": "Open Mistral console", "url": "https://console.mistral.ai/api-keys" }]
}
```

Each item needs a non-empty string `label` and an `http(s)` `url`; anything else is
dropped. Links open in a new tab.

---

## Settings schema — secret fields

`settings_schema.json` (or the dict returned by `settings_schema()`) may mark any
string property with `"secret": true`:

```json
{
  "type": "object",
  "properties": {
    "api_key": {
      "type": "string",
      "title": "API Key",
      "secret": true
    }
  }
}
```

**Contract:**

- The TTS Server's `settings_store.secret_keys(schema)` identifies all such keys.
- `settings_store.redact_secret_settings(settings, schema)` returns a copy of the
  settings dict where every secret key is replaced with `"***"` (if the value is
  truthy) or `""` (if falsy).
- **All read-to-client chokepoints MUST call `redact_secret_settings`** before
  embedding settings in a response: `GET /engines/{id}/settings`,
  `PUT /engines/{id}/settings` (response body), and `build_engine_detail`
  (`current_settings` field). The bridge and external `/api/v1/tts/engines` are
  covered transitively because they proxy TTS Server responses without mutation.
- `settings_store.merge_settings` silently drops any incoming value of `"***"` for a
  secret key, so posting the sentinel back never overwrites the stored real value.
- Secret values MUST NOT be written to log files. If logging is added at the
  save/merge path, pass the merged dict through `redact_secret_settings` first.
- The `readOnly` field (used for computed read-only settings like
  `computer_speed_multiplier`) is orthogonal to `secret`; a field may carry both.
