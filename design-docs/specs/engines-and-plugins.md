# Engines and Plugin Lifecycle

```
spec_version: 1.34.4
updated: 2027-01-02
status: active
sources:
  - app/tts_server/server.py
  - app/tts_server/plugin_loader.py
  - app/engines/watchdog.py
  - app/engines/tts_auth.py
  - app/engines/bridge.py
  - app/engines/test_metadata.py
  - app/engines/registry.py
  - app/engines/official_registry.py
  - app/engines/official_registry.json
  - scripts/check_registry_pins.py
  - app/tts_server/plugin_staging.py
  - app/core/boot.py
  - app/engines/first_start.py
  - app/engines/engine_ids.py
  - app/api/routers/engines_registry.py
  - app/api/routers/engines_usage.py
  - app/tts_server/account_usage.py
  - app/engines/system_hardware.py
  - tts_engines/tts_xtts/plugin/core/plugin_storage.py
```

> **TL;DR:** The TTS Server is a long-lived subprocess that owns plugin loading, engine status, and synthesis routing; Studio talks to it exclusively over HTTP via `VoiceBridge` and never loads engine code in-process.

## Changelog

| Version | Date       | Change                 |
|---------|------------|------------------------|
| 1.34.4 | 2027-01-02 | **Refresh plugins answers 409 while an engine is being updated,** so the engine is never listed twice. |
| 1.34.3 | 2027-01-02 | **Uninstalling also discards the update backup.** An old version an update could not delete is removed with the engine, so startup never puts it back. |
| 1.34.2 | 2027-01-02 | **A version outside a requirement's range blocks updates only; plugin folders with read-only files delete.** At load it is a logged warning and the engine stays ready. Every plugin folder delete clears read-only flags. A backup that cannot be deleted no longer blocks the next update, and a backup without `manifest.json` is deleted, never put in place. |
| 1.34.1 | 2027-01-02 | **A bad plugin folder is renamed away before it is deleted; a failed keyed call logs no vendor text.** Rollback and startup recovery move the new folder to a `.preview_<hex>` scratch name, put the backup in place, then delete. A linked backup is unlinked, never followed. Voice listing and `check_env` failures log the exception type, HTTP status and correlation id only. |
| 1.34.0 | 2027-01-02 | **Safer plugin updates.** Any error after the engine is unlisted puts the old folder back, loaded and listed; a new install is marked unverified until it loads; updates honour the entry's `platforms`, requirement version specifiers and markers, and must hold the promised, newer version. |
| 1.33.0 | 2027-01-01 | **Mac voices is in the official registry (#805).** `tts_macvoices` "Mac voices (Beta)", macOS only, `min_studio` 2.1.0, pinned to its 1.0.0 commit. `min_studio` on a shipped entry does not hide it; it keeps an older Studio that downloads the list from taking it. |
| 1.32.0 | 2027-01-01 | **The allowance is also drawn as a bar (#806).** On the engine's row and in its settings: fill is the share used, the percentage is written beside it, and when the answer has both `period_starts_at` and a later `resets_at` a thin marker shows today's place in the period (no marker otherwise). The bar is a `meter` whose name carries the counts, reset date, period and low or used-up state; there is no bar when the plan has no limit. |
| 1.31.0 | 2027-01-01 | **The TTS Server needs a token on every request (#808).** The watchdog makes one per spawn and passes it on stdin; see `security.md`, TTS Server Access Token. |
| 1.30.0 | 2027-01-01 | **Account usage on the Engines page, and a plain "used up" failure (#806).** `GET /api/engines/{id}/usage` asks the TTS Server (`GET /engines/{id}/usage`), which asks an engine that declares the `account_usage` feature (plugin-contract 1.33.0, SDK 1.8). It answers `{engine_id, usage}`, where `usage` is the validated answer or null; 404 when the engine does not report usage; a failed lookup is 502 or 503 with the fixed message "Could not check the allowance." and nothing from the engine or the key. Studio keeps the answer for 60 seconds per engine; `?refresh=true` skips that, and saving the engine's settings or updating the plugin clears it. Nothing calls it in the background: the Engines page asks once per row that declares the feature (and is past `needs_setup`) and again on **Refresh**. The row and its open settings show one line: "2,500 of 10,000 characters used · resets 14 January"; under 10 percent left it is prefixed "Running low:" in the warning colour; with nothing left it reads "Your characters for this period are used up"; a failed lookup reads "Could not check your allowance." Engines without the feature show nothing. A render or preview that fails because the allowance is gone carries the code `quota_exceeded` (security.md 1.10.0). No route, queue code or UI names an engine. Not built: a warning before a cloud render whose text is longer than what is left (there is no confirmation step for a cloud render to put it in). |
| 1.29.0 | 2027-01-01 | **A registry entry can say which systems it works on (#805).** Optional `platforms`: a non-empty list from `macos`, `windows`, `linux`, checked when the registry is read; without it the entry works everywhere. `GET /api/engines/registry` leaves out entries the computer running Studio cannot use. `registry_version` stays `"1.0"`; a system-specific entry must set `min_studio` to the first Studio that reads the field. See "Official registry file". Tests: `tests/engines/test_official_registry.py`. |
| 1.28.0 | 2027-01-01 | **Logos for official registry entries (#484).** A registry entry may name a `logo`, a file Studio ships in `app/engines/registry_logos/`. A logo that fails its checks is dropped and the entry stays. New route `GET /api/engines/registry/{id}/logo`; `GET /api/engines/registry` adds `logo_url` to an entry that has one. The Engines page shows the plugin's own manifest logo first, then the registry logo, then the letter tile, always in an `img` tag. `registry_version` stays `"1.0"`: the field is optional and older Studios ignore it. See "Official registry file". Tests: `tests/engines/test_official_registry.py`, `frontend/tests/unit/pages/Engines/EngineLogoTile.test.tsx`. |
| 1.27.0 | 2027-01-01 | **Plugin updates: no work starts on the engine during an update; a failed rollback is reported (#741).** `VoiceBridge.hold_for_update` makes the engine unavailable to new work before the job check and until the update ends. When the old version cannot be put back, the engine's slot is still released and the answer says so. Tests: `tests/tts_server/test_plugin_update_e2e.py`. |
| 1.26.0 | 2027-01-01 | **What makes an engine's settings wait, and XTTS 1.0.3 (#802).** `engine_has_pending_work` (`app/domain/chapters/engine_usage.py`, behind the 409 on `PUT /api/engines/{id}/settings` and `GET /api/engines/{id}/busy`) no longer counts an M4B export (no engine reads anything) or a voice build, test or A/B render for a voice on another engine; a voice job whose engine cannot be named still counts for every engine. It now counts a long TTS API request for that engine, which has no queue row: the orchestrator lists it (`TaskOrchestrator.unfinished_tasks`). `tts_xtts` is 1.0.3: a line that comes out at a normal length clears that voice's slow mark, so retries for made-up words come back without a restart. The version bump means XTTS is checked again at first start. Tests: `tests/domain/test_engine_usage.py`, `tts_engines/tts_xtts/tests/test_made_up_speech.py`. |
| 1.25.0 | 2027-01-01 | **Plugin updates (#741).** The Engines page lists installed plugins whose reviewed version is newer, with **Update** per row and **Update All**; "Available to add" rows show their version. New section "Plugin updates"; new TTS Server route `POST /plugins/update`; new Studio routes `GET /api/engines/updates`, `POST /api/engines/updates/check`, `POST /api/engines/{id}/update`. Registry entries may carry an optional `whats_new` text (additive, `registry_version` stays `"1.0"`). Tests: `tests/engines/test_plugin_updates.py`, `tests/tts_server/test_plugin_update_e2e.py`, `frontend/tests/unit/pages/Engines/PluginUpdates.test.tsx`. |
| 1.24.0 | 2027-01-01 | **A failed first check can be dismissed (#764).** The "couldn't get ready" callout on the Engines page has **Leave it off** beside **Try again**. It sends `PUT /api/engines/{id}/settings` with `{"enabled": false}`, the same saved choice as the switch, so the callout goes away, stays away after a restart, and first start no longer checks that engine; switching it on later works as before. UI only, no route change. Tests: `frontend/tests/unit/pages/Engines/EnginesPanelFirstStart.test.tsx`, `tests/engines/test_first_start.py::test_leaving_a_failed_engine_off_hides_its_failed_check_across_restarts`. |
| 1.23.0 | 2027-01-01 | **The engine test audio lives in plugin data (#647).** The SDK (1.7) writes `run_test` audio to `PLUGIN_DATA_DIR/<engine_id>/test_output.wav`, beside `last_test.json`, and leaves the plugin folder untouched. `POST /api/engines/{id}/test` and `GET /api/engines/{id}/test/audio` read it there (`app/engines/test_metadata.py`, `engine_test_audio_path`) and fall back to the plugin folder's `assets/test_output.wav` only when plugin data has none (an engine on an older SDK). Uninstall deletes it with `last_test.json`. Still to do outside this repo: ElevenLabs and Voxtral switch to `test_output_path()` and their registry pins move. |
| 1.22.2 | 2026-12-31 | First start also checks an engine that is on but lost its verification (an update brings a new version), and leaves its switch alone. XTTS 1.0.2: a line of 120 characters or fewer that runs longer than `1.5 + characters / 10` seconds is said again, at most twice, keeping the first plausible or else the shortest take; a voice whose takes all run equally long is slow and is left alone (#790). |
| 1.22.1  | 2026-12-31 | **Engine faults fixed for 2.0.1 (#676, #738, #739, #747, #779, #784).** `PUT /api/engines/{id}/settings` answers 409 while a verified engine still has lines to render (a change of `enabled` alone is let through), and passes the TTS Server's 4xx status and reason on. `GET /api/home` carries `system_info.engines_restarting`; the page keeps the last engine list while it is true, and once loaded backs its retries off from 1 to 30 seconds. A single-request render whose engine answers ok is failed when its audio file is missing or empty. A failed first check says "Voices can't speak yet" only when no other engine is on. |
| 1.22.0 | 2026-12-31 | **Four more cloud engines in the official registry (#411 to #414).** `tts_fishaudio`, `tts_polly`, `tts_azurespeech` and `tts_googletts`, each pinned to a commit in its own `senigami/studio-tts-*` repo. All four carry "(Beta)" in their name, in the registry and in the manifest, until the owner has tested them with real accounts. No loader, contract or UI change. A synthesis setting must not be named `engine`: voice profiles store that field, and it overrides the setting. |
| 1.21.2 | 2026-12-30 | A startup check leaves a running Try again alone, and the check is claimed and shown as checking in one step. |
| 1.21.1 | 2026-12-30 | Only the newest first check changes anything; a passed Verify by hand clears a failed one; render and voice refusals name the check instead of calling the engine off, and a restarting engine server is reported as starting. |
| 1.21.0 | 2026-12-30 | **First start is visible.** Engine lists carry `first_start` (checking or failed), each change is announced on `system.events`, the first check waits up to two hours for a slow download, and `POST /api/engines/{id}/first-start/retry` runs it again. |
| 1.20.1 | 2026-12-30 | Removed pointers to the deleted planning folder; no contract change. |
| 1.20.0 | 2026-12-29 | **A failed first-start check runs again (#716).** It used to be final for that engine version, so closing Studio while the model was still downloading left XTTS off. It now runs again at the next start, up to 3 failed checks per version, counted in the optional `failed_checks`. A check cut off by quitting isn't counted. |
| 1.19.1 | 2026-12-27 | Corrections: verification state path, `SDK_VERSION` 1.6, which settings writes clear verification. |
| 1.19.0  | 2026-12-26 | **Uninstalling an engine can also delete its downloaded models and caches (#654).** `DELETE /engines/{engine_id}` and `DELETE /api/engines/{engine_id}` accept `delete_data=true|false` (default `false`); `DELETE /api/engines/{engine_id}` refuses with 409 while any job is active. `GET /engines/{engine_id}/data-size` and `GET /api/engines/{engine_id}/data-size` return `{"bytes": int}` for deletable data under `plugin_data/<engine_id>/` (always keeping `settings.json`, `settings.json.bak`, `state.json`, `state.json.bak`, even when symlinked, and skipping other symlinks). `delete_engine_data` never follows symlinks and a data-delete failure never fails the uninstall (`data_deleted`, `data_error_count`, generic `data_errors`, with paths logged server-side). The Engines page uninstall dialog defaults the checkbox to ticked, shows the formatted size capsule (omitted for non-finite or negative values), hides the row when size is 0, and notifies on partial data-delete failure. Tests: `tests/tts_server/test_engine_data_delete.py`, `tests/api/test_engines_data_routes.py`, `frontend/tests/unit/EngineCardUninstall.test.tsx`. |
| 1.18.0  | 2026-12-25 | **XTTS keeps its model and latent cache in `plugin_data/xtts/` (#648); uninstall leaves plugin data alone.** See plugin-contract 1.24.0 for the mechanism (`ctx.subprocess_env`, `TTS_HOME`, the one-time model move). Lifecycle facts this spec now states: `DELETE /engines/{engine_id}` shuts the engine down, deletes the plugin folder and drops `last_test.json`; it does NOT delete the rest of `plugin_data/<engine_id>/` (settings, state, and for XTTS the 2 GB model and the latent cache), on purpose for settings so a reinstall keeps them. A user who wants the model gone deletes `plugin_data/xtts/` by hand. There is no engine reset that clears plugin data. The old per-user coqui model folder and `~/.cache/audiobook-studio/voices/` are no longer written; an existing model moves once on the next XTTS start. |
| 1.17.1  | 2026-12-25 | **XTTS names a voice folder with no reference audio (#641).** When a request carries no `speaker_wav` and the voice folder has no WAVs and no cached latents, the XTTS worker (`_run_synthesis_loop`, `tts_engines/tts_xtts/plugin/core/xtts_inference.py`) now fails with "The voice folder <path> has no reference audio" before calling coqui. It used to pass the folder path itself as `speaker_wav` (the latent-cache key), and coqui decoding a directory through torchaudio/torchcodec failed with an FFmpeg library error. A folder with WAVs still falls back to its first WAV. Tests: `tts_engines/tts_xtts/tests/test_empty_variant_reference.py` (R1 revert-checked). |
| 1.17.0  | 2026-12-25 | **XTTS verification uses the saved settings; an idle time of 0 keeps the model loaded (#622).** `XttsPlugin.run_test` takes `settings`, so `verification.verify_plugin` passes the saved settings (`_accepts_settings`) and they reach synthesis: with Keep Model Loaded off, verification no longer starts the warm worker, and the pool verification starts uses the saved idle time, the same as renders. `keep_model_loaded_idle_seconds = 0` now means what the settings schema says (no idle timeout): the warm worker is used and never unloads on idle. It used to skip the warm worker, so every render cold-loaded the model. The Verify now banner and the "No engine is on" callout show the model-loading line too (site-shell-and-book-pipeline.md 1.24.0). Tests: `tts_engines/tts_xtts/tests/test_verify_uses_warm_worker.py::test_verification_takes_the_saved_settings`, `tts_engines/tts_xtts/tests/test_warm_worker.py::test_idle_zero_keeps_the_warm_worker_with_no_timeout`. |
| 1.16.0  | 2026-12-25 | **First start verifies and turns on bundled engines (#635, ADR-0016).** After a fresh install or an upgrade, XTTS no longer waits switched off for the user to find the Engines page. When the TTS Server starts, Studio checks each engine in the Studio-owned `FIRST_START_ENGINE_IDS` (`engine_ids.py`; XTTS only) on a background thread: it verifies it when unverified and turns it on when the check passes. A failed check leaves it off with the error on the Engines page. A user who switched it on or off is never overridden (the route's save and first start's switch-on share one lock), the TTS Server runs one verify per engine at a time, and it runs once per engine version. State lives in the versioned `engine_first_start` Studio setting. See [First start](#first-start-bundled-engines). Tests: `tests/engines/test_first_start.py` (R1 revert-checked). |
| 1.15.1  | 2026-12-24 | **SDK 1.5 (plan 06 PL-5).** `studio_plugin_sdk.SDK_VERSION` is `"1.5"`: the `VoiceEngineAdapter` Protocol no longer requires `validate_environment` or `build_voice_asset` (plugin-contract.md 1.23.0). No loader, registry, bridge or queue change; installed engines declaring `sdk_version` 1.0 to 1.4 load as before. |
| 1.15.0  | 2026-12-24 | **Verifying a cold model says so (#586).** The engine detail (`/engines`, `/engines/{id}`) carries `model_warm` from the engine's optional hook (plugin-contract.md 1.22.0), and while the Engines page verifies an engine whose `model_warm` is false, the row's verify state adds "Loading the voice model, this can take about a minute." The row reads `model_warm` again from `/api/engines` when the verification starts, since the page does not poll. Nothing changed in how verification runs: XTTS verification passes no saved settings, so it already speaks through the warm worker pool with the default Keep Model Loaded settings, a warm model answers at once, and only a cold pool pays the load (now pinned by a test). Tests: `tests/engines/test_tts_server_health.py`, `tts_engines/tts_xtts/tests/test_verify_uses_warm_worker.py`, `frontend/tests/unit/pages/Engines/components/EngineCard.test.tsx` (R1 revert-checked). |
| 1.14.0  | 2026-12-23 | **Engines pane as settings rows (M5, #549).** UI only; no backend change. Each engine card is now a row of the Installed group (name as the disclosure button, a sentence-case status capsule, the on switch outside the disclosure) and opens to the same contents; the official registry lists only plugins not yet installed, under "Available to add"; import, refresh and diagnostics moved to the toolbar More menu, and the engine server group is last. A "No engine is on" callout offers one engine to turn on, picked from `can_enable`, `status`, `cloud` and the `delegation_only` behaviour feature (never an engine id): when the pick has never been checked it calls the same verify as the row first and turns the engine on only when that passes. Layout and copy: site-shell-and-book-pipeline.md 1.19.0 §2.6. Tests: `frontend/tests/unit/pages/Engines/EnginesPage.test.tsx`, `components/engineStatus.test.ts`, `components/EngineCard.test.tsx` (R1 revert-checked). |
| 1.13.1  | 2026-12-23 | **An engine change reaches enqueue at once (#508).** `VoiceBridge.update_engine_settings`, `clear_engine_setting`, `verify_engine` and `run_test` (the Engines page Test button, which verifies on the TTS Server) clear the registry cache when they return (or raise), and a registry fetch that started before a clear no longer stores its result (a generation counter in `registry.py`). Before, enabling or verifying an engine and queueing straight away was refused as disabled until the 5 s cache expired. Tests: `tests/engines/test_registry_cache.py` (revert-checked). |
| 1.13.0  | 2026-12-23 | **Saving engine settings verifies again, and turning an engine on keeps its verification (#568).** The settings hash in an engine's saved verification no longer includes the `enabled` switch, and settings that hold nothing but the switch (or computed values) hash as `"none"`, the same as no settings file; so an engine verified and then turned on (or off) stays verified at the next TTS Server start, including an engine verified before any setting was saved. Before, every engine enabled after verifying showed as unverified after a restart. A `state.json` saved with the old hash (`enabled` included, with any value or none) is accepted when only that difference remains, and its metadata is rewritten in the new form (`legacy_settings_hashes`; a failed rewrite is logged and the engine stays verified). `PUT /engines/{id}/settings` now returns `verification_cleared` (true when a setting other than `enabled` changed). The Engines page runs verification itself after a save that cleared it and shows the progress and result on the engine card (Save stays busy while it runs; a result is shown only while the engine data agrees with it); the card says "Needs verification" with the reason whenever the engine is `unverified`; the settings form and its fields stay visible while unverified (the plugin `x-ui` flags `hide_settings_when_unverified` and a field's `hide_when_unverified` are ignored wherever `JsonSchemaForm` renders engine settings, the Voices settings panel included); and the Engines page shows the same needs-verification notice as the app-wide banner, from one shared rule (`needsVerification`: enabled and `unverified`). The notice gives the reason from `verification_error` when `health_message` is empty. Tests: `tests/tts_server/test_settings_reverify.py`, `frontend/tests/unit/pages/Engines/components/EngineCard.test.tsx`, `frontend/tests/unit/app/EngineVerifyBanner.test.tsx`, `frontend/tests/unit/pages/Engines/EnginesPage.test.tsx` (R1 revert-checked). |
| 1.12.1  | 2026-12-23 | **Refresh during a render says why (#560).** When `POST /api/engines/refresh` answers 409 because a render is running, the Engines page shows the server's reason instead of the generic "Plugin refresh failed.", which stays for other failures. |
| 1.12.0  | 2026-12-23 | **The engine test result lives in plugin data (#477).** `POST /api/engines/{engine_id}/test` wrote `last_test.json` into the installed plugin folder (`tts_<id>/assets/`), which can be a pinned checkout and ignores a `PLUGIN_DATA_DIR` redirect. Studio now writes and reads it at `PLUGIN_DATA_DIR/<engine_id>/last_test.json` (`app/engines/test_metadata.py`, id validated first); `describe_registry` reads it from there for `last_test`. Uninstall (`DELETE /engines/{engine_id}` on the TTS Server) deletes that file with the plugin folder, so a reinstall never shows the old install's result; the engine's `settings.json` in the same directory is kept. A result left in an old plugin folder is no longer read; the next test writes a new one. The SDK still writes the test audio to the plugin's `assets/test_output.wav` (engine side, unchanged). Tests: `tests/api/test_api_engines.py::test_engine_test_writes_last_test_into_plugin_data_not_plugin_folder`, `tests/engines/test_bridge_tts_server.py::TestBridgeDescribeRegistry::test_describe_registry_enriches_with_test_metadata`, `tests/tts_server/test_builtin_uninstall.py::test_uninstall_drops_the_engine_test_result_but_keeps_settings` (R1 revert-checked). |
| 1.11.0  | 2026-12-21 | **Website row in an expanded official plugin.** The Engines page reads `GET /api/engines/registry` and, for an official plugin (`tts_<engine_id>`), shows a `Website` row in the expanded card using the registry `homepage` (else `repo_url`). Only http(s) addresses become links, opened with `rel="noopener noreferrer"`; the compact row shows no link. |
| 1.10.0  | 2026-12-21 | **Engines page says when this machine cannot run local engines well (#365).** `GET /api/system/hardware` returns `{system, machine, has_nvidia_gpu, notice}` from `app/engines/system_hardware.py` (detection runs on call, never at import). `notice` is `intel_mac` on macOS without arm64, `no_gpu` on Linux or Windows when `nvidia-smi` is missing or fails (an AMD card counts as none, matching the CPU torch fallback in `run.sh`), else null. The Engines page (`HardwareNotice`) shows one note at the top from the code alone, never an engine id: Intel Mac (warning tone) and no graphics card (information tone). The consent dialog for a GitHub install also shows the repo URL it installs from (`source_url`). Tests: `tests/api/test_system_hardware.py`, `frontend/tests/unit/pages/Engines/HardwareNotice.test.tsx`, `PluginTrustConsent.test.tsx`, `tests/engines/test_plugin_template_lifecycle.py`. |
| 1.9.0   | 2026-12-18 | **Install source is shown, installed registry engines say so, and CI checks each pin (#390).** `POST /api/engines/preview_github` adds `official`: true only when the URL is a registry entry and the TTS Server's preview reports it staged that pinned commit (its GitHub preview now returns `commit`, set only for a pinned stage), so an older TTS Server that ignores the pin never earns the label. The consent dialog (`PluginTrustModal`) shows a source line from it: official (reviewed version, pinned commit) or community (not reviewed, latest code); a zip import has no source and shows none. A registry card whose `id` matches an installed engine (`tts_<engine_id>`) shows Installed instead of Install. `scripts/check_registry_pins.py` (CI job Validate plugin manifests) reads `manifest.json` from each entry's repository at its pinned commit and fails when the commit or file is missing, the commit is not on the repository's default branch (GitHub compare API; raw files also serve pull-request-only commits the installer cannot fetch), `tts_<engine_id>` differs from `id`, `version` differs, `distribution.git_url` names another repository, or `distribution.official` is not true. ElevenLabs moves to 1.0.1 (manifest now `official: true`). |
| 1.8.2   | 2026-12-18 | **Stock-voice engines pick a voice when a voice is created.** Creating a voice always saves the chosen engine (`POST /api/speaker-profiles/{name}/engine`, previously skipped for the first ready engine, which left the profile with no engine) and always refreshes the voice list. For an engine whose manifest declares the `stock_voices` feature (never by engine id) the New Voice and Add Variant dialogs show the voice picker instead of sample upload, and the choice is saved through `POST /api/speaker-profiles/{name}/voice-asset-id` after the engine is set (for a variant, on the profile name the create call returns). The variant panel shows the picker directly and hides the Samples and Build stepper for such an engine. The Script engine select shows a selected "Choose an engine" placeholder while a profile has no engine. |
| 1.8.1   | 2026-12-17 | **Upgrade leftovers and stale manifest caches.** An install target folder with no `manifest.json` (for example `__pycache__` left after an upgrade removed tracked engine files) is treated as absent and removed before the 409 check, in preview, zip import and confirm; a folder with a manifest, a symlink, or a folder outside the plugins dir still gives 409. The Studio process caches manifests (`app/engines/behavior.py`), so the install, import, refresh and remove routes call `clear_manifest_caches()` after the TTS Server succeeds, and dot-prefixed staging folders are never read as installed engines. |
| 1.8.0   | 2026-12-17 | **Voxtral and ElevenLabs leave the checkout and install from their own repos (#204, #407).** `tts_engines/tts_voxtral` and `tts_engines/tts_elevenlabs` are removed; the official registry names `senigami/studio-tts-voxtral` and `senigami/studio-tts-elevenlabs`, each pinned to a full commit, and the Engines page installs them through preview then confirm like any GitHub plugin. An installed engine lands in `tts_engines/tts_<id>/` (the plugins directory, `PLUGINS_DIR`), which git ignores except for the bundled engines (`tts_xtts`, `tts_mixed`; `tests/engines/test_installed_engines_are_untracked.py`). Host manifest reads (`app/engines/behavior.py`) use `PLUGINS_DIR` so an installed engine is found where it landed. Settings stay in `plugin_data/<engine_id>/settings.json` and voice profiles keep their `engine` field, so both apply again after an install; until then the UI says the profile's engine is not installed and points to the Engines page (`resolveVoiceEngineStatus`, the Voice Lab engine field). `tests/tts_server/test_official_install_e2e.py` runs the full registry install (preview, confirm, load, restart) against a local repository; the real shipped entries were installed once from GitHub into a scratch data directory. Each engine's own tests, including its import-cleanliness gate, live in its repo. |
| 1.7.0   | 2026-12-17 | **Official registry is a versioned JSON file, and an official install is pinned.** `app/engines/official_registry.json` replaces the in-code empty list. It declares `"registry_version": "1.0"` and a `plugins` list; the loader (`app/engines/official_registry.py`, `load_registry`) validates it when called (never at import) and raises `RegistryError` naming the entry: each entry needs `id` (`tts_<name>`), `name`, `summary`, `trust_level: "official"`, `repo_url` (https GitHub URL under an owned account, today `senigami`), `commit` (full 40-character lower-case SHA, never a branch or tag) and `version`; `homepage`, `docs_url`, `icon`, `tags`, `compatibility`, `requirements` and `min_studio` are optional. `GET /api/engines/registry` serves the validated entries (the shape the Engines page already reads) and answers 500 with a fixed message when the file is invalid. `POST /api/engines/preview_github` looks the URL up in the registry: an official repo is staged at its pinned commit (`commit` passes through `VoiceBridge` and the TTS Server's `POST /plugins/preview_github`; staging clones without a checkout, detaches at the SHA and reads HEAD back, 400 when the commit is missing from the repo), any other URL stages the default branch as before. `scripts/validate_plugin_manifests.py` also validates the registry file. The shipped file is empty until Phase B of #407 publishes the Voxtral and ElevenLabs repos and pins their commits. The import-boundary rule below now covers `tts_voxtral` too (see plugin-contract.md 1.15.0). |
| 1.6.0   | 2026-12-17 | **ElevenLabs engine and stock voices.** New bundled cloud engine `tts_elevenlabs` (key-only setup: verify checks the account and reports the characters left, the Engines-page test speaks with the account's first premade voice and needs no sample file, so `tests/engines/test_bundled_engine_verify_assets.py` now names it, and `tts_mixed`, in an explicit no-asset list and fails any other engine that skips the shared flow). New TTS Server route `GET /engines/{id}/voices` and app route `GET /api/engines/{id}/voices` for engines declaring `stock_voices` (see plugin-contract.md 1.14.0). |
| 1.5.0   | 2026-12-17 | **Verification that always has a test asset, and a reason when it is lost.** Every bundled engine that uses the shared `run_test` flow ships at least one file from its own `asset_search_order` in its `assets/` folder (enforced by `tests/engines/test_bundled_engine_verify_assets.py`); `tts_voxtral` ships `assets/sample.mp3` (a short MP3 voice sample) so Voxtral verifies with no voice from the user's library, and its `.gitignore` tracks exactly that file while generated audio (`test_output.wav`) stays ignored. When `plugin_loader` drops a saved verification because the plugin version, requirements hash or settings hash no longer matches, it sets `verification_error` to a plain reason (updated, requirements changed, or settings changed) that surfaces as the engine's `health_message`. Studio shows one dismissible banner on app open for enabled engines whose status is `unverified` (see site-shell-and-book-pipeline.md §2.6). Engine-problem messages (not enabled, needs setup, needs verification) point to the Engines page, not Settings. |
| 1.4.0   | 2026-12-15 | **Server lifecycle hardening.** The watchdog loop is Event-based: `restart()` stops the old loop, waits for its thread and starts a new one, so a manual restart leaves a running server (it used to return "already running" and leave it dead). A failed first spawn registers the watchdog anyway and the loop retries on the normal restart schedule; `shutdown_event` calls `stop_watchdog()`. XTTS warm workers wrap the inference script in a parent-watch bootstrap and exit when the TTS server dies. `POST /plugins/refresh` (TTS Server) and `POST /api/engines/refresh` (Studio) answer 409 while any synthesis or job is active, leaving the old plugins loaded. Plugin module import runs under `_IMPORT_TIMEOUT_SECONDS`; a plugin that exceeds it is reported as failed and the rest still load. |
| 1.3.2   | 2026-12-09 | Retired the four `app/studio_plugin_sdk/{_import_utils,context,errors,plugin_utils}.py` submodule shims (consumers import `studio_plugin_sdk.*` directly; only `app/studio_plugin_sdk/__init__.py` remains for `BaseVoiceEngine`), renamed the Voxtral host adapter's `get_speaker_wavs` alias to `get_profile_wavs`, and documented ZIP member path preflight and `.import_<32 hex>` scratch cleanup on boot. |
| 1.3.1   | 2026-10-03 | `SDK_VERSION` reference updated from `"1.2"` to `"1.3"` (additive optional `TTSResult.exception`, see plugin-contract.md 1.13.0). |
| 1.3.0   | 2026-08-24 | SDK module list corrected (was missing `engine_adapter`, `engine_models`, `engine_errors`, `text`) and `SDK_VERSION` corrected from stale `"1.0"` to `"1.2"`; import-boundary rule tightened for `tts_xtts`'s `plugin/studio/` extraction targets to ZERO `app.*` imports at any position (was module-level-only), with the older module-level-only rule kept for `tts_voxtral`, which has not been migrated (#200 C5). |
| 1.2.0   | 2026-07-16 | SDK dependency inversion: `studio_plugin_sdk/` is a real top-level package (`SDK_VERSION = "1.0"`); `app/engines/voice/sdk.py`, `app/engines/voice/base.py` (StudioTTSEngine), and `app/studio_plugin_sdk/*` are re-export shims; the `sys.modules` alias hack in the plugin loader is gone. Documented the plugin import boundary and the `built_in: true` exception (`tts_mixed`: in-tree only, `app.*` imports allowed, uninstall returns 403). |
| 1.1.3   | 2026-07-16 | Manifests gained an optional shape-validated `distribution` block (standalone-repo source; plan 05 §1.2) — full contract documented in `plugin-contract.md` v1.7.0. In-tree `tts_xtts`/`tts_voxtral` manifests now carry blocks matching the official registry's repo URLs. |
| 1.1.2   | 2026-07-04 | Added note distinguishing the runtime engine registry cache from the marketplace/catalog registry (doc 05 / `official_registry.py`), with a pointer to the marketplace-UI prior-art research doc; corrected the note's initial "in-process registry" wording (it is a Studio-side cache over the TTS Server's `GET /engines`; engine code never runs in Studio's process) |
| 1.1.1   | 2026-06-16 | Corrected "Engine registry cache" section: `_load_local_registry()` returns `{}` unconditionally (`@lru_cache`); there is no local manifest parsing; the fallback is an empty registry, not a locally parsed manifest list; dropped the MUST-NOT-empty claim |
| 1.1.0   | 2026-06-15 | Added official plugin registry and GitHub repository preview/staging flow |
| 1.0.0   | 2026-06-10 | Initial canonical spec |

---

## Overview

Studio 2.0 runs a dedicated **TTS Server** subprocess (`tts_server.py`) that hosts all
engine plugins. Studio's main process communicates with it over HTTP; engine code never
executes inside Studio's process. This isolation is load-bearing: it protects Studio
from engine-specific dependency conflicts (notably XTTS's separate venv) and from
engine crashes bringing down the UI server.

Ownership split — these boundaries MUST NOT bleed into each other:

| Boundary | Owner |
|----------|-------|
| Server process lifecycle (spawn, restart, circuit-breaker) | `app/engines/watchdog.py` |
| Voice/synthesis request routing | `app/engines/bridge.py` (`VoiceBridge`) |
| Plugin discovery, loading, status | `app/tts_server/plugin_loader.py` |
| Engine registry cache (Studio side) | `app/engines/registry.py` |

---

## TTS Server endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Per-engine health; returns 207 when any engine is `needs_setup` or `invalid_config` (an `unverified` engine alone still returns 200) |
| GET | `/ready` | Cheap readiness probe (no engine detail) |
| GET | `/engines` | All loaded plugins with metadata (each entry as `/engines/{id}`) |
| GET | `/engines/{id}` | Single engine detail; includes `model_warm` (true, false, or null when the engine has nothing to load) |
| GET | `/engines/{id}/settings` | Persisted settings dict for engine |
| PUT | `/engines/{id}/settings` | Update settings; validated against `settings_schema()`. Returns `{ok, settings, verification_cleared}`; `verification_cleared` is true when the save changed a setting other than `enabled` and so dropped the engine's verification |
| DELETE | `/engines/{id}/settings/{key}` | Clear a read-only setting |
| POST | `/synthesize` | Generate audio; requires `status="ready"` |
| POST | `/preview` | Lightweight test synthesis |
| POST | `/engines/{id}/plan` | Query preferred chunking plan for a text body |
| POST | `/engines/{id}/verify` | Run verification test |
| POST | `/engines/{id}/install` | Install missing pip dependencies |
| GET | `/engines/{id}/data-size` | Return deletable byte size under `plugin_data/{id}/` (skipping kept settings/state files and symlinks) |
| DELETE | `/engines/{id}` | Uninstall a plugin (`delete_data=true\|false`, default `false`); Studio route refuses with 409 while any job is active |
| POST | `/plugins/refresh` | Hot-reload all plugins from disk; 409 while a synthesis is running (old plugins stay loaded) |
| POST | `/plugins/import` | Upload and stage a plugin `.zip` |
| POST | `/plugins/preview` | Inspect a staged plugin before confirming |
| POST | `/plugins/preview_github` | Clone and inspect a GitHub plugin repository before confirming |
| POST | `/plugins/confirm/{token}` | Promote staged plugin to active |
| POST | `/plugins/update` | Replace an installed plugin with a pinned commit (`engine_id`, `git_url`, `commit`, `version`); see "Plugin updates" |
| DELETE | `/plugins/staging/{token}` | Discard a staged import |
| GET | `/engines/{id}/requirements` | List missing pip deps for an engine |
| GET | `/engines/{id}/voices` | An engine's own voices (engines declaring `stock_voices`); 404 otherwise |
| GET | `/engines/{id}/usage` | An engine's account usage (engines declaring `account_usage`), validated; 404 otherwise; 502 `usage_unavailable` when the lookup fails |
| POST | `/tasks/{task_id}/cancel` | Cancel an in-flight synthesis task |

---

## Engine status states

Every loaded plugin is always in exactly one status:

| Status | Meaning |
|--------|---------|
| `needs_setup` | `check_env()` returned `False`, or required pip deps are missing |
| `invalid_config` | Manifest failed validation, or `entry_class` import raised an exception |
| `unverified` | `check_env()` passed and deps satisfied, but `run_test()` has not yet succeeded |
| `ready` | `check_env()` passed, deps satisfied, and `run_test()` succeeded |

**MUST:** Synthesis (`POST /synthesize`) MUST be rejected unless the engine's status
is `ready`. Any other status returns an error before engine code is called.

Status transitions are forward-only within a session except when settings change
(which resets `ready` → `unverified`) or when `check_env()` fails a periodic recheck
(which resets to `needs_setup`).

---

## Verification flow

Verification establishes that an engine can produce audio end-to-end before Studio
trusts it for production work.

1. `check_env()` MUST return `(True, _)` — if it does not, verification is blocked and
   an actionable message is surfaced to the user.
2. `run_test()` executes a full synthesis round-trip using the engine's bundled
   `test_sample` and `test_text` assets (declared in `manifest.json`).
3. On success: result metadata and a hash of the plugin state are persisted to
   `PLUGIN_DATA_DIR/<engine_id>/state.json`. Status advances to `ready`.
   `run_test()` reads its reference voice from the plugin's own `assets/` folder, so
   verification never depends on a voice in the user's library. The SDK writes its output
   to `PLUGIN_DATA_DIR/<engine_id>/test_output.wav`, never into the plugin folder.
   Studio records the latest test result in `PLUGIN_DATA_DIR/<engine_id>/last_test.json`,
   never in the plugin folder.
4. **Verification invalidation:** a saved verification is also dropped at load when the
   plugin version, `requirements.txt` hash or settings hash differs from the saved
   metadata; the loader records the reason in `verification_error` so the user is told
   why. The settings hash leaves out read-only computed values and the `enabled` switch
   (nothing left hashes as `"none"`, like no settings file): turning an engine on or off
   MUST NOT drop its verification. **Settings invalidation:**
   a `PUT /engines/{id}/settings` call that changes any setting other than `enabled`
   resets the engine from `ready` to `unverified`, answers `verification_cleared: true`,
   and MUST prompt re-verification before synthesis is allowed. The Engines page answers
   that by running verification at once and showing its progress and result on the
   engine card; the settings form stays visible while the engine is unverified.
   `run_test()` is a real synthesis, so an engine that loads a model pays that load first
   when the model is cold. XTTS verification runs with the engine's saved settings (its
   `run_test` takes `settings`), so it honours Keep Model Loaded and its idle time like a
   render: with Keep Model Loaded on, verification and renders share the warm worker pool
   and a warm model answers at once; with it off, verification loads the model in a
   one-shot process. An idle time of 0 means the warm worker never unloads on idle (#622).
   While an engine row verifies an engine whose `model_warm` is false (read again from the
   server when the verification starts), the row says the model is loading. The Verify now
   banner and the "No engine is on" callout say the same while they verify such an engine,
   from the engine list they already hold.
5. `verify` vs `run_test`: `verify(req)` is a lightweight, request-scoped readiness
   check (MUST NOT render audio); `run_test()` is the full self-contained test and is
   the gate for `ready` status.

---

## First start: bundled engines

A bundled engine that needs verification (XTTS) would otherwise start off after a fresh
install or an upgrade, so nothing renders until the user finds the Engines page. At first
start Studio checks it in the background instead (#635, ADR-0016).

- **Which engines:** `FIRST_START_ENGINE_IDS` in `app/engines/engine_ids.py` (today only
  `xtts`). Studio owns the list; a manifest cannot opt itself in, since that would let any
  installed plugin run its self-test at every boot. Queue, routes and UI never name it.
- **When:** `boot_studio()` starts the check on the daemon thread `EngineFirstStart` once
  `boot_tts_server()` reports the TTS Server started. Boot, startup recovery and the
  server's READY handshake never wait on it. Importing `app.engines.first_start` starts nothing.
- **What, per engine** (read through `VoiceBridge.describe_registry()`), in order:
  1. the user already chose (a stored `user_choice`): leave it;
  2. this engine version was already handled (a stored `engine_version` equal to the
     installed one): leave it, so an ordinary restart does nothing and an upgrade runs again.
     The exception is `verify_failed` with fewer than 3 `failed_checks`: check it again, since
     the computer may have been offline while the model was downloading;
  3. its plugin settings hold `enabled: false` (switched off before this record existed;
     only the user's switch writes it): record `user_off`, leave it;
  4. already on: record `already_on`;
  5. status not `ready` or `unverified` (not installed or not set up): record nothing,
     look again at the next start;
  6. not verified: `VoiceBridge.verify_engine(id, timeout=...)` with a two-hour limit, since this check can include
     the model download. Every other bridge call, a manual Verify included, keeps the client's 300 second limit. A failure leaves it off and, if Studio is still
     running 30 seconds later, records `verify_failed` and adds one to `failed_checks`. Quitting
     ends the engine process first, so without the wait every quit would count as a failure. A
     call that raises (a timeout, a lost connection) records nothing; the TTS Server keeps `verification_error`, which the Engines page shows
     as it does for a manual verify (in memory, so until the next TTS Server start);
  7. turn it on with `VoiceBridge.update_engine_settings(id, {"enabled": true})`, unless a
     user choice arrived while the verify ran, and record `enabled`. An error here records
     nothing, so the next start tries again.
- **The user's choice:** `PUT /api/engines/{id}/settings` with an `enabled` key, after the
  save succeeds, stores `user_choice` for that engine (any engine; the route never branches
  on the id). From then on first start never touches that engine. The route's save plus
  that record, and first start's last check plus its switch-on, hold one lock
  (`first_start.user_choice_guard()`), so a switch never lands between them.
- **What pages see:** every engine in `GET /api/engines` and in `/api/home` `engines` carries
  `first_start`: `null`, or `{"version": 1, "state": "checking"|"failed", "error": str|null}`.
  `first_start.py` owns it in memory (`attach_first_start`); importing the module starts nothing.
  `checking` is set once the skip checks pass, before the verify. `failed` is set as soon as the
  verify returns not ok, before the 30 second wait, with the verify's message; a call that raises
  also ends in `failed`, with `error` null. `checking` never outlives the check. It clears when
  the engine is turned on or the user switches it. After a restart, a stored `verify_failed` for
  the same engine version reads as `failed` while the engine is off and no user choice is stored.
  Each change sends one `system.events` message (live-events.md). No percent and no time are
  reported: neither is known.
- **Leave it off:** beside Try again on the failed callout. It saves `enabled: false` through
  the settings route, which records the user's choice (above), so the callout is not shown again.
- **Try again:** `POST /api/engines/{id}/first-start/retry` starts the check again on its own
  thread and returns at once, with the engine already `checking`. It ignores the failed-check
  count; a user choice still wins. 404 for an engine first start does not own.
- **Newest check only:** each check holds its own token. A check that is no longer the newest (Try
  again was pressed, or a Verify by hand passed) changes neither the shown state nor the stored
  record, even if it is still waiting out its 30 seconds.
- **Verify by hand:** a passed `POST /api/engines/{id}/verify` while no check is running clears a
  failed state and the stored failure, and sends `cleared`. The engine stays off until the user
  turns it on or the next start does.
- **Refusals:** while `first_start` is set, the render and voice routes answer with "{name} is
  getting ready. Voices turn on by themselves." or "{name} couldn't get ready. Voices can't speak
  yet." While the engine server is unhealthy and restarts, render routes answer 503 "Engines are
  still starting. Try again in a moment." and never call an engine disabled.
- **Download size:** the optional manifest field `resource.download_mb` (plugin-contract.md).
- **Pages:** Welcome, Engines, Cast, Contents, Voices and the voice pickers say the engine is
  getting ready, or that it failed with a way to Engines, using its `display_name`. None of them
  branches on an engine id.
- **One verify at a time:** the TTS Server's `POST /engines/{id}/verify` runs one
  verification per engine at a time; a Verify click during the first-start check waits for
  it, then runs, so the model never loads twice and `test_output.wav` has one writer.
- **Tests:** conftest turns `boot.run_engine_first_start` off for every test not marked
  `engine_first_start`, so boot tests leave no thread writing settings behind.
- **Record:** the Studio setting `engine_first_start`:
  `{"version": 1, "engines": {"<id>": {"user_choice"?: bool, "engine_version"?: str,
  "outcome"?: "enabled"|"verify_failed"|"already_on"|"user_off", "failed_checks"?: int,
  "at"?: ISO time}}}`. `failed_checks` is present only with `verify_failed`; without it, that
  outcome counts as one failure.
  Missing or null reads as an empty version 1 record. Any other version or shape is not
  read: first start does nothing and the record is left as it is. Writes are a
  read-modify-write under the state lock (`state.update_setting_entry`).

---

## Hot-reload / plugin import flow

Plugins can be installed at runtime without restarting the server.

Studio exposes an owner-controlled official plugin registry at
`GET /api/engines/registry`. Registry entries are metadata only: they identify trusted
known plugin repositories, compatibility, summary text, tags, docs/homepage URLs, and
requirements. The registry does not execute plugin code. Installing a registry entry uses
the same GitHub repository preview/staging flow as a pasted GitHub URL.

### Upload and staging

1. Client uploads a `.zip` to `POST /plugins/import`.
2. Server validates the zip before extraction:
   - No member name may contain a backslash or begin with a forward-slash (path
     traversal prevention).
3. Zip is extracted to a staging directory `.preview_<token>` inside `plugins_dir`.
4. A post-extract containment walk verifies every extracted file path resolves under
   the staging dir; any file outside is an error and the staging dir is deleted.

### GitHub repository staging

1. Client submits a GitHub repository URL to `POST /plugins/preview_github`.
2. Server accepts only canonical `https://github.com/<owner>/<repo>` or `.git` URLs.
   Credentials, query strings, fragments, alternate hosts, and open GitHub search are not
   part of the v2.0 release flow.
3. Server runs a shallow `git clone --depth 1` into a `.preview_<token>` staging
   directory with a bounded timeout.
4. The cloned repository MUST NOT contain symlinks. Any symlink causes the preview to be
   rejected and the staging directory deleted.
5. The staged repository manifest is validated with the same manifest validator used by
   plugin discovery. A preview token is issued only when the manifest matches the loader
   contract and the target `tts_engines/tts_<engine_id>` folder is not already present.

### Validation and preview

5. Server validates the manifest and returns a token and preview data (display_name,
   engine_id, version, dependency list with `REMOTE` badges for non-local packages) to Studio.
6. Plugin code MUST NOT be imported or executed before user confirmation.

### User confirmation

7. Studio presents the `PluginTrustModal` with the dependency list.
8. On confirm: Studio calls `POST /plugins/confirm/{token}`. Server moves the staging
   directory to the final plugin folder and calls `refresh()`.
9. On cancel: Studio calls `DELETE /plugins/staging/{token}`. Server deletes the
   staging directory immediately.

### Orphan cleanup

Startup orphan sweep: any `.preview_*` directories left in `plugins_dir` from a
previous crash are deleted during boot before plugin discovery runs.

**MUST NOT:** The staging directory path MUST NOT be exposed to the plugin's own code
during the validation phase.

Open GitHub topic search/browse is post-v2 unless explicitly promoted. It MUST NOT be
treated as a prerequisite for the release registry or pasted-URL install path.

An `.update_backup_<folder>` directory left by an interrupted update is resolved before
plugins load (and again in the same sweep): when the plugin folder has no `manifest.json`, or
still carries the `.studio_unverified` marker (it never loaded), the backup is renamed back;
otherwise the backup is deleted. A backup without a `manifest.json` is never swapped in, even when the
plugin folder is gone; it is deleted as what a cut-short delete leaves.
A backup that is a symlink is unlinked, and what it points at is left alone.

Plugin, backup and scratch folders (update, install, startup recovery, uninstall) are all deleted by
`plugin_staging.delete_tree`, which clears a read-only flag and retries (Windows refuses to delete git's
read-only object files). It changes no permission outside the folder and follows no link. A backup is
renamed to a `.preview_<hex>` scratch name before it is deleted, so one that cannot be deleted does not
block the next update; startup sweeps it.

### Official registry file

`app/engines/official_registry.json` is the registry (`registry_version` `"1.0"`).
"Official" is two checks made when the file is read: the repository is owned by this
project, and the entry pins an exact commit. An entry that fails either makes the
whole file invalid; the route then answers 500 and a pasted official URL falls back to
the community install path (consent dialog, no pin). See the 1.7.0 changelog row for
the entry fields and the pinned-staging behaviour.

**Logos.** An entry may carry an optional `logo`: the name of an image in
`app/engines/registry_logos/`, shipped with Studio. It is checked when the registry is
read (`registry_logo_file`): a plain lower-case file name ending in `.svg` or `.png`,
joined with `secure_join_flat`, an existing file inside that folder (a link that leaves
it is refused), at most 64 KB. A value that fails any check is removed from the entry
with a warning; the entry and the registry stay valid. This also covers a downloaded
copy of the registry that names an image this Studio does not ship. The field is
optional and unknown fields were always ignored, so `registry_version` stays `"1.0"`;
raising it would make every released Studio refuse the downloaded list.

**Platforms.** An entry may carry an optional `platforms`: a non-empty list naming the
systems it works on, from the fixed set `macos`, `windows`, `linux`, with no name twice.
Without the field the entry works on every system. Any other shape or name makes the
registry invalid, with the entry named, like any other field error; a new system name
therefore needs a Studio release that knows it before a list may use it.
`entries_for_this_system` keeps the entries whose list names the system of the computer
running Studio (`sys.platform`: `darwin` is `macos`, `win32` is `windows`, `linux` is
`linux`; on any other system only entries without the field are kept). The server
decides, never the browser: the server is what runs the engine. `GET
/api/engines/registry` applies it, so "Available to add" never offers an engine that
cannot work here. The pin lookup (`pinned_commit_for`), the logo route and the update
list read the unfiltered registry: hiding an entry must not turn its repository into a
community install, and an installed plugin still gets its updates. Nothing branches on
an engine id. `registry_version` stays `"1.0"` for the same reason as for logos.
Released Studios that do not read the field would show a system-specific entry
everywhere, so such an entry sets `min_studio` to the first Studio that reads
`platforms`; those Studios then leave it out of a downloaded list.

`GET /api/engines/registry/{id}/logo` takes only a registry id, finds the file from the
checked entry (never from the request) and sends it with a fixed content type,
`X-Content-Type-Options: nosniff` and, for SVG,
`Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`. An unknown
id, or an entry with no logo, answers 404. `GET /api/engines/registry` adds `logo_url`
to each entry that kept its logo. The Engines page shows a logo only in an `img` tag,
never as inline SVG, on a light tile in both themes: the installed plugin's own
manifest logo first, then the registry logo, then the first letter of the name. This
holds for "Available to add", the updates group and installed engines, and nothing
branches on an engine id. The marks are trademarks of their owners and are listed in
`THIRD_PARTY_NOTICES.md`; a vendor whose terms do not allow the use keeps the letter.

### Plugin updates

**Where a newer version comes from.** Only the reviewed registry. Studio downloads the
released copy of `official_registry.json` from this project's repository (`main`
branch, `app/engines/plugin_updates.py`, `REMOTE_REGISTRY_URL`) and stores it in app
settings under `plugin_update_check` (record `version` 1: `attempted_at`, `checked_at`,
`registry`, `failed`). The download passes the same checks as the shipped file (owned
repository, exact commit) when it is stored and again each time it is read; a copy that
fails is ignored. The list in force (`get_official_registry`) is the shipped file with
an entry replaced when the downloaded one has a higher `version` and its `min_studio`,
if any, is not above this Studio; reviewed engines the shipped file lacks are added. So
a new install and an update get the same pinned commit.

**When it downloads.** `POST /api/engines/updates/check` downloads when 24 hours have
passed since the last attempt (a failed attempt counts), or at once with
`{"force": true}` (Check now). The Engines page calls it once when it opens. Nothing
downloads at import, at boot or on a timer, and `GET /api/engines/updates` never
downloads. Both answer `{status_version: 1, updates: [{engine_id, name,
installed_version, available_version, whats_new}], checked_at, last_check_failed}`;
the check adds `downloaded`. Community plugins and bundled engines are never listed:
a community plugin has no reviewed version, and bundled engines update with Studio.

**Updating.** `POST /api/engines/{id}/update` first holds the engine
(`VoiceBridge.hold_for_update`): until the request ends, `is_engine_enabled` is false
for it, so a request to queue work on that engine is refused (409, "<Engine> is being
updated. Try again when the update has finished."). Only then does it look at the
jobs, so work that began earlier is seen and none can begin during the clone. It
answers 404 when the engine has no
update and 409 while any job is active, then calls the TTS Server's
`POST /plugins/update` with the entry's `repo_url` and `commit`. The server refuses a
bundled engine (403), an engine that is not installed (404), and any update while a
synthesis is running (409). It stages the pinned commit exactly as an install does,
refuses a checkout whose manifest names another engine (400), one whose version is not the
promised `version` (sent with the request) or is not above the installed one (409), and one whose
requirements are not already satisfied (409; environment markers and version specifiers count, and a
requirements file that cannot be read refuses. At load a version outside its range is only a logged
warning naming package, range and installed version): new packages are only installed through
the reviewed install dialog, so such an update means uninstall and add again. It then
shuts the old engine down, renames its folder to `.update_backup_<folder>`, renames the
staged checkout into place and loads it. The staged folder carries `.studio_unverified`,
removed once it has loaded, and the backup is deleted only after that. If the new version does not
load, or anything else fails after the engine was unlisted, the new
folder is renamed to a `.preview_<hex>` scratch name, the backup is renamed back, the scratch folder is
deleted and the old version is loaded again (startup recovery uses the same order, so a process killed at
any step leaves a folder the next start can load; that name is never loaded and is swept at startup)
(500, "The update failed, so the version you had was put back."). If the backup
cannot be renamed back or loaded, the engine's place in the list is still released and
the answer is 500, "The update failed and the version you had could not be put back.
Restart Studio; if the engine is still missing, add it again. Your settings and keys
are kept." Startup puts an interrupted backup back. The Engines page offers an update only for an
entry that can run on this computer (`platforms`). Settings, keys and
voices live in `plugin_data/<id>/` and are not touched. The passed check is tied to
the plugin version, so an updated engine is unverified; the page runs the check again
for an engine that had passed.

**MUST NOT:** An update MUST NOT install code from anywhere but the commit the
registry in force pins, and MUST NOT run while a synthesis is running.

---

## Watchdog and server lifecycle

`app/engines/watchdog.py` owns the TTS Server process lifecycle exclusively.

| Phase | Behaviour |
|-------|-----------|
| Spawn | Starts `tts_server.py` as a subprocess with a new access token on stdin (`security.md`); waits for `READY:{port}` line on stdout |
| Heartbeat | Polls `GET /ready` on a fixed interval, with the access token; failure increments circuit-breaker counter |
| Restart | On failure, watchdog restarts the process after a back-off delay; circuit-breaker halts restart after a threshold |
| First-spawn failure | The watchdog is registered before the first spawn, so a failed spawn is retried by the loop on the restart schedule and `stop_watchdog()` can still reach it |
| Manual restart | `restart()` sets the loop's stop Event, waits for the old thread, then starts a fresh loop and server; the restart cannot be mistaken for "already running" |
| Shutdown | Studio `shutdown_event` calls `stop_watchdog()`, which stops the loop and terminates the server process |

**Plugin refresh and load:** a refresh shuts down the loaded engines, so both the Studio route
and the TTS Server route refuse (409, "a render is in progress") while any job or synthesis is
active; the old plugins stay loaded. Each plugin module import runs under
`_IMPORT_TIMEOUT_SECONDS` (`app/tts_server/plugin_loader.py`); on timeout that plugin fails to
load and the others load normally.

**MUST:** The watchdog MUST be started only from `boot_tts_server()` in `app/core/boot.py`.
Importing `watchdog` MUST NOT start the process.

**MUST NOT:** Orchestration code, queue code, and route handlers MUST NOT directly
manage the TTS Server process. All lifecycle control flows through the watchdog.

---

## Engine registry cache (Studio side)

> Note: this is the Studio-side runtime cache of *installed, running* engines (fetched
> from the TTS Server's `GET /engines` — engine code never runs in Studio's process),
> distinct from the owner-controlled marketplace/catalog registry
> (`app/engines/official_registry.py`; browse/install of not-yet-installed
> engine plugins), covered by this spec and `plugin-contract.md`.

`app/engines/registry.py` maintains a Studio-side cache of the engine list fetched
from `GET /engines`.

- Cache TTL: **5 seconds**.
- Saving or clearing an engine setting, and verifying or testing an engine, clear the cache
  (`VoiceBridge`), so enqueue sees the change at once. A fetch that started
  before a clear does not store its result (#508).
- On empty result from the server (e.g. server restarting): falls back to an empty
  registry (`_load_local_registry()` returns `{}` unconditionally — no local manifest
  parsing is performed). Callers must tolerate an empty engine list while the server
  is unreachable.
- Queue code, route handlers, and VoiceBridge consume only the registry API; they
  MUST NOT call `GET /engines` directly.

---

## Currently shipped plugins

| Plugin folder | Type | Notes |
|---------------|------|-------|
| `tts_xtts` | Local, GPU | 13 languages; voice cloning; script synthesis; runs in `~/xtts-env` separate venv due to conflicting deps |
| `tts_mixed` | Adapter / orchestration | Composite plugin that delegates to other engines based on plan |

Voxtral (Cloud, Mistral AI; needs `mistral_api_key`) and ElevenLabs (Cloud; needs `elevenlabs_api_key`) are not in the checkout, and neither are Fish Audio (`fish_audio_api_key`), Amazon Polly (`aws_access_key_id`, `aws_secret_access_key`), Azure AI Speech (`azure_speech_key`) and Google Cloud Text-to-Speech (`google_api_key`). They install from the official registry (`app/engines/official_registry.json`) on the Engines page and land in `tts_engines/tts_<id>/`.

XTTS requires its heavy dependencies (`TTS`, PyTorch with CUDA) in the separate
`~/xtts-env` virtualenv. `requirements.txt` deliberately excludes them. This is a
permanent architectural constraint, not a temporary gap.

---

## Plugin SDK and import boundary

`studio_plugin_sdk/` (repo root) is the real top-level SDK package
(`SDK_VERSION = "1.8"`, ships `py.typed`): `types`, `engine` (StudioTTSEngine),
`engine_adapter` (VoiceEngineAdapter Protocol + the four request helpers),
`engine_models`, `engine_errors`, `context`, `plugin_utils`, `errors`, `text`,
`proc`, `audio`, `_import_utils`.
`app/engines/voice/sdk.py`, `app/engines/voice/base.py` (StudioTTSEngine only), and
`app/studio_plugin_sdk/__init__.py` (root shim only) are re-export shims over it;
the four duplicate `app/studio_plugin_sdk/{_import_utils,context,errors,plugin_utils}.py`
submodules are retired, and consumers import `studio_plugin_sdk.*` directly
(pinned by `tests/engines/test_sdk_module_identity.py`). Plugins
import `studio_plugin_sdk` directly; there is no `sys.modules` alias in the loader.

Import boundary for extractable plugins (`tts_xtts`, and the separately installed `tts_voxtral` and `tts_elevenlabs`),
enforced by each plugin's own import-cleanliness gate (for Voxtral and ElevenLabs, in their own repos) and the SDK cleanliness gate:

- ZERO `app.*` imports (any position) in `plugin/server/`, `plugin/core/`,
  `interface.py`, `cli.py`.
- ZERO `app.*` imports at ANY position in `tts_xtts`'s `plugin/studio/`
  extraction targets (`adapter.py`, `bake.py`, `segments.py`, `app_adapter.py`,
  `standard_handler.py`), with no exemptions, since issue #200 Stage C, and the
  same for every file of `tts_voxtral` and `tts_elevenlabs` (tests included,
  `tests/test_voxtral_liftability.py`, `tests/test_elevenlabs_liftability.py` in their repos),
  since issue #204.
- ZERO `app.*` imports anywhere in `studio_plugin_sdk/` except function-body imports
  inside `context.py` (the host-implemented context; they execute only in the Studio
  host process).

### Built-in exception: `tts_mixed`

`tts_mixed` (`engine_id: "mixed"`) declares `"built_in": true` and is the explicit
in-tree-only exception to the boundary above: it orchestrates across engines using
Studio's internal session/segment model and MAY import `app.*` freely. Consequences:

- It is never extracted to a standalone repo and carries no `distribution` block.
- `DELETE /engines/{engine_id}` refuses built-in plugins with **403**
  "Built-in plugins cannot be uninstalled." (`tests/tts_server/test_builtin_uninstall.py`).
- The UI suppresses Uninstall for built-in engines.

---

## Invariants

**MUST:**
- Every synthesis request MUST be routed through `VoiceBridge`; no caller MAY call a
  plugin's `synthesize()` method directly.
- `GET /health` MUST return 207 (not 200) when any loaded engine is `needs_setup` or `invalid_config`. (An engine in `unverified` status alone does not flip the overall status to degraded — `/health` still returns 200.)
- The plugin loader MUST complete discovery before the server prints `READY:{port}`.

**MUST NOT:**
- Route handlers and queue code MUST NOT branch on `engine_id` values for core
  behaviour; engine-specific behaviour is expressed through manifests and the SDK.
- The TTS Server MUST NOT import Studio internal modules (`app.api.web`, `app.jobs`,
  `app.db`, etc.). The dependency arrow points one way: Studio → TTS Server.
- Studio's main process MUST NOT load engine plugin code directly, even for
  inspection. All engine metadata is fetched via the registry.
- A settings write that changes any setting other than `enabled` MUST NOT leave an
  engine in `ready` status; verification MUST be invalidated. Writes that change only
  `enabled` or read-only settings keep verification (see Verification flow).
