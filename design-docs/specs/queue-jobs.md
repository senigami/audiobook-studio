# SP4 — Queue & Job Lifecycle Spec

```
spec_version: 1.49.3
status: active
updated: 2027-01-02
created: 2026-06-10
sources: app/db/lock_order.py, app/db/models.py, app/db/job_kind.py, app/db/state_jobs.py, app/db/state_job_guards.py, app/db/state_job_audio.py, app/db/queue.py, app/db/reconcile.py,
         app/domain/chapters/render_output.py,
         app/orchestration/scheduler/{orchestrator,orchestrator_helpers,policies,resources,recovery,cap_settings,cap_default,cap_limits}.py,
         app/orchestration/tasks/{synthesis,segment_synthesis,segment_voice_settings}.py,
         tts_engines/tts_xtts/plugin/studio/standard_handler.py,
         tts_engines/tts_mixed/handler.py,
         app/orchestration/progress/eta.py, app/db/chapters_cleanup.py, app/core/boot.py, app/api/web.py,
         app/db/performance.py, app/db/state_settings.py, app/api/routers/engines.py,
         app/tts_server/performance_settings.py, app/tts_server/verification.py,
         app/orchestration/scheduler/orchestrator_eta.py,
         tests/orchestration/test_chapter_render_progress_eta.py, tests/core/test_verification_isolation.py,
         tests/orchestration/test_mixed_chapter_dispatch_eta.py,
         frontend/src/components/queue/QueueItem.tsx, frontend/src/store/queueRemovals.ts,
         frontend/src/components/queue/GlobalQueue.tsx, frontend/src/utils/jobSelection.ts,
         frontend/src/hooks/useVoiceManagement.ts, frontend/src/hooks/useProjectActions.ts,
         frontend/src/pages/Book/stages/PublishStage.tsx,
         frontend/src/hooks/useGlobalQueue.ts, frontend/src/app/layout/AppShell.tsx,
         frontend/src/utils/stopRenderConfirm.ts, frontend/src/pages/Book/studio/useStudioChapter.ts,
         app/db/migrations/steps/queue_force_rerender.py, app/db/migrations/steps/queue_kind.py,
         tests/db/test_state_rules.py, test_state_job_guards.py, test_state_jobs_broadcast.py, test_db_reconcile.py,
         tests/orchestration/test_submit.py, tests/orchestration/test_queue_admission.py,
         tests/orchestration/test_recovery_db_integration.py,
         tests/orchestration/test_engine_semaphores.py,
         tests/orchestration/test_live_cap_admission.py,
         app/orchestration/scheduler/cap_safety.py, app/api/routers/cap_guard.py,
         tests/orchestration/test_cap_safety.py, tests/api/test_api_parallel_cap_safety.py,
         tests/orchestration/test_cap_default.py, app/api/routers/engines_registry.py,
         tests/orchestration/test_cancel_terminal_ownership.py, tests/orchestration/test_cancel_before_admission.py,
         tests/orchestration/test_cancel_no_late_running_frame.py,
         tests/orchestration/test_cancel_revival_race.py, tests/orchestration/test_recovery_output_path.py,
         tests/orchestration/test_queue_cancel_and_cleanup.py, tests/orchestration/test_mixed_cancel_and_live_limit.py,
         app/orchestration/tasks/assembly.py, app/engines/audiobook_utils.py, tests/orchestration/test_assembly_task_run.py,
         app/api/routers/chapters.py, app/db/segments.py, app/engines/bridge.py, app/orchestration/tasks/base.py,
         tests/tts_server/test_engine_render_history.py, tests/orchestration/test_forced_render_recovery.py,
         tests/api/test_chapter_cancel_every_active_state.py, tests/db/test_segments_read_lock_order.py
```

## Changelog

| 1.49.0 | 2027-01-02 | **Held jobs survive another restart, and the list says when it is final (§5.3a).** The held contexts are stored in `state.json` before startup deletes or reconciles anything, and cleared only once resume or discard has handled them. `GET /api/processing_queue/interrupted` adds `ready`; the prompt asks again until it is true. Tests: `tests/orchestration/test_held_recovery_restart.py`, `InterruptedJobsPrompt.test.tsx`. |
| 1.48.0 | 2027-01-01 | **Audition renders are `voice_ab_test` jobs (#430).** `POST /api/audition` submits one `SampleTestTask` per candidate voice through the orchestrator, with the existing `voice_ab_test` kind, an `abtest-` id and the title "Audition: <voice>". Output goes to `TRANSIENT_DIR/voice-ab-test/<job_id>/render.mp3`, served and swept as version A/B renders are. No new kind, status, event or queue display. `SampleTestTask` gains `record_preview` (default true, carried in its task context); an audition sets it false so the voice's `preview_*` settings are not rewritten with a book line. |
| 1.47.0 | 2027-01-01 | **Optional resume-or-discard prompt after a restart (§5.3a).** With the `ask_before_resuming_jobs` setting on, boot hands the recoverable contexts to `TaskOrchestrator.hold_recovery` instead of `recover`; the orchestrator holds them until `POST /api/processing_queue/interrupted/{resume|discard}`. Off by default: boot recovers exactly as before. Tests: `tests/orchestration/test_held_recovery.py`, `frontend/tests/unit/app/InterruptedJobsPrompt.test.tsx`. |
| 1.46.2 | 2026-12-30 | Removed a pointer to the deleted planning folder; no contract change. |
| 1.45.0  | 2026-12-29 | **One lock order: the state lock before the database lock (§1.1).** Saving chapter text while a job reported progress could deadlock the server. `app/db/lock_order.py` now refuses the reverse order: it raises in tests and warns once per call site in production. |
| 1.44.1  | 2026-12-29 | **Queueing keeps finished audio when a line was left processing (#190).** A line stuck in `processing` no longer makes `add_to_queue` delete the chapter audio, and a rebuild is not refused for its engine once its audio is gone. Corrections: which requests run one at a time, and which queue frames carry `kind`. |
| 1.44.0  | 2026-12-28 | **Queueing a chapter that already has a job says so (#688).** `POST /api/processing_queue` still answers `ok` with the existing `queue_id`, and now adds `already_queued: true`. Nothing new was queued, and that job may cover other lines, so a caller must not read it as its render being accepted. |
| 1.43.0  | 2026-12-27 | **A chapter on an engine without segment orchestration renders line by line; paused time is left out of the observed ETA (#670, #672).** `chapter_queue_engine` queues it as `mixed` (§3.10). Pause and resume now broadcast `queue_paused` (§7.1). §8.1 subtracts paused time from `elapsed`. A rebuild is one request that checks everything before it deletes audio, and recovery uses the live default-voice chain and engine rule (§3.7). |
| 1.42.0  | 2026-12-27 | **Queue rows store their `kind` (#337).** `processing_queue` has a `kind` column (migration version 5; see `data-model.md`). `get_queue()` returns the stored kind and falls back to `engine` only for a row whose job object is not written yet. What the queue shows is unchanged. |
| 1.41.1 | 2026-12-27 | Corrections: `ResourceClaim.manifest_max` and factories, recovery helper locations, Voxtral bake location, line citations replaced by names. |
| 1.41.0  | 2026-12-25 | **The speed-history cleanup keeps each engine's own newest 100 rows; Queue Remaining never throws on a job without `chapter_file` (#612, #626).** (1) #612 (§8.5): `apply_performance_retention_policy` (`app/db/performance.py`) keeps rows older than 30 days when they are among the newest 100 of their own `(engine, tts_model)` (a row with no model is its own group), not the newest 100 across all engines. Calibration reads each engine's own newest 100 (1.39.0), so a busy engine can no longer delete an idle engine's history after a month. The 180-day hard purge and the 30-day keep are unchanged. Test: `tests/db/test_performance_metrics_storage.py::test_retention_keeps_an_idle_engines_rows_after_another_engine_renders_more`. (2) #626 (§3.4): Queue Remaining (`useProjectActions.handleQueueAllUnprocessed`) matches a live job to its chapter by `chapter_file` as before; a job with no `chapter_file` (one from a live update) matches by `chapter_id`, and one with neither covers no chapter. It used to throw and queue nothing. Jobs with `chapter_file` pick exactly the same chapters as before. Tests: `frontend/tests/unit/hooks/useProjectActions.test.tsx` (Queue Remaining with a job that has no chapter_file). |
| 1.40.1  | 2026-12-24 | **The frontend reads `kind` for what a job does; nothing reads it from `engine` any more (#337).** Six places still checked a kind value on `engine`; each now reads `kind`: segment scoping (`isSegmentScopedJob`, `kind: "voice_build"`), the queue row's segment progress source (`QueueItem`), the building-voice marker (`useVoiceManagement`), Queue Remaining's live-chapter skip (`useProjectActions`, skips `kind: "assembly"`), the Publish assembly card (`PublishStage`) and the "Assembling m4b for:" title (`GlobalQueue` `formatJobTitle`). The backend sends `kind` on every job, queue row, snapshot and `queue.items` frame, so the drawer shows every job the same as before; a job without `kind` is treated as a plain render (the backend's own default), with no engine fallback. No stored data or backend schema changes; the `processing_queue` kind column is still held. Tests: `tests/helpers/jobKindShapes.ts` (every engine/kind pair the backend sends) pinned in `jobSelection`, `QueueItemJobKind`, `GlobalQueue`, `useVoiceManagement`, `useProjectActions` and `PublishStage` tests: green before and after; the kind-over-engine cases were red before (R1). |
| 1.40.0  | 2026-12-24 | **A job update holds the state lock for less; hot reads stop holding the database lock over disk work; dead code removed (#529, #530, #531).** (1) #529 (§1.1): `update_job` measures a finishing job's audio (ffprobe, `probe_done_audio_before_lock` in `app/db/state_job_audio.py`) before it takes `_STATE_LOCK`; inside the lock it reuses that length when the job still names the same file, else measures as before. It copies only its own job record, and a progress-only change is written to `state.json` on a 0.5 s debounce (data-model.md 1.35.0). The SQLite queue sync, the chapter and queue broadcasts and the job listeners stay inside the lock, in the same order: the listener feeds `ProgressService.enrich` velocity samples and the terminal latch, which depend on updates arriving in commit order, so progress frames, ETA and the queue slide-out are unchanged. `prune_completed_jobs` counts terminal jobs on the shared read and copies the state only when it has more than 50 to keep. (2) #530: `reconcile_project_audio` reads the chapter rows under `_db_lock`, resolves files and runs ffprobe with it released, then writes each change only where `audio_status`, `audio_file_path`, `text_last_modified` and `audio_generated_at` still hold the values it read, so a text edit or a finished render during the scan is never overwritten. The admission pass reads the stored queue order in one query (`list_waiting_job_order`: `created_at`, queued before waiting on a tie, then row order). `get_queue` reads the segment rows of every stopped chapter in one query, not one per chapter. `PUT /api/chapters/{id}` reads its form on the event loop and runs the save, metrics and read-back on a worker thread. (3) #531: the stuck-segment monitor (`SEGMENT_STALL_TIMEOUT_SECONDS`, `stalled_segments`, the per-chapter heartbeat thread) is removed: it only set a flag nothing read, and no progress field came from it. Mixed `render_one_group(persist_done=True)` with a `chapter_id` marks lines done through `write_back_segment_audio_guarded` with fingerprints taken when the render started; a line changed during the render fails the group with "The line changed while it was rendering." The orchestrator's recovery and the generation route take `group_needs_render`, `group_ready_audio_path` and `persist_chapter_render_output` from `app/domain/chapters/render_output.py` and `stitch_segments` from `app/engines/audio_ops.py`, no longer underscore names from the Mixed handler. Tests: `tests/db/test_state_json_update_cost.py`, `tests/db/test_db_reconcile.py`, `tests/db/test_queue_cancel_stop_point.py`, `tests/api/test_api_chapters.py`, `tts_engines/tts_mixed/tests/test_mixed_handler.py`, `tests/domain/test_domain_contracts.py` (R1 revert-checked where a bug was fixed). |
| 1.39.0  | 2026-12-24 | **Every line records its speed under its own engine; calibration reads each engine's own history; a forced render stays forced after a restart; the chapter cancel stops every active row; a chapter read never holds the database lock while it reads jobs (#609, #591, #592, #573).** (1) #609 (§8.5): a chapter line sent through the bridge to an engine that returns no timing and emits no segment markers (a cloud engine such as ElevenLabs) recorded no sample, so a Mixed chapter's ElevenLabs lines never fed a countdown. `_SyntheticSegmentTask` sets `times_bridge_call_as_render`, and `_dispatch_segment` then records that line's sample from the bridge call's wall time, under the line's engine and the model calibration looks up for it. Engines that report timing (XTTS) record exactly as before. (2) #609 (§8.5): calibration (`_resolve_engine_calibration`, `StudioTask.get_expected_duration`, the engine registry's calibration fields) reads `engine_model_render_history`, the newest 100 rows of that engine and model filtered in SQL, instead of filtering the newest 100 rows of every engine. (3) #591 (§3.7): a recovered forced whole-chapter render reads `force_rerender` from its queue row; a line it already rendered (done since the row's `started_at`) is kept and every other line renders again. (4) #592 (§10.4): `POST /chapters/{id}/cancel` cancels queue rows in `preparing` and `finalizing` as well as `queued`, `waiting_for_resources` and `running`. (5) #573 (§11 I21): `get_chapter_segments` reads the job state with the database lock released, then resets only the lines still `processing`. |
| 1.38.0  | 2026-12-24 | **A mixed chapter counts down from each line's own engine speed (#597, §8.4).** Since 1.36.1 a mixed chapter showed progress with no countdown, because Mixed has no speed of its own. `_publish_chapter_dispatch_eta` now hands a chapter whose engine declares `delegation_only` to `_publish_delegated_chapter_dispatch_eta`, which costs each line by the engine it resolved to (`group["engine"]`, else the chapter's engine, the same pick `_fan_out_chapter` makes for each child) with that engine's own calibration and model (`_resolve_engine_calibration`): `delegated_chapter_dispatch_eta` sums, per engine with lines left, `calculate_chapter_startup_eta` over that engine's characters and lines still to render plus its cold-load term. If any engine with lines left has no usable history there is no frame and no countdown, as before. The live decay of `_dispatch_eta_seconds` is weighted by expected seconds (each line's characters at its engine's seconds per character, stashed as `_dispatch_eta_seconds_per_char`) instead of characters, so a slow engine's lines count down for as long as they take. Mixed itself still records and reads no sample. Single-engine chapters never take the new branch; their dispatch ETA, decay and frames are unchanged (a frozen copy of the pre-#597 function gives the same frames on the same inputs). Tests: `tests/orchestration/test_mixed_chapter_dispatch_eta.py`, `tests/orchestration/test_chapter_render_progress_eta.py` (a mixed XTTS plus ElevenLabs chapter over several batches counts down from the per-engine sum and covers every segment; one engine with no history shows no ETA; the decay follows each line's engine time), each revert-checked. |
| 1.37.0  | 2026-12-24 | **§10: the queue slide-out is back; the Queue popover is gone (#589).** The sidebar's Queue item (and the phone menu's) opens the queue slide-out again: the drawer that #534 removed (`QueueDrawerHost`, restored from before 5aa9b78d), a modal side sheet named "Queue" over whatever page is showing, including a book and the chapter editor. It holds the Queue page's own `GlobalQueue` in compact form, so it shows every job with its whole-chapter bar and segment expansion, Pause, and the cancel controls with the §10.4 rules (a running render asks "Stop Rendering?" and stops at once; a waiting row keeps the 10 second Undo). "Show all" (carried over from the popover) opens the Queue page. Escape closes it and focus returns to the Queue button; Escape on the stop confirmation closes only the confirmation. Pages' "Queue remaining" opens it at every width (before, a phone went to the Queue page). Open state lives in `frontend/src/app/queueDrawerStore.ts`. The host owns the slide-out's undo state, so closing it keeps a waiting row's full 10 second Undo, and `queueRemovals.ts` keys hidden rows by view and publishes their union, so opening the slide-out on the Queue page no longer wipes the page's pending removals. No progress, ETA or queue data code changed. Tests: `frontend/tests/unit/app/QueueDrawerHost.test.tsx` and `frontend/tests/unit/store/queueRemovals.test.ts` (each fix revert-checked), the axe scan's slide-out target. |
| 1.36.1  | 2026-12-24 | **A mixed chapter has no rate of its own, so it gets no chapter ETA from a `mixed` row (#588).** 1.12.2 stopped renders from recording samples under `engine="mixed"`, but verifying Mixed still wrote one: `verify_plugin` timed Mixed's self-check, which renders no audio, at the 0.1 s floor and stored 30 characters as 300 characters a second. `_publish_chapter_dispatch_eta` read that row for every mixed chapter, so the chapter ETA covered a few seconds of a render that takes minutes; the queue bar's predictive fill reached 100% around the end of the first batch and held there while later segments rendered (progress itself stayed correct). Now `verify_plugin` records no sample for an engine whose manifest declares `delegation_only`, and `filter_history_for_engine_model` returns no history for such an engine, so a `mixed` row already stored is ignored by the chapter ETA, the task estimate and the Engines page calibration alike. A mixed chapter therefore shows its real progress with no countdown, as it did before Mixed was verified. Single-engine renders are unchanged. Tests: `tests/orchestration/test_chapter_render_progress_eta.py` (a multi-batch render through the real orchestrator: progress covers every segment, stays under 1.0 until the last one, and the ETA only counts down; the mixed case revert-checked against the history guard), `tests/core/test_verification_isolation.py` (revert-checked). |
| 1.36.0  | 2026-12-24 | **Stopping a running render asks first and takes effect at once; a forced render's stop count is read from its queue row (#584, #515).** (1) #584 (§10.4): stopping a render that has started (`preparing`, `running`, `finalizing`; `isRunningJobStatus`) shows the app's `ConfirmModal` ("Stop Rendering?", buttons "Stop Rendering" and "Keep Rendering", copy from `stopRenderConfirmCopy`), and on confirm the cancel goes out at once with no Undo toast: on the Queue page (the running row's Cancel Job button; `DELETE /processing_queue/{id}` after `POST /chapters/{id}/cancel`, both through `orchestrator.cancel`) and in the chapter editor (Stop All and More > Stop rendering; `POST /chapters/{id}/cancel`). A refused stop shows a red toast. A row still waiting to start keeps the 10 second undo window on the Queue page and in every queue view; the chapter editor stops a render still waiting to start without asking, as before. (2) #515 (§1.2): the cancelled row's forced check reads `processing_queue.force_rerender` (data-model migration version 4) instead of the job state, which keeps only the newest 50 finished jobs. The column also reaches the recovery payload (`list_jobs_by_status` returns every column), so a task rebuilt by `SynthesisTask.from_task_context` after a restart stays forced; before, the flag was lost there. Not changed: `_reconstruct_chapter_task_from_context` (the XTTS and mixed whole-chapter recovery) still resumes a forced render as a normal one. A render that ends while the Stop dialog is open is left alone on confirm, so its history row stays. Tests: `tests/orchestration/test_recovery_db_integration.py`, `frontend/tests/unit/hooks/useGlobalQueue.test.tsx`, `frontend/tests/unit/components/queue/GlobalQueue.test.tsx`, `frontend/tests/unit/pages/Book/studio/useStudioChapter.test.tsx`, `tests/db/test_queue_cancel_stop_point.py` (R1 revert-checked). |
| 1.35.0  | 2026-12-23 | **§6: the `TTS_API_PRIORITY` env fallback is gone (#519).** The settings store always seeds `api_priority_mode`, so the env var could only apply when the store failed to load. `get_priority_mode` now reads the setting alone; an unreadable store or unknown value means `studio_first`. Tests: `tests/orchestration/test_priority_mode.py` (revert-checked). |
| 1.34.0  | 2026-12-23 | **Chapter renders read their lines at start; cancel stops lines in flight; queue rows never lack a job; recovery terminals write their rows (#522, #525, #524, #509, #515, #556).** (1) #522 (§3.10): `ChapterSynthesisTask` takes a `script_loader` and rebuilds its groups from the live rows when `run()` starts, so an edit made while the chapter was queued is what renders. Each child's result is written back through `write_back_segment_audio_guarded` synchronously in the bridge call; a stale line makes the child `stale`, which is not retried, and the parent fails with "The chapter changed while it was rendering. Render it again to include the changes." The stitch (`check_stitch_matches_live_rows`, also on the recovery stitch) refuses unless every spoken row is `done` with exactly the file being stitched, and marks only unspoken rows done. The mixed `render_one_group` takes `persist_done=False` on this path so it does not mark rows done itself. (2) #525: `ChapterSynthesisTask.on_cancel` cancels every started, unfinished child through the voice bridge; `cancel()` keeps a fan-out parent's slot until `_dispatch_admitted` returns; a completed child whose stop event is set returns `cancelled`; the SEGMENT_SAVED and engine-sample paths and the registry cancel check read the synthetic task's own cancelled flag (`_task_cancelled`). (3) #524: `POST /api/processing_queue` writes a silent placeholder job (`put_job(..., announce=False)`) under the queue id before inserting the row, so the queue GET's orphan sweep never cancels a chapter that is still being queued; the full job later replaces it and is announced as new. (4) #509 (§5.2): `update_queue_item("cancelled")` moves a chapter in `processing` to `unprocessed`; with the row gone, `force_chapter_id` is used for `failed` and `cancelled`. `DELETE /api/processing_queue` cancels active jobs through the orchestrator before clearing rows. (5) #515: the job records `force_rerender`; a cancelled forced re-render's stop count counts only lines with `audio_generated_at >= started_at`. The flag is read from `state.json` (newest 50 finished jobs kept) before `get_queue` takes `_db_lock`, since `update_job` takes the two locks in the other order; older rows fall back to counting every done line. No queue column was added (ask-first). (6) #556 (§5.3): every recovery terminal (reused, submission failed, could not reconstruct, interrupted assembly) goes through `_settle_recovered_terminal`, which writes the queue row and publishes through `_publish`, so the job row, the row and the latched frame agree. A task that cannot be reconstructed now ends `failed` instead of staying re-queued. Tests: `tests/orchestration/test_chapter_render_reads_fresh_rows.py`, `test_chapter_cancel_stops_lines_in_flight.py`, `test_cancel_no_segment_resurrection.py`, `test_recovery_terminal_rows.py`, `tests/api/test_queue_get_during_enqueue.py`, `tests/api/test_cancel_all_resets_chapters.py`, `tests/db/test_queue_cancel_stop_point.py` (each revert-checked). |
| 1.33.0  | 2026-12-23 | **Chapter renders send each group's own voice settings; finished jobs keep no in-flight segment entries; a removed row leaves every queue view at once (#561, #562, #564).** (1) #561 (§3.10): `make_dispatch_segment_bridge_call` resolves the group's own voice profile (`group["profile_name"]`, the chapter default only as a fallback) and its synthesis settings through `profile_synthesis_settings` (`segment_voice_settings.py`: `get_speaker_settings` then the manifest-driven `extract_engine_settings`, the same reading the mixed handler's single-segment generate uses). `_SyntheticSegmentTask.to_bridge_request` sends those settings (the stock voice id `voice_asset_id`, `model`, `speed`) and the group's profile as `voice_profile_id`; the request's core fields still win. Before this a batch sent only the chapter default profile and no voice settings, so a stock-voice engine refused the request ("Choose an ElevenLabs voice for this voice profile in Voice Lab.") while the same line generated fine on its own. A side effect to know: a chapter render now also honors the group profile's `speed`, as a single generate already did. (2) #562: `update_job` applies `apply_terminal_segment_map_cleanup` (`state_job_guards.py`): when a job ends, or when a write lands on a job that has ended, its `active_segments_map` keeps only `failed` entries. A single-segment generate used to finish `done` with `{seg: preparing, SEGMENT_PENDING}` stored, which the editor read as a line still preparing. (3) #564 (§10.3): rows the user removed on the Queue page and that are still in the undo window live in a shared set (`queueRemovals.ts`, mirrored by `useGlobalQueue`); `AppShell` drops them from the sidebar Queue count, the popover and the phone menu count, so every view agrees the moment the user removes a row. A failed remove puts the row back everywhere. The cancel itself still goes out when the 10 s undo window ends. The `cancel(...): task not found in active or waiting registry` warning in the owner's log is the second of two cancels in one removal: `cancelChapterGeneration` cancels the task, then `DELETE /api/processing_queue/{id}` calls `cancel` again and finds nothing; it is benign. |
| 1.32.0  | 2026-12-23 | **§10 presentation surfaces follow the M1 app shell (#534).** The queue drawer is gone. The glance surface is the sidebar Queue popover (current job and its reported progress, Pause or Resume, Finished today, Show all); the depth surface is the Queue page at `/queue`, which the Activity page folded into (`/activity` redirects). `/queue` is a real page now, not a drawer bounce. One name, "Queue", on every surface. Job data and row authority are unchanged. |
| 1.31.0  | 2026-12-23 | **The first terminal status is final; queue rows carry a `kind` apart from `engine` (#336, #337).** (1) #336: one bounded per-job latch in `ProgressService` (`EmitGateMixin._terminal_latch`, FIFO cap `TERMINAL_LATCH_CAP` = 4096), fed by `publish()` and by the websocket path (`ws._terminal_latched` now delegates to it; the module-level set is gone). After a job's first terminal (`completed` counts as `done`) only a `queued`/`preparing` re-entry or a repeat of the same terminal passes; `failed` or `done` after `cancelled`, `cancelled` after `done`, and every running/progress frame are dropped. `delete_jobs` no longer clears it; `clear_all_jobs` (full reset) still does. `_publish` checks it before the service and the job row: a refused frame writes nothing, a latched job whose row is gone is never recreated by the first-seen `put_job`, and a `cancelling`/`cancelled`/`failed` that races a job which already reached a different terminal while its row still shows it active settles the row on that first terminal (a cancel landing after `ChapterSynthesisTask` published `completed` leaves the row `done`, not `running`). A cancel that lands after the stitch step's `update_job(done)` leaves the row `done`; before, the forced `cancelled` overwrote it (§3.4a, cancel racing completion). (2) #337: `Job.kind` (closed vocabulary in `app/db/job_kind.py`) says what the job does; `engine` is the engine. Every `queue.items` frame and `GET /processing_queue` row carries `kind`. A `synthesis` task on the mixed engine is `kind: "mixed"`, the same kind a route-created row resolves to. A gateway job's stub row and first frame carry the real engine id from the payload and `kind: "api_synthesis"`. The History chips, `formatQueueContext` and the finalizing hold switch on `kind`. `processing_queue` has no `kind` column: rows keep the legacy kind value in `engine` and `resolve_job_kind` reads it back (one removable adapter); the column migration is held for the owner. Tests: `tests/orchestration/test_terminal_status_final.py`, `tests/orchestration/test_queue_kind_field.py`, `frontend/tests/unit/utils/queueKindWire.test.ts` and kind cases in `queueLabels`, `hydration`, `GlobalQueue` tests (R1 revert-checked). |
| 1.30.0  | 2026-12-23 | **A saved cap is clamped to the hard limit at admission; a cleared engine-cap map beats the env; caps that could never apply are refused (#286, #387 F1, F5).** (1) `cap_default.resolve_live_effective_cap` clamps a cap read from the settings store (a `tts_engine_caps` entry, or `tts_parallel_cap` for an engine without one) to the engine's hard limit (`engine_hard_max`, no reserve, running renders added back) when the cap is above 1; the chapter pool is clamped to `global_hard_max`. New admissions only: a lowered limit never evicts a running render. The hard limit is cached 30 s per engine like the automatic value. An env cap (`TTS_PARALLEL_CAP`, `TTS_ENGINE_CAPS`) applies as set; unmeasurable memory or a sampler failure leaves the saved cap as saved. (2) A stored `tts_engine_caps` map wins even when empty, so clearing every override no longer falls back to `TTS_ENGINE_CAPS`; the store always materializes the map, so the env var now applies only when the store cannot be read. (3) `POST /api/settings` refuses `tts_parallel_cap` above `MAX_GLOBAL_CONCURRENT_SYNTHESIS` and a `tts_engine_caps` value above that engine's manifest ceiling with 422 `cap_out_of_range` (`maximum` in the detail) before the memory check, instead of saving a value that is silently clamped. The chapter pool is clamped over the engines that inherit the global cap only. (4) `GET /api/engines/concurrency` adds top-level `global_running_cap` and per-engine `limited_by` (`memory`, `engine` or null); the PUT response carries `limited_by` too. Settings and the engine card say when a cap runs below the one asked for. |
| 1.29.0  | 2026-12-23 | **A cancelled queue row says where it stopped (#503).** `get_queue` adds `cancelled_segments_done` and `cancelled_segments_total` to a `cancelled` row when it is the newest row of its chapter: the chapter's `chapter_segments` rows (only the job's `segment_ids` when it has them) and how many have `audio_status = 'done'`. The count reads segment metadata only (set by the fingerprint-guarded render write-back), never files on disk. An older cancelled row of a chapter that has run again, and a chapter with no segment rows, get neither field. The Queue history shows "Stopped at N of M segments" from them and no longer shows the last progress message for a cancel (it read like an error). Tests: `tests/db/test_queue_cancel_stop_point.py` (R1 revert-checked). |
| 1.28.0  | 2026-12-23 | **A live bake names its files like every other chapter render (#462).** The bake route (`POST /api/generation/bake/{chapter_id}`) named its text `<chapter_id>_0.txt` and its WAV `<chapter_id>_0.wav`, skipping `app/utils/chapter_files.py`, while a recovered bake row (no `split_part`) derives `chapter.wav`. The bake now takes both names from that helper (`chapter.txt`, `chapter.wav`, joined with `secure_join_flat`), so a live and a recovered bake write the same path. A chapter that already finished an older bake keeps playing: its row stores its own `audio_file_path`. Test: `tests/api/test_api_generation.py::test_live_bake_writes_the_output_a_recovered_bake_would` (R1 revert-checked). |
| 1.25.0  | 2026-12-21 | **Resync re-renders only the changed segments; bake no longer overrides `force_rerender` (#424, #462).** (1) The chapter text resync commit queues with `force_rerender=False`: the sync keeps the rows and audio of unchanged lines and gives edited or new lines fresh unrendered rows, so the reuse gate (§3.7, validated artifact plus a done row) renders only those. Before, the editor queued the whole chapter with `force=true`. The preview (`POST /chapters/{id}/source-text/preview`) now also returns `lost_assignments` (segment id, text, old character), `changed_lines` (text, `edited` or `new`) and the counts `changed_lines_count` and `unchanged_lines_count`. (2) `_build_chapter_synthesis_task` honors `force_rerender` for a bake too: `needs_render_fn` is wired unless `force_rerender` is set, matching §3.7 and I18 (it used to wire it for every bake, so bake plus force skipped finished groups). Tests: `tests/orchestration/test_resync_queues_only_changed_segments.py`, `test_nonbake_resume_skips_done.py`, `tests/domain/test_chapter_resync_preview.py` (R1 revert-checked). |
| 1.24.0  | 2026-12-21 | **Queue panel front-end fixes (release I).** (1) A failed first queue load keeps retrying on the 60 s fallback poll even while the socket is connected (`useQueueSync`). (2) Removing a job hides the row at once and the remove still runs if the page is left; a refusal restores the row with a red toast. (3) Clear All closes its dialog and shows a red toast when the server refuses. (4) A job's `message` becomes its `error` only when its status is `failed`; a cancelled job shows muted "Stopped: ..." text instead of a red "Reason:". |
| 1.23.0  | 2026-12-21 | **Recovered chapter fan-out and non-bake resume (issues #396, #388).** (1) Chapter text and WAV names come from one helper, `app/utils/chapter_files.py` (`chapter.txt`/`chapter_<n>.txt`, `chapter.wav`/`chapter_<n>.wav`), used by live enqueue, the recovered queue row and the recovered `ChapterSynthesisTask`, so a recovered render writes the same path a live one does (the fan-out used to fall back to `<chapter_id>.wav`). (2) A non-bake chapter render now wires `needs_render_fn`/`resolve_existing_output_fn` too, so a resume skips groups whose artifact validates (valid WAV plus done row pointing at it); `force_rerender` still renders every group. |
| 1.22.0  | 2026-12-15 | **Re-queue keeps the old chapter audio until the new render completes (P2-5).** `add_to_queue` no longer deletes `chapter.*` audio at enqueue (§3.7). `_dispatch` calls `chapters_cleanup.remove_superseded_chapter_audio` once, when a whole chapter task (`scope == "chapter"`) returns `completed`, never per segment; it deletes only chapter-level audio older than that dispatch and only after the new output is a non-empty file written during it. A failed or cancelled render leaves the old audio available (the chapter returns to `done` on the next refresh via `reconcile_project_audio`), and a segment save does not trigger cleanup. `POST /processing_queue` removes its queue row when it answers 400 after enqueueing. Tests: `tests/orchestration/test_chapter_requeue_keeps_old_audio.py`, `tests/api/test_api_generation.py` (R1 revert-checked). |
| 1.21.0  | 2026-12-15 | **Recovery rebuild, cancel during reconcile, cleanup in a `finally`, engine cancel before slots free, live limit on the right semaphore (#332, #335, #338, #339, #387 F4).** (1) Recovery rebuild: a recovered segment-scoped or single-task row (the queue row stores no output path) rebuilds as a `SynthesisTask` with an output path derived from the chapter and project (`recovery.derive_output_path`: `chapter.wav`, `chapter_<n>.wav` for a split part, in the chapter directory), so `validate()` no longer raises "output_path is required". No schema column was added; a row with no chapter or project still fails validation, and its message still goes through `failure_message`. (2) Cancel during reconcile: `submit()` registers the waiter before `_reconcile_task`, so a `cancel()` landing in that window finds the task, stops it and owns the terminal event; after reconcile `submit()` returns without scheduling or publishing `completed`. Before, `cancel()` returned False and the task then ran. (3) A cancelled task that an in-dispatch frame revived is repaired by publishing `cancelled` through `ProgressService` (`cancelled_ok`), not by a direct `update_job`. (4) The dispatch cleanup (release the slots, drop the FIFO ledger entry, remove the task from `_active`) runs in a `finally`, so a `BaseException` out of the dispatch loop no longer leaks a slot; a waiter that leaves admission without a slot (cancelled, failed) is removed from every semaphore's FIFO ledger (`resources.forget_waiter`) instead of blocking the next task until it goes stale. `create_orchestrator` takes a lock around its check-then-set. (5) `on_cancel()` of a mixed-engine `SynthesisTask` and mixed segment child now calls `bridge.cancel` like every other engine, and `cancel()` runs it before releasing the slots. (6) F4: the live per-engine limit is applied to the per-engine-id semaphore only; the class semaphore enforces its own cap, so a low cap on one engine no longer throttles a sibling engine in the same class (§7.3b). Regression tests: `tests/orchestration/test_recovery_output_path.py`, `test_queue_cancel_and_cleanup.py`, `test_mixed_cancel_and_live_limit.py` (R1 revert-checked). |
| 1.20.0  | 2026-12-15 | **Pause parks waiting tasks, reorder sets admission order, `submit()` holds no request thread (#360).** (1) A task that meets the pause gate is published `waiting_for_resources` and stays parked in the orchestrator; `POST /generation/resume` calls `resume_parked()`, which wakes admission so the task is admitted and runs to `done`. Before, `submit()` returned at the pause gate and nothing ever re-submitted the task. (2) `submit()` validates, publishes `queued`, reconciles, registers the waiter and returns. One admission thread (started on the first waiter, never at import, exits when none are left) admits waiters, and each admitted task runs on its own `task-run-<id>` thread, so a queued chapter no longer pins a Starlette threadpool thread for its wait and render. `submit_and_wait()` is the blocking form (inline `/api/v1/tts`); `wait_for_task()` waits on one task. (3) The admission pass reads the stored queue order (`list_jobs_by_status` `created_at`, which `reorder_queue` rewrites) and hands it to `resources.set_admission_order()`, which the semaphore FIFO ledger honours ahead of arrival order, so a reorder changes which waiting chapter gets the next free slot. Tasks with no queue row (API synthesis, segment children) queue behind the ordered ones in arrival order. Inline `/api/v1/tts/synthesize` answers 503 while paused and 504 on timeout; one waiter that raises in admission is failed alone. Regression tests: `tests/orchestration/test_queue_admission.py` (R1 revert-checked), `tests/orchestration/test_submit.py::TestOrchestratorPausedSubmit`. |
| 1.19.1  | 2026-12-09 | **Book-only assembly task and canonical SDK context path.** Removed chapter-stitch mode (`is_audiobook`, `segment_paths`, `stitch_segments`) and its cancellation branch from `AssemblyTask` (`app/orchestration/tasks/assembly.py`), and updated `StudioPluginContext` references from the retired `app/studio_plugin_sdk/context.py` shim to the canonical `studio_plugin_sdk/context.py`. |
| 1.19.0  | 2026-12-08 | **Parallel cap: return to automatic, unmeasurable memory is always 1, hint fix (#282, #284, #288, #289).** `POST /api/settings` accepts `tts_parallel_cap: null` as "clear to automatic": the stored key is removed under the same lock, the guard still checks the resulting effective caps (so a clear that would land above the hard limit, for example through `TTS_PARALLEL_CAP`, is refused with `parallel_cap_unsafe`), and `GET /api/engines/concurrency` then reports `global_cap_is_auto` true. Other non-numeric values still give 422 `invalid_cap`. The Settings page gains a "Use automatic" button beside the number, shown only when a number is saved, and a line saying the number is automatic when none is. `engine_safe_max` and `engine_hard_max` now return 1 with basis `unmeasurable` for every engine when memory cannot be read, including an engine whose footprint is 0 (it previously kept its manifest ceiling). The Settings hint says memory could not be checked only when the comfortable number is 1 or less. The `GET /api/engines/concurrency` handler is a plain `def`, so FastAPI already runs its memory sample in the thread pool; a test now pins that. |
| 1.18.0  | 2026-12-09 | **Assembly runs through `AssemblyTask.run()` (#358).** The legacy `handle_audiobook_job` handler and its `assembly`/`audiobook` registrations are gone, so dispatch executes `run()` and its `storage.is_safe` output check. The book is written to `<name>.m4b.part` and renamed to `.m4b` only on a zero ffmpeg exit, so a failed, cancelled or interrupted build leaves no `.m4b`; those results delete only the temporary `.part` files, and finished AAC cache files stay for the next run. `on_cancel()` sets a flag that `run()` and the ffmpeg steps check; the encoder is terminated and `run()` returns `cancelled`. An AAC cache file is encoded to `.part`, renamed only on success, and reused only when newer than its source, within max(0.25s, 1%) of its duration and at the book's sample rate; chapters with different rates are all encoded at the highest rate among them. Titles are escaped for ffmetadata. Chapter titles come only from the task's own chapter list. One assembly runs per project directory at a time. A waiting run publishes a `running` frame with the message "Waiting for another assembly of this book to finish." and reason code `waiting_for_prior_task`; once it has the lock it publishes a `running` frame with the message "Assembling audiobook." and reason code `assembly_started`. Those frames are on the event stream and in logs; no screen shows them yet. Run output reaches the log relay. A failed result's message is a fixed sentence plus the exit code and, when ffmpeg printed an error line, only the text after that line's last ": " and only when it holds no `/` or `\`; otherwise it carries no ffmpeg text. The full line goes to the log relay only. A cancel that arrives after the finished book was renamed into place does not undo it: `run()` reports `completed`. Startup recovery treats a queue row with a project and no chapter as task type `assembly` (the row stores no type): it ends `failed` with "Audiobook assembly was interrupted when the app stopped. Start it again to rebuild." and removes the `*.part` files in the project's m4b dir. No marker file is written, and recovery never deletes a finished `.m4b` or cache. `POST /api/projects/{id}/assemble` returns 400 for a `chapter_ids` value that is not a JSON list of strings. Tests: `tests/orchestration/test_assembly_task_run.py`, `tests/api/test_assemble_chapter_ids.py` (R1 revert-checked). |
| 1.17.2  | 2026-10-04 | Wording fix (no behavior change): the non-owner tail never creates a row (a row an in-dispatch frame recreated after a delete ends `cancelled`), and "never emits `done`/`failed` after `cancelled`" holds for a task whose terminal `cancel()` owns, not for the route fallbacks or a re-entry (#258). |
| 1.17.1  | 2026-10-04 | **A cancelled job can no longer be revived and stuck (#258 follow-up).** A forced or re-entry `preparing` frame published by a task after `cancel()` took it (admission-to-first-dispatch window, the retry gap, the chapter fan-out ETA frame) reactivated the cancelled row, and the non-owner tail then published nothing, leaving the job `running`/`preparing` forever. The retry loop now checks ownership before every attempt (the first included), and the non-owner tail re-asserts `cancelled` when the row still exists and is not `cancelled` (the tail never creates a row; a row an in-dispatch frame recreated after a delete ends `cancelled`). A `cancelled` result for a deleted row no longer recreates a stub. |
| 1.17.0  | 2026-10-04 | **A cancelled render is no longer re-published as failed (#258).** `submit()`'s tail published `failed` (force) for any non-completed result, even after `cancel()` had already published `cancelled`, and for the real `ChapterSynthesisTask`, which returns `cancelled`. Now exactly one of `cancel()` and the tail owns a task's terminal publish (§3.4a), a `cancelled` result publishes `cancelled`, the retry loop stops when cancel took the task, and a job deleted before admission is not dispatched (so "clear queue" now also stops a task still waiting for admission). Not changed: the stub job and first `queue.items` frame of a task with no pre-created job (gateway) keep `engine` = task type / `null`, because the History "API" filter keys on it. |
| 1.16.0  | 2026-10-04 | **`waiting_for_resources` is a real job status; `processing` is not a job status (#266, #236).** §3.3 and G3 claimed the orchestrator maps `waiting_for_resources` to a proper `Status` before `update_job`. It never did: a paused submit published the raw string, it was not in `Status` and had no priority, so the regression guard dropped it for a `queued` job while the live frame still carried it. Fixed: `waiting_for_resources` joins `Status` at priority 1 (same rank as `queued`, so `queued` to `waiting_for_resources` to `preparing` all apply), and it joins `ACTIVE_QUEUE_STATUSES` and every active-status SQL list in `app/db/queue.py`, because `update_job` writes the new status verbatim to `processing_queue` through `update_queue_item`. The chapter segment-status normaliser puts it in the `queued` bucket. §3.9 no longer lists `processing` among the job `displayStatus` values (the backend never emitted it; chapter and segment `audio_status` `processing` is a different field and is unchanged). §7.1 and G3 rewritten to the true behaviour. It is deliberately NOT in the terminal-to-active reset sets (`ACTIVE_STATUSES`, `put_job`, the websocket terminal latch, the progress emit gate): a cancel landing during admission, before the paused publish, would otherwise be undone and the row re-rendered on restart. Every other hard-coded "not finished" list treats it like `queued`: the queue router's active set and clear-all, chapter cancel, the startup stuck-job sweep, the chapter active-generation check, and `update_queue_item` (clears `started_at`, `completed_at` and `error` as `queued` does). The frontend status-rank maps (`live-jobs.ts`, `jobUpdateReducer.ts`, `hydration/index.ts`) rank it with `queued`, so the live Queue page shows it. The `jobs.lifecycle` `StudioJobStatus` union and its command map are unchanged, although the backend does emit the status on that topic today. Startup recovery (`recovery.py` `_RECOVERABLE_STATUSES`) also picks up a `waiting_for_resources` row, because a task parked by a paused orchestrator keeps that status in `processing_queue` and must be re-submitted after a restart as a `queued` one is; the recovered context carries it as `_recovered_from_status`, and recovery publishes `preparing`, so the stale status does not persist. Regression tests: `tests/orchestration/test_recovery_db_integration.py::test_recoverable_contexts_found_for_waiting_for_resources_job`, `tests/db/test_state_rules.py::test_waiting_for_resources_is_kept_and_can_advance`, `tests/db/test_state_job_guards.py::TestStatusPriorityCoversStatus`, `tests/db/test_db_queue.py::test_waiting_for_resources_row_counts_as_active`, `tests/orchestration/test_submit.py::TestOrchestratorPausedSubmit`, `tests/api/test_waiting_for_resources_active.py`, `tests/orchestration/test_waiting_for_resources_emit_gate.py`, `tests/orchestration/test_waiting_cancel_race.py`, `frontend/tests/unit/store/waitingStatusRank.test.ts` (R1 revert-checked: red on pre-fix code, green after). |
| 1.15.0  | 2026-10-03 | **§7.3b/§7.3c/§7.3d: the safe maximum is the guide, a hard limit is the wall (#285).** The estimate from 1.14.0 is now the default and the guide, and a save is refused only above a hard limit: the same formula with the 20 percent reserve at zero on both RAM and VRAM (never below the safe maximum). The refusal keeps the code `parallel_cap_unsafe` and its body now carries `safe_maximum` and `hard_maximum` per violation. `GET /api/engines/concurrency` adds per-engine `hard_max` and top-level `global_hard_max`, `global_cap` and `global_cap_is_auto`. An unset `tts_parallel_cap` is no longer seeded into the settings store; it resolves at read time to `min(2, safe max)` per engine from a result cached per engine for 30 s (`cap_default.resolve_live_effective_cap`, used by admission, the ETA bracket and the GET), with precedence settings, then `TTS_PARALLEL_CAP`, then automatic. A stored whole number of 1 or more is never rewritten; other numbers are coerced to a whole number of at least 1, and an unreadable value is dropped on the next save. Unmeasurable memory resolves to 1. The chapter pool takes `min(2, global safe max)`, and an engine with a footprint of 0 keeps its manifest ceiling. There is no admission clamp to the hard limit and no re-check after save. |
| 1.14.0  | 2026-10-03 | **§7.3d save-time safe maximum for parallel caps (#251).** Studio now refuses to save a parallel-render cap the machine cannot safely run (four workers of a roughly 4 GB model froze a 24 GB Mac). Per engine, `safe_max = max(1, min(manifest_max, floor(budget / footprint)))`, where `budget = available RAM - 20% of total RAM + (running renders x footprint)` (the same 20% headroom applies to VRAM where measurable) and the footprint is the manifest's `resource.vram_mb`; a footprint of 0 keeps the manifest ceiling even when memory is unmeasurable. Violations carry the known engine id and `basis` of `memory` or `unmeasurable`. Engines are enumerated from the plugin manifests on disk (folders matching the loader's `^tts_[a-z][a-z0-9]{1,14}$` rule) unioned with the TTS Server registry, so a down server or a plugin that failed to load is still checked; a 503 with a plain string detail is returned only when the request would raise a cap AND no engine is known at all, and a request that cannot raise a cap always succeeds. One lock is held across check and write on both routes, and the POST runs it off the event loop. One check on effective caps over every known engine guards both write paths (`POST /api/settings` and `PUT /api/engines/{engine_id}/concurrency`) and refuses with a coded 422 (`parallel_cap_unsafe`) only when an engine's effective cap goes up and ends above its safe maximum; a non-numeric or non-finite cap value (including `Infinity` and `1e400`) is refused with 422 `invalid_cap`, while a per-engine value of `null` clears that override (dropped before saving, so the guard checks exactly what is stored). `GET /api/engines/concurrency` gains `safe_max`, `global_safe_max` and `memory_measurable`, and the PUT route's out-of-range 422 body moves to the coded `cap_out_of_range` shape. Runtime admission (§7.3c) is unchanged. |
| 1.13.4  | 2026-08-28 | **Issue #238 — recovered synthesis jobs crashed startup recovery with `ValueError: engine_id is required`.** Root-caused to one defect, not two. `SynthesisTask.from_task_context()` (§5.3 step 5) read only `payload.get("engine_id", "")`, but a recovered payload is a raw `processing_queue` row (per `list_jobs_by_status`'s own docstring) whose column is `engine` — there is no `engine_id` key anywhere in a raw DB row, so this affected every recovered plain (non-chapter-fanout) `SynthesisTask` since the recovery path was introduced, not just the reported job. The DB row observed with `status="cancelled"` at crash time is **not** a separate filtering bug — confirmed against §5.3 step 3: `reconcile_queue_status()` intentionally cancels the snapshotted rows between snapshot and recover(), "this is expected and intentional." The crash simply prevented `run_startup_recovery()` from ever reactivating that row back to `queued`/`preparing` per step 5's normal flow. Fixed: `from_task_context` now resolves `engine_id = payload.get("engine_id") or payload.get("engine") or ""`. Also hardened: the background thread `recover()` spawns per job to call `submit()` had no exception handling around the actual thread body — an uncaught exception inside a real thread's target is invisible to the parent stack (Python's default excepthook only prints it to stderr), so a resubmission failure silently dropped the job, stuck forever in whatever terminal status reconciliation had already written, with no trace in the app's own logs or progress stream. The thread body now catches any exception, logs it, and publishes `status="failed"` with `reason_code="recovery_submission_failed"`. Regression tests: `tests/orchestration/test_recovery_db_integration.py::TestRecoveredSynthesisEngineField`, `::TestRecoverySubmissionCrashIsSurfaced` (R1 revert-checked — red on pre-fix code for the correct reason, green after). |
| 1.13.3  | 2026-08-26 | **Third finding in the same feature: the 1.13.2 fix only closed the LIVE broadcast half of the render-batch-count bug.** `ChapterSynthesisTask._publish_progress` has two separate writes per tick — `service.publish(...)` (the WS broadcast, fixed in 1.13.2) and a "Durable refresh (2026-07-07 fix)" `update_job(..., **update_kwargs)` call that keeps the job ROW current for REST-hydrated reads. `update_kwargs` never included `render_group_count`/`completed_render_groups`, so a restarted app's job row showed both as `null` even after real progress ticks (confirmed live in `state.json`). Effect: any REST-hydrated read (page load, reconnect, a fresh queue fetch, recovery-after-restart) still fell back to the raw per-sentence segment count, self-healing only once a WS tick happened to land on an already-open tab. Fixed: `update_kwargs` now unconditionally includes `render_group_count`/`completed_render_groups` (always available at this point, unlike the optional `eta_seconds`). Regression test: `tests/orchestration/test_chapter_render_group_counts_durable.py` (R1 revert-checked — red on pre-fix code, green after). |

| 1.13.2  | 2026-08-26 | **Two live bugs (owner-reported, live screenshot): a chapter's progress card showing the raw per-sentence segment count instead of the real render-batch count, and chapters admitted out of submission order (a later-queued "Part 19" chapter started rendering before an earlier-queued "Part 9" chapter, right after "Part 8" finished).** Root cause 1: `ChapterSynthesisTask._publish_progress` (the W-PAR parallel chapter-fanout path — `is_chapter_fanout=True`, which bypasses `orchestrator_helpers.py`'s generic `_dispatch_segment` entirely) never passed `render_group_count`/`completed_render_groups` to `ProgressService.publish`, even though it already computed both (`total`/`completed`, the same numbers `progress` derives from) — so the frontend's real-batch-count display (`progress-presentation.md`, shipped in this same file's 1.13.1-era `SegmentRenderMonitor` fix, #231) fell back to the raw `segments.length` for every chapter dispatched through this path. Fixed: `_publish_progress` now passes `render_group_count=total, completed_render_groups=completed`. Root cause 2: `EngineClassSemaphore.try_acquire` (§7.2) had no concept of arrival order — every waiting task polled it independently roughly once per second, and whichever poll happened to land right after a slot freed won, regardless of which task had been queued (and polling) longest. With several chapters sharing one `CHAPTER_ADMISSION_ENGINE_CLASS` pool (§ResourceClaim.chapter_admission), this let a later-queued chapter jump ahead of earlier-queued ones still waiting. Fixed: §7.2 now enforces FIFO waiter fairness at the semaphore level (see §7.2 for the mechanism and its explicit non-goal: it does not implement §6's priority-bucket ordering — see the new drift note under §6). Also discovered and recorded, not fixed here: `choose_next_task`/`_task_sort_key` (§6) are dead code — never called from the live admission path — so §6's priority-bucket behavior is currently aspirational for real dispatch. Regression tests: `tests/orchestration/test_chapter_render_group_counts_published.py`, `tests/orchestration/test_engine_semaphore_fifo_fairness.py` (both R1 revert-checked — red on pre-fix code, green after). |
| Version | Date       | Summary                         |
|---------|------------|---------------------------------|
| 1.49.3 | 2027-01-02 | **A resumed job that cannot be started ends as `failed`** (`recovery_submission_failed`), with a message, instead of staying `cancelled` with nothing shown. |
| 1.49.2 | 2027-01-02 | **A resume that fails part way keeps only the unsubmitted jobs held (§5.3a)**, so a later discard never marks a submitted job cancelled. |
| 1.49.1 | 2027-01-02 | **Held jobs (§5.3a).** A failed write of the record keeps the earlier held jobs; a held job whose chapter was deleted is dropped with a log line. The prompt ignores a list that arrives after an answer and backs off from 2 to 30 seconds while the request fails. |
| 1.46.1 | 2026-12-29 | **Queueing a line keeps a chapter's error.** `POST /api/segments/generate` no longer moves an errored chapter to unprocessed; a finished line job does, once no line is failed. |
| 1.46.0 | 2026-12-29 | **A line retry lifts a chapter error.** A finished line job sets an `error`/`failed` chapter back to `unprocessed` only when no line in it is failed; it never marks it rendered. Queueing before the engine server has reported its engines answers 503 "Engines are still starting. Try again in a moment." |
| 1.27.0  | 2026-12-22 | **A forced update never lifts a terminal job back out of its terminal state except through a reset (#249 hardening).** In-dispatch telemetry is published with `force`, and `force_broadcast` bypassed every terminal guard, so one late forced `running` frame moved a finished job, its `processing_queue` row and its `chapters.audio_status` back to running until a restart re-ran the job. A known source: a registry-handler render writes `done` while its log listener, which accepts every line without a task id, is still registered. Now `should_drop_terminal_update` drops a forced update whose status is neither terminal nor a reset (`queued`/`preparing`), and the ProgressService emit gate applies the same rule to forced frames (treating the task's own `completed` frame as terminal). Forced status-less and terminal-to-terminal updates still apply. I14/I15 amended. The cause of the owner's #249 observation is not confirmed: chapter fan-out renders register no parent listener. |
| 1.26.0  | 2026-12-22 | **#485: a segment group that fails permanently (retry spent) is saved as `audio_status = 'failed'` on its rows, so the failed lines stay listed after the live map clears; the chapter stitch runs once over every group in manuscript order when nothing failed (punctuation-only rows render as 650 ms of silence, see text-processing.md 1.2.0). TTS Server stderr/stdout lines are re-logged at the level the server wrote (ERROR/CRITICAL, WARNING; the rest DEBUG), with traceback lines carried at the error's level; only traceback-shaped lines (indented frames, the Traceback/chained-exception headers, the final `SomeError:` line) carry it, so one error cannot promote later chatter, and promoted lines pass through the log redactor.** |
| 1.13.1  | 2026-08-26 | **Follow-up to 1.13.0 — the new `"chapter_admission"` engine class deadlocked against the global cap backstop.** Adversarial review found that `reserve_task_resources`'s global cap backstop (`MAX_GLOBAL_CONCURRENT_SYNTHESIS`, ONE shared module-level semaphore) fires for ANY truthy `engine_class`, including `"chapter_admission"` — so a chapter's claim and every one of its own children's claims competed for the same limited global pool. A chapter holds its global-cap slot for its ENTIRE lifetime (until every child finishes), so with `tts_parallel_cap` raised to meet/exceed `MAX_GLOBAL_CONCURRENT_SYNTHESIS` and that many chapters queued, every chapter's own children were denied a global slot forever — a genuine deadlock, worse than the throughput bug 1.13.0 fixed. (Reachable via the existing `POST /system/settings` `tts_engine_caps` override too, since it accepts any dict key with no allowlist against real `engine_id`s — flagged as a separate, now-inert hardening gap, not fixed here.) Fixed: `reserve_task_resources` now skips the global cap backstop specifically for `engine_class == CHAPTER_ADMISSION_ENGINE_CLASS` (`resources.py`) — the per-engine-class and per-engine-id `chapter_admission` semaphores still apply normally, so chapters are still capped by `tts_parallel_cap`; only the double-counting against the shared global pool its own children also need is removed. `release_task_resources`'s unconditional `_global_cap_gate.release(task_id)` call is unchanged and stays correct (idempotent no-op for a task_id that never acquired the slot). |
| 1.13.0  | 2026-08-26 | **Chapter-level admission gate closed (issue #228).** `ChapterSynthesisTask` previously carried no `resource_claim` at all, so `TaskOrchestrator.submit()`'s `_claim_to_dict(getattr(task, "resource_claim", None))` produced an empty `engine_class` — which skips every gate in `reserve_task_resources`, including the global backstop (§7.3a/§7.4a all assumed a claim exists). Chapters were admitted completely unconditionally: at `tts_parallel_cap=2`, submitting 5 chapters showed all 5 as `status="running"` with a live ETA countdown instantly, while only 2 were genuinely doing anything (their segments blocked in `SegmentSynthesisTask`'s own admission loop, which polls silently). Fixed: `ChapterSynthesisTask.__init__` now sets `self.resource_claim = ResourceClaim.chapter_admission()` — a NEW, dedicated engine-class/engine-id pool (`"chapter_admission"`), deliberately separate from any segment-level pool (sharing one would deadlock at cap=1: the parent holds the only slot while its own children wait forever for a slot the parent holds). Its live limit still tracks the SAME `tts_parallel_cap` operator setting segments already use, via the existing `resolve_effective_cap` machinery (`manifest_max` set high enough it never itself clamps). Companion fix, same change: `TaskOrchestrator.submit()` used to publish `status="preparing"` right after reconciliation, BEFORE entering the admission wait loop — so a chapter genuinely parked waiting for a slot showed "preparing" (no visible cause) rather than "queued" for however long the wait lasted. The `preparing` publish now fires only once a slot is actually held, immediately before dispatch; a task denied admission repeatedly stays `"queued"` the whole time. No new setting added — one cap value still means "this many things render with an honest countdown at once," now enforced at both the chapter and segment level. |
| 1.12.2  | 2026-07-14 | **Stats — per-engine calibration never records an `engine="mixed"` sample.** "Mixed" is a job-level container label, not a real synthesizing engine (ADR-0004) — each render group inside a mixed chapter already resolves to a real engine (xtts/voxtral) via `group["engine"]`. Previously `_record_render_stats_inner` (`app/orchestration/scheduler/orchestrator_helpers.py`) wrote exactly one `render_performance_samples` row per completed job under `engine=str(payload.get("engine_id"))`, which is literally `"mixed"` for a mixed chapter — polluting the Engines page with a bogus "Mixed Synthesis" calibration baseline while starving xtts/voxtral's own baselines of the work actually done through Mixed. Fixed: `tts_engines/tts_mixed/handler.py`'s `render_one_group` now times each group's real `_render_segment` call and emits a new marker, `[SEGMENT_ENGINE_SAMPLE] {segment_id} {engine} {chars} {duration_seconds}` (four whitespace-separated tokens, same convention as `[SEGMENT_SAVED]`), only after the group's artifact passes INV-3 validation. The orchestrator's marker listener parses it into a per-dispatch `timing["mixed_segment_samples"]` list (in-memory only — fully consumed within the same `_dispatch_segment` call, no cross-restart persistence needed). At the sample-recording call site, a job whose `engine_id == "mixed"` no longer calls `record_render_sample(engine="mixed", ...)` at all; instead it loops over `mixed_segment_samples` and records one sample per group under that group's real engine. If no per-group samples were captured (stale engine build predating the marker, or every group was reused/cached so nothing synthesized), it records nothing and logs a warning — it does NOT fall back to the old single "mixed" row. Non-mixed jobs are unaffected (byte-identical). INV-6 (orchestrator is the sole render-performance-sample writer) is preserved — the mixed handler only emits a marker, it never calls `record_render_sample` itself. See `system-architecture.md`'s marker/event-envelope section for the sibling note on the new marker's shape. |
| 1.12.1  | 2026-07-14 | **XTTS manifest ceiling raised `2 → 8` (owner directive).** `tts_engines/tts_xtts/manifest.json`'s `behavior.max_concurrent_workers` moved 2 → 8, matching `MAX_GLOBAL_CONCURRENT_SYNTHESIS` and the Settings slider's max — the manifest was silently clamping `tts_parallel_cap`/`tts_engine_caps["xtts"]` with no UI feedback when a user raised the setting above 2. The user's own `tts_parallel_cap`/per-engine-cap setting (still defaulting to 2) is now the real, user-explorable lever for XTTS concurrency up to the global backstop; the manifest is no longer an effective ceiling in practice. VRAM/OOM risk from running more concurrent warm workers than the GPU can hold is now the user's own tradeoff, same as any other resource-heavy setting. Voxtral/Mixed unchanged (`max_concurrent_workers: 1`, not the same "arbitrary author ceiling" case). Full detail in `system-architecture.md` §3.1/1.7.1. |
| 1.12.0  | 2026-07-11 | **§7.3b/§7.4a — live cap admission (W-PAR task 014), corrects a stale claim in this same section.** §7.3b previously stated "`_manifest_resource_claim` calls `resolve_effective_cap` when building each `ResourceClaim.cap`" — no longer true: `ResourceClaim.cap` (plus a new `manifest_max` field, same value) is now the **structural manifest ceiling only**; `resolve_effective_cap` is called fresh inside `reserve_task_resources` on every admission attempt instead, via a new optional `limit` parameter on `EngineClassSemaphore.try_acquire`. This closes the actual gap the stale sentence implied was already closed: previously, changing `tts_parallel_cap`/`tts_engine_caps` had no effect on already-queued/in-flight work until a process restart (the effective value was frozen into the claim at task-construction time, and the semaphore itself is grow-only, §7.4a). Now a settings change reaches every currently-waiting admission attempt (orchestrator's ~1s retry loop, per-child segment dispatch's ~0.5s retry loop — confirmed each child reserves individually, not via one shared parent reservation) within one retry cycle, with no restart and no eviction of in-flight tasks (`release_task_resources` was already, and remains, unconditional). `ensure_min_cap` (§7.4a) is untouched and only ever receives the manifest ceiling. New `GET`/`PUT /api/engines/{engine_id}/concurrency` (`api-conventions.md` gets the request/response shape) backed by a new single-key-merge `state_settings.set_engine_cap` (avoids two engines' overrides clobbering each other via a whole-`tts_engine_caps` replace). See `system-architecture.md` §3.1b for the full mechanism. |
| 1.11.6  | 2026-07-06 | **§7.3a/§7.4 — `ENGINE_CLASS_ADMISSION` now defaults ON (owner directive), closing the gap left by 1.11.5.** 1.11.5 raised `tts_parallel_cap`'s default 1→2 but left the admission gate that actually lets concurrent segments render (`_engine_class_admission_enabled` in `app/orchestration/scheduler/resources.py`) defaulting OFF — so every synthesis claim still funnelled through the legacy single-flight exclusive gate regardless of the cap setting, and chapter renders stayed genuinely sequential despite the setting/toggle suggesting otherwise. Found while root-causing an owner report of confusing, jumpy segment highlighting during a render — the highlighting behavior traced to real chunk-group batching + this dormant gate, not a rendering-layer bug. `_engine_class_admission_enabled()` now returns `True` unless `ENGINE_CLASS_ADMISSION` is explicitly set to `"0"`/`"false"`/`"no"`/`"off"` (previously: `True` only for `"1"`/`"true"`/`"yes"`/`"on"`, `False` otherwise). Companion test updates: `tests/orchestration/test_engine_semaphores.py`'s `TestShipsDarkCrossClassSerialization` renamed to `TestPerClassAdmissionDefault` (default-on cross-class concurrency test added; the old default-off assertion moved to an explicit `ENGINE_CLASS_ADMISSION=0` test) and `tests/orchestration/test_eta_bracket_and_engine_cap.py::test_currently_live_engines_unaffected_toggle_off` now forces the env var off explicitly rather than relying on it as an ambient default. |
| 1.11.5  | 2026-07-05 | **§7.3b — parallel rendering is now the shipped default (owner directive, superseding the W-PAR task 007 "ships dark" cap=1 default).** `DEFAULT_GLOBAL_CAP` (`cap_settings.py`) and the `tts_parallel_cap` default materialized by `state_settings._default_state()`/`_normalize_settings` both raised `1 → 2`. Rationale: sequential rendering is just the cap=1 case of the same fan-out code path, not a mode worth maintaining separately, and the owner does not want the two behaviors treated as parallel product surfaces. Reachable in-app via a new "Parallel Segment Rendering" toggle on Settings → General → Core Synthesis Defaults (`GeneralSettingsPanel.tsx`, POSTs `{tts_parallel_cap}` as JSON) — no env var or config-file edit needed for a running install. `effective_cap = min(2, manifest_max)` still applies, so Voxtral/Mixed (`max_concurrent_workers: 1`) remain sequential by their own manifest ceiling; only XTTS (`max_concurrent_workers: 2`) is affected. INV-1's cap=1-parity guarantee is unchanged — only the default value moved, the byte-identical-at-cap=1 contract still holds and is still tested. Companion fix (same investigation, §2.6/§2.7 territory in `progress-presentation.md`): the Chapter Editor's pre-first-segment "cold start" status pill (`ChapterHeader.tsx`, shown before any `active_segment_id` exists so the animated `PredictiveProgressBar` hasn't mounted yet) now carries the shared `.is-running`/`calm-pulse` animation while `queueStatus === 'Preparing'`, instead of sitting static for the whole model-load window. |
| 1.11.4  | 2026-07-05 | **§3.10 second escaped defect — the Phase 1 visual check's OTHER failure mode: `active_segments_map` never populated during a render, even after the routing crash (1.11.3) was fixed and a chapter rendered successfully at cap=1.** Root cause: `_current_active_segments_map` only ever ran inside `_publish_progress`, itself only called from the `as_completed` loop at group-COMPLETION boundaries — structurally always empty (the just-finished child excluded, the next not yet started), regardless of concurrency level. Separately, `build_chapter_progress_event` had no `active_segments_map` parameter at all, so even a correctly-populated map could never reach a `chapters.progress` frame (the delivery leg). Diagnosed via a multi-agent design panel plus independent plan verification, which caught both the missing delivery leg AND a lifecycle-ordering bug in the panel's initial timer-based proposal — leading to a simpler event-driven fix with no new timer/thread/join lifecycle at all. Fixed: `_on_child_segment_tick` (event-driven, diff-gated, `skip_job_updated=True`) replaces completion-boundary sampling; `build_chapter_progress_event` + `ws.py` gain the delivery leg. Frontend companion fix (same change): `useStudioChapter.ts` was silently discarding an already-delivered `segmentProgress` prop (real per-segment live data from the existing `segments.progress` stream) — now used as a fallback active-segments map when the backend hasn't supplied its own (backend `{}` always wins — a real "nothing rendering" signal must not be overridden by stale local data). |
| 1.11.3  | 2026-07-05 | **§3.10 escaped defect fixed — fan-out children were silently routed through a legacy per-engine registry handler instead of the bridge, for any engine with one registered.** Found during the owner's W-PAR Phase 1 👁 visual check (a real cap>1 render of an xtts chapter failed with a `text must not be empty` 422). Root cause: `_dispatch_segment`'s step-1 registry lookup (`app.jobs.registry.JobHandlerRegistry.get_handler`, matches on engine name alone) ran unconditionally, ahead of `_SyntheticSegmentTask`'s intended `prefers_local_execution`/`to_bridge_request` routing (documented in 1.9.0 above) — so every xtts AND voxtral fan-out child (both still have legacy `engine_handlers` registrations; only `mixed` has none) actually executed the legacy whole-chapter handler (`handle_xtts_standard`), which re-derives ALL of the chapter's remaining groups from a live DB query with no per-child scoping. The first-dispatched child silently rendered every sibling's work too; every subsequent child then found nothing left and unconditionally called the bridge with an empty script/text (no guard existed), producing the 422. Fixed: (1) `_SyntheticSegmentTask.skip_registry_dispatch = True` makes `_dispatch_segment` skip the registry lookup for fan-out children (new opt-in `getattr` check, `False` for every other task — INV-1 unaffected); (2) `handle_xtts_standard` now treats an empty post-filter `script` as success (`rc = 0`, falls through to the existing stitch block) instead of calling the bridge with an empty payload — defense-in-depth for any future caller that reaches this legacy path with nothing left to render. Diagnosed via a multi-agent reasoning panel plus independent adversarial verification; captured as a durable review lesson (per-engine routing coverage + pre-flight empty-payload guard + the "shared handler reused at a new call site" recurring pattern). |
| 1.11.2  | 2026-07-04 | **§3.7 residual drift closed.** `_group_is_done` (xtts standard path, `tts_engines/tts_xtts/plugin/studio/standard_handler.py`) now gates reuse via the new `StudioPluginContext.is_valid_segment_artifact(path)` method (a thin public wrapper around the same `_is_valid_segment_artifact` check `group_needs_render` uses) instead of bare `chunk_path.exists()`. §3.7's "validated artifact metadata... never raw file existence alone" claim is now true for all three render paths (xtts bake, voxtral bake, mixed, and xtts standard); no known residual drift remains. Observable change: a zero-byte or duration-insane segment WAV on the standard (non-bake) xtts path is now healed to `unprocessed` and re-rendered instead of being wrongly treated as done. |
| 1.11.1  | 2026-07-04 | **§3.7 reuse-gate realignment recorded (PL-2) + residual `_group_is_done` drift flagged.** §3.7's claim that per-group reuse is decided "against validated artifact metadata — never raw file existence alone" was written in the 1.4.0 spec reconcile while the xtts and voxtral bake `_group_needs_render` locals still used a bare `expected_path.exists()` check (only the mixed handler's INV-3 version matched the spec). PL-2 consolidated all three into `StudioPluginContext.group_needs_render` (`app/studio_plugin_sdk/context.py`), which standardizes on the validated-artifact logic (`_is_valid_segment_artifact`: exists, non-empty, and — when parseable as a WAV — a sane header duration `0 < d <= 3600s`) plus per-segment DB state — so the xtts/voxtral bake paths now actually match §3.7 (observable change: a zero-byte or duration-insane segment WAV is re-rendered instead of reused). **Residual drift, not yet resolved:** `_group_is_done` (xtts standard path, `tts_engines/tts_xtts/plugin/studio/standard_handler.py`) still gates reuse on bare `chunk_path.exists()` + DB status; §3.7's sentence now scopes its validated-metadata claim accordingly. Upgrading `_group_is_done` to `_is_valid_segment_artifact` is an open owner decision, not implied by this row. |
| 1.11.0  | 2026-07-04 | **W-PAR enable-gate — ephemeral child fan-out tasks never create a durable Job row (Finding A) + size-weighted, order-independent chapter completion.** `TaskContext` gains an `ephemeral: bool = False` field; `_SyntheticSegmentTask.describe()` (the per-child task each `SegmentSynthesisTask` dispatches through `_dispatch_segment`) sets it `True`. For any `ephemeral` context, `orchestrator_publish.OrchestratorPublishMixin._publish` skips ALL durable job-state writes (`put_job`/`update_job`) and calls `ProgressService.publish(..., ephemeral=True)`, which suppresses the JOB-scoped emissions (`jobs.lifecycle`, `queue.items`, `chapters.progress`) while still emitting SEGMENT-scoped frames (`segments.progress` ticks + the prev→new `SEGMENT_SAVED` transition) — a chapter fan-out with N chunk groups now produces exactly ONE durable `Job` row (the parent, INV-4), not N+1 phantom `{parent}-seg-{index}` rows, and the live per-segment progress bar (frontend-keyed by real segment id) keeps working (review-ratchet fix, same change — the original all-frames early return killed it). Chapter-level visibility for concurrent children remains owned by the PARENT's own `active_segments_map` aggregation (`ChapterSynthesisTask._current_active_segments_map`/`_publish_progress`). Separately, `app.db.segments.chapter_completion_by_size(chapter_id) -> (done_chars, total_chars)` is a new reusable query helper (`LENGTH(text_content)`-weighted, `audio_status = 'done'` is the sole completion value) intended for resume/recompute call sites — **no caller is wired yet** (recorded explicitly per the 1.9.3 computed-but-not-wired convention; direct unit coverage lives in `tests/db/test_chapter_completion_by_size.py`); `ChapterSynthesisTask._publish_progress` now ALSO computes a size-weighted ratio from each child's in-memory `group["text_length"]` (order-independent — no dependency on mid-render DB status-write timing) and passes it through the existing `grouped_progress` kwarg, so `groupedProgress` (`live-events.md` 1.9.0) reflects completed manuscript-TEXT-size fraction, not segment count, regardless of which order unequal-size segments complete in. The count-based `progress` field is unchanged and still published alongside it. |
| 1.10.0  | 2026-07-03 | **W-PAR task 007 — cap-default-1 toggle surfaced as a Studio setting (§7.3b) + per-engine-id admission ceiling (§7.4a, folded-in merge-gate finding).** `tts_parallel_cap` (global, default 1) and `tts_engine_caps` (per-engine override dict) are now real settings (`GET/POST /api/settings`), falling back to `TTS_PARALLEL_CAP`/`TTS_ENGINE_CAPS` env vars — same settings-then-env precedence as `api_priority_mode`. `app.orchestration.scheduler.cap_settings.resolve_effective_cap(engine_id, manifest_max)` computes `min(requested_cap, manifest_max)` with no engine-ID branching (INV-5); the manifest is always the ceiling. Default stays byte-identical to pre-007 (`tts_parallel_cap=1`). Also closes a latent gap in the grow-only class semaphore (commit `7dd218aa`): a new independent per-`engine_id` semaphore registry (`get_engine_id_semaphore`) is checked alongside the class-level gate whenever a claim declares `engine_id`, so one engine's declared cap can never be inflated by a same-class sibling's larger request. Not observable today (only XTTS resolves to `"gpu"`; additive/opt-in for callers that don't declare `engine_id`). `EngineClassSemaphore` also now hard-rejects growing the `"exclusive"` class above cap=1. |
| 1.9.0   | 2026-07-03 | **§3.10 — live concurrent segment fan-out wired (W-PAR 008, the enable-gate).** `app/api/routers/generation.py`'s chapter-render/bake submission now constructs `ChapterSynthesisTask` (concurrent fan-out, `app/orchestration/tasks/segment_synthesis.py`) instead of the sequential `SynthesisTask` for engines using segment orchestration. `orchestrator_helpers._dispatch` bypasses `_dispatch_segment` for the PARENT (`is_chapter_fanout` flag) and calls `task.run()` directly; each child reuses `_dispatch_segment` via `make_dispatch_segment_bridge_call` (mixed-engine groups call the newly-extracted `render_one_group`, never the full chapter-terminal `handle_mixed_job`; other engines use the existing bridge path). Recovery reconstructs `ChapterSynthesisTask` from a bare context (`_reconstruct_chapter_task_from_context`) with K-of-N resume wired to `_group_needs_render`/`_group_ready_audio_path`. Fixed alongside: a stitch-barrier bug where a recovery-skipped (already-valid) group's existing audio never reached the final stitched paths. `active_segments_map` (`live-events.md` 1.9.2) now emits genuine multi-entry snapshots at cap > 1. At `max_concurrent_workers=1` (default; requires an explicit manifest cap raise to enable visible parallelism) behavior is byte-identical to the pre-008 sequential path, pinned by a dedicated old-vs-new event-sequence regression test. **Review-pass amendments (same change, 2026-07-03):** (1) the parent consumes each child future AS IT COMPLETES (`as_completed`, not an all-complete barrier) so chapter-level progress and `active_segments_map` advance mid-render; INV-7 is unaffected (all futures are still joined before stitch/terminal work). (2) `stitch_fn` is a RAISE-on-failure contract — `ChapterSynthesisTask.run()` converts a stitch raise into a failed `TaskResult`, so a failed stitch can never terminal-publish as done with no chapter WAV. (3) `active_segments_map` entries require a child that has STARTED and not resolved (queued-behind-the-pool children are excluded), and the parent writes an explicit empty map (`{}`, force-broadcast) at any terminal outcome so stale rendering entries never ride terminal frames. (4) Recovery reconstruction falls back to `SynthesisTask.from_task_context` for segment-scoped payloads (`segment_ids` present) — only whole-chapter renders reconstruct as chapter fan-outs. |
| 1.8.0   | 2026-07-02 | **§3.10 — per-segment dispatch isolation (W-PAR 003) + `active_segments_map` (C2 contract).** `orchestrator_helpers.py`'s dispatch is now a thin `_dispatch(...)` fan-out driver over `_dispatch_segment(...)`, which owns fully isolated per-segment timing/marker/model-load state in its own local scope (closure isolation, not a shared dict keyed by `segment_id` — INV-6). At today's N=1 fan-out this is byte-identical to the pre-003 single-`_dispatch` path (INV-1) — one call, same event sequence. `_dispatch_segment` returns a `SegmentResult` (isolated `timing`/`marker_state`/`segment_load_observed`/`segment_starts`/`segment_announced`) so a future multi-child fan-out (task 005/enable-gate) can aggregate per-segment `SegmentResult`s without reaching into shared mutable state. The orchestrator additionally publishes an **additive** `active_segments_map` snapshot (`live-events.md` 1.9.0, C2 contract) alongside the existing single-active `active_segment_id` fields — absent unless the dispatch path has a concurrent-segment snapshot to report. `broadcast_job_updated`'s transition-based `segments.progress` emission (prev/new `active_segment_id`) is UNCHANGED in this version — correct as-is at N=1 (there is exactly one prev→next handoff per chapter today) — and is deferred to task 005/enable-gate for the per-child-completion rework once fan-out > 1 is wired into the live dispatch path. |
| 1.7.0   | 2026-07-02 | **§3.9 — client retention for `pre_load_eta` (W-MIX-LA load-aware ETA).** Doc catch-up for behavior shipped in `64a39c34`: the global queue row (`QueueItem.tsx`) derives `preparingWithEta = displayStatus === 'preparing' && rawEtaSeconds > 0` and retains its active display params (started/eta/etaBasis) when true, so a cold-engine dispatch's proactive `pre_load_eta` frame (`live-events.md` 1.8.0) shows a countdown instead of being suppressed by the plain-`preparing` param-discard rule. Presentation-only; does not affect durable status (§3.8) or fabricate a value absent real ETA history. |
| 1.6.0   | 2026-06-26 | **W-PAR task 001 — per-engine-class counting semaphores (§7).** `GpuAdmissionGate` / `ExclusiveAdmissionGate` binary gates replaced by `EngineClassSemaphore` counting semaphores keyed by engine class (``"gpu"``, ``"cpu_heavy"``, ``"cloud"``). Each engine declares `behavior.max_concurrent_workers` in its manifest (default 1); the scheduler sizes the semaphore to that cap. Global cap backstop (`MAX_GLOBAL_CONCURRENT_SYNTHESIS`, default 8) checked first. Ships dark behind `ENGINE_CLASS_ADMISSION` (default OFF, §7.3a): until enabled (task 007) every synthesis-class claim routes through the single shared exclusive gate, preserving the pre-W-PAR invariant that xtts/voxtral/API synthesis all serialize against one another (INV-1). Closes W5: `SynthesisTask` for `mixed` engine no longer uses `ResourceClaim.none()` — claim is derived from the manifest resource block + cap. No engine-ID string comparisons remain in `resources.py` (INV-5). |
| 1.5.1   | 2026-06-26 | §3.8 refinement: the per-group preparing phase's `indeterminate=true` / ETA suspension is carried on the `LOADING_MODEL` frame (fired only on a real model-load marker for the active group), not on the every-segment `SEGMENT_PENDING` announce — which stays ETA-neutral so warm renders don't flash. Matches `live-events.md` 1.7.1. |
| 1.5.0   | 2026-06-26 | **Distinguish the per-group render PHASE (preparing/synthesizing, carried by `reason_code` on live frames) from the durable monotonic job-status lifecycle. A group's preparing phase during model load MUST NOT regress a running job's durable status to `preparing` (INV-1). Documents the W3 mixed model-load ETA-suspension backend signals. See §3.8.** |
| 1.4.1   | 2026-06-25 | Clarify `synthesis_duration_seconds` is synthesis-only render time, derived from engine-confirmed group timing and excluding model-load windows; aligns mixed render timing with the orchestrator-owned sample path. |
| 1.4.0   | 2026-06-19 | **Rebuild vs queue semantics documented (§3.7) + `force_rerender` field (§2) + I18.** The shipped behavior was previously undocumented: queue (`POST /processing_queue`, `force_rerender=False`) is additive — deletes nothing, reuses existing segment WAVs per-group and concatenates; rebuild (`POST /chapters/{id}/reset` then `force_rerender=True`) is destructive — deletes all segment WAVs, resets `audio_status`, and re-synthesizes every group. `force_rerender` guards reuse identically in all three render paths (xtts standard, xtts bake, voxtral bake). Backfills the spec for commits 3a834144 / 6373e9ad / 23a3b7d5. |
| 1.3.0   | 2026-06-19 | Cooperative-cancel lost-update fix (I17): `cancel()` synchronously detaches the task's engine-log listener (after `on_cancel()` sets the cancel flag), and both `[SEGMENT_SAVED]` `audio_status="done"` write sites — the orchestrator `log_listener` and the xtts handler's `chapter_on_output` — drop the write when the task is cancelled. Prevents a straggler save from the not-yet-stopped subprocess resurrecting segment state a chapter reset just cleared (which made the next render reuse stale audio). Prompt subprocess-stop remains a follow-up (G6). |
| 1.2.2   | 2026-06-16 | Bug fix: `apply_status_regression_guard` now allows terminal→`preparing` (not only terminal→`queued`); matches §3.5 / `is_terminal_reset` / drop-guard which already treated both as valid resets. Fixed by expanding the `ACTIVE_STATUSES` check in `app/db/state_job_guards.py`. |
| 1.2.1   | 2026-06-16 | §3.2 corrected line citations: `put_job` remap at `app/db/state_jobs.py:74-75`, `update_job` remap at `app/db/state_jobs.py:188-189`. |
| 1.2.0   | 2026-06-13 | §10 Presentation surfaces added: documents where jobs are shown (queue drawer = glance, Activity page = depth) per north-star decision 9; dead `/queue` opens the drawer and bounces back; both surfaces read the same job data (live-events.md `queue.items` row authority) |
| 1.1.2   | 2026-06-11 | Terminal latch at the ws broadcast chokepoint (live-events.md §"Terminal ordering guarantee"): terminal reset / `queued`/`preparing` re-entry unlatches; `delete_jobs`/`clear_all_jobs` clear latch entries (§3.5) |
| 1.1.1   | 2026-06-11 | §3.6 voice-sample exception: samples auto-convert WAV→sample.mp3 (owner ruling) |
| 1.1.0   | 2026-06-11 | WAV-first synthesis (audit Slice 7): ordinary chapter synthesis never emits `finalizing` and never converts to MP3; `make_mp3` inert for ordinary synthesis (§3.6). Queue row authority lives in live-events.md §"Queue row authority". |
| 1.0.2   | 2026-06-10 | B18: startup recovery wired — interrupted tasks are recovered and resumed instead of silently cancelled |
| 1.0.1   | 2026-06-10 | B20: requeue now uses standard terminal-reset path; G4 resolved |
| 1.0     | 2026-06-10 | Initial spec, documenting v2.0 implemented behavior |

---

## Purpose

Documents the exact behavior of the two job-tracking stores, the Job dataclass
and its status contract, terminal-reset semantics, reconciliation on restart,
scheduler policy, resource gates, ETA field ownership, and broadcast-flag
routing.  This spec is the binding reference; code that disagrees with it is a
bug in one or the other.

Broadcast/WebSocket topic details are cross-referenced to
`design-docs/specs/live-events.md` rather than duplicated here.

---

## 1. Two Tracking Stores

### 1.1 `state.json` — in-memory job store (authoritative for live status)

`app/db/state_jobs.py` maintains a JSON file (`state.json`) backed by an
in-memory dict protected by `_STATE_LOCK` (a `threading.RLock`).  Writes use
`_atomic_write_text` (unique temp file, fsync, rename).  A job update that
changes only progress fields is held in memory and written on a 0.5 s debounce
or with the next other write; readers always see it at once.  `update_job`
measures a finishing job's audio before taking the lock; the queue sync,
broadcasts and listeners run inside it, in commit order.

**Lock order:** `_STATE_LOCK` is always taken before the database lock
`_db_lock`, never the other way round. Settings, job and engine lookups take the
state lock, so code reads them before taking the database lock. Re-entry is
allowed. `app/db/lock_order.py` checks every state lock acquisition: it raises
`LockOrderError` under tests and logs one warning per call site in production.

- **Authoritative for:** current job status, progress, ETA fields, active segment
  tracking, and all fields the WebSocket live-event stream reads.
- **Not authoritative for:** historical queue records, chapter audio-file paths,
  or render-performance samples — those live in SQLite.
- Terminal jobs are kept up to 50 entries (sorted by `finished_at` /
  `created_at`); older entries are pruned automatically after each terminal
  transition (`prune_completed_jobs`).

### 1.2 SQLite `processing_queue` — durable queue history (authoritative for records)

`app/db/queue.py` owns the `processing_queue` table.  Every job appears here
via `upsert_queue_row` at submission time.  `update_queue_item` is called by
`update_job` whenever `status` or `started_at` changes, keeping SQLite in sync.

- **Authoritative for:** audit trail, chapter audio-file path, audio-length-seconds,
  render-performance samples (via JOIN in `get_queue`), and the source for restart
  reconciliation.
- **Not authoritative for:** live progress, ETA, active-segment fields — those are
  state.json only.
- **Where a cancel stopped:** a `cancelled` row that is the newest row of its
  chapter carries `cancelled_segments_done` / `cancelled_segments_total`, counted
  from the chapter's segment rows (`audio_status = 'done'`; scoped to the job's
  `segment_ids` when present), never from files on disk. Older rows and chapters
  without segment rows carry neither field. A row whose `force_rerender` is set
  (a rebuild re-renders every line) counts only lines with `audio_generated_at`
  at or after its `started_at`, so lines still done from the earlier render are
  not counted as reached. The flag is a column on the row (migration version 4),
  so this holds however old the row is.

**Synchronization rule:** `update_job` calls `update_queue_item` automatically
whenever `status` or `started_at` appears in `changed_fields`.  Callers must
not call `update_queue_item` directly for status changes that go through
`update_job`.

---

## 2. Job Fields

All fields live on `app.db.models.Job` (a `@dataclass`).

| Field | Type | Description |
|---|---|---|
| `id` | `str` | Stable identifier (`job-<uuid4>`) |
| `engine` | `str` | Engine ID (e.g. `"xtts"`, `"mixed"`) |
| `status` | `Status` | See §3 |
| `kind` | `JobKind \| None` | See §4 |
| `created_at` | `float` | Unix epoch, set at construction |
| `started_at` | `float \| None` | Set when status transitions to `running` |
| `updated_at` | `float \| None` | Set to `created_at` if None on `put_job`; auto-updated on every `update_job` write |
| `finished_at` | `float \| None` | Set when terminal status reached |
| `project_id` | `str \| None` | Owning project |
| `chapter_id` | `str \| None` | Owning chapter (if chapter-scoped) |
| `chapter_file` | `str \| None` | Legacy field; path context |
| `progress` | `float` | 0.0–1.0; always rounded to 2 decimal places |
| `eta_seconds` | `int \| None` | Estimated remaining seconds; see §7 |
| `eta_basis` | `str \| None` | How ETA was derived; see §7 |
| `estimated_end_at` | `float \| None` | `updated_at + eta_seconds`; see §7 |
| `eta_confidence` | `str \| None` | Optional confidence label |
| `eta_updated_at` | `float \| None` | Timestamp of last ETA update |
| `error` | `str \| None` | Error message on failure |
| `reason_code` | `str \| None` | Machine-readable reason tag on the current transition |
| `log` | `str` | Accumulated log text (not broadcast to listeners) |
| `warning_count` | `int` | Accumulated warning count |
| `output_wav` | `str \| None` | Output WAV filename |
| `output_mp3` | `str \| None` | Output MP3 filename |
| `safe_mode` | `bool` | Default True |
| `make_mp3` | `bool` | Default False |
| `bypass_pause` | `bool` | Skip pause gate |
| `force_rerender` | `bool` | Default False. When True, engine handlers bypass per-group WAV reuse and re-synthesize every render group regardless of `audio_status` (§3.7). Set by the rebuild action; threaded through `SynthesisTask` and survives recovery. |
| `speaker_profile` | `str \| None` | |
| `is_bake` | `bool` | True for bake-type jobs |
| `has_segment_support` | `bool` | Engine supports segment-level progress |
| `segment_ids` | `list[str] \| None` | For segment-scoped jobs |
| `active_segment_id` | `str \| None` | Currently rendering segment |
| `active_segment_progress` | `float` | 0.0–1.0; forced to 0.0 when `active_segment_id` is None |
| `active_segment_eta_seconds` | `int \| None` | Segment-level ETA |
| `active_segment_eta_basis` | `str \| None` | |
| `active_segment_updated_at` | `float \| None` | Cleared when `active_segment_id` goes None |
| `active_render_batch_id` | `str \| None` | Current render batch |
| `active_render_batch_progress` | `float \| None` | Forced to None when `active_render_batch_id` is None |
| `render_group_count` | `int` | Total render groups |
| `completed_render_groups` | `int` | |
| `active_render_group_index` | `int` | |
| `total_render_weight` | `int` | |
| `completed_render_weight` | `int` | |
| `active_render_group_weight` | `int` | |
| `grouped_progress` | `float` | |
| `synthesis_duration_seconds` | `float \| None` | Synthesis-only render time; excludes model load windows |
| `classification_override` | `str \| None` | Forces `classification` property result |
| `engine_activity_started_at` | `float \| None` | |
| `first_start_segment_at` | `float \| None` | |
| `chapter_render_completed_at` | `float \| None` | |
| `sum_segment_render_seconds` | `float` | |
| `model_load_seconds` | `float \| None` | |
| `inter_group_overhead_seconds` | `float \| None` | |
| `chapter_post_start_window` | `float \| None` | |
| `chapter_wall_duration` | `float \| None` | |
| `custom_title` | `str \| None` | UI display name |
| `author_meta` | `str \| None` | |
| `narrator_meta` | `str \| None` | |
| `chapter_list` | `list[dict] \| None` | |
| `cover_path` | `str \| None` | |

---

## 3. Status Set and Legal Transitions

### 3.1 Defined statuses

```
Status = Literal["queued", "waiting_for_resources", "preparing", "running", "finalizing", "done", "failed", "cancelled"]
```

Priority ordering enforced by `update_job`:

| Status | Priority value |
|---|---|
| `queued` | 1 |
| `waiting_for_resources` | 1 |
| `preparing` | 2 |
| `running` | 3 |
| `finalizing` | 4 |
| `done` | 5 |
| `failed` | 5 |
| `cancelled` | 5 |

### 3.2 `finalizing` is an alias for `running`

Both `put_job` and `update_job` silently remap `status="finalizing"` to
`status="running"` before writing.  `finalizing` never appears in `state.json`.
(Source: `put_job` and `update_job` in `app/db/state_jobs.py`.)

### 3.3 Normal forward path

```
queued → preparing → running → done
                  └──────────→ failed
                  └──────────→ cancelled
```

`waiting_for_resources` is a real `Status`, not a label. A task submitted while
the orchestrator is paused is published `queued`, then `waiting_for_resources`
(§7.1), and moves on to `preparing` once admitted. It shares `queued`'s priority,
so both moves apply. It is not a terminal-reset status: a cancelled job that
receives a late `waiting_for_resources` publish stays cancelled. The orchestrator
also uses the transient labels `cancelling` and `completed` in `_publish()`
calls. `_publish` maps `completed` to `done`; `cancelling` reaches `update_job`
(forced by `cancel()`) and the progress service maps it to `cancelled` for the
queue frame (G3).

### 3.4 Transition enforcement

**Code-guarded (always enforced):**
- Status regression (new priority < current priority) is silently dropped
  unless `force_broadcast=True` or the transition is an explicit terminal reset.
- Terminal state guard: updates to a job in `done`/`failed`/`cancelled` are
  silently dropped unless the new status is `queued` or `preparing`, or
  `force_broadcast=True` with no status or a terminal one. A forced update
  never moves a terminal job to any status other than a terminal one or a
  `queued`/`preparing` reset.

**Conventional only (no code guard):**
- The orchestrator's documented flow (`queued → preparing → running → done`)
  is enforced only by the orchestrator; nothing prevents a caller from jumping
  directly from `queued` to `done` via `update_job`.

### 3.4a Terminal ownership (cancel vs completion)

For a task that reached the orchestrator's `_active` registry, the terminal event is published by exactly one of `cancel()` or
`submit()`'s tail: whichever removes the task from `_active` while holding `_registry_lock`. Only `submit()` (at its tail) and
`cancel()` remove from `_active` (it is written in exactly three places, all in `orchestrator.py`: the add in `submit()`, and the
two removals); a future remover MUST own the terminal publish too.

Other terminal writers exist and are outside this rule: the reuse branch (publishes `completed`), startup recovery (publishes
`failed`), the recovered-chapter stitch (`done`, from inside `run()`), and the route fallbacks in `chapters.py` / `queue.py`
that write `cancelled` when `cancel()` returns False.

- If `cancel()` removed it, `submit()` publishes no new terminal event when the task finishes (no peaks/timing sidecars). A task `cancel()` took ends with its row `cancelled` even if a later in-dispatch re-entry frame (`preparing`) reactivated it: the non-owner tail re-asserts `cancelled`, published through `ProgressService` (`cancelled_ok`), when the row still exists and is not `cancelled`, and the tail never creates a row (a row an in-dispatch frame recreated after a delete ends `cancelled`).
- If `submit()` removed it and the result is `completed`, it publishes `completed`; `cancelled` publishes `cancelled`
  (reason `cancelled_ok`); any other status publishes `failed`. A `cancelled` result is never mapped to `failed`.
- The retry loop checks that the task is still in `_active` before every attempt, the first included; a cancel during the retry wait stops it.
- Cancel racing completion: the first terminal status wins (#336). A cancel that lands before the job reaches a terminal reads
  `cancelled`, even though a stitched WAV may already be on disk (the user asked to stop). Once the stitch step's `update_job(done)`
  or the chapter task's `completed` has been published, the job is `done` and the later `cancelling`/`cancelled` frames are dropped
  (or settle a still-active row on `done`, below); before #336 a forced `cancelled` overwrote that `done`.
- The first terminal status of a job is final (#336). `ProgressService` keeps one bounded per-job latch, fed by `publish()` and the
  websocket path: after `done`/`failed`/`cancelled` (`completed` counts as `done`) it drops any different terminal, any
  `cancelling`, and every running/progress frame for that job id. A repeat of the same terminal is allowed (for example the
  active-segments clear in `ChapterSynthesisTask.run()`'s `finally`), as is a re-entry `queued`/`preparing`, which lifts the latch.
  `_publish` consults it before the service and the job row, so a refused frame writes nothing. When a `cancelling`/`cancelled`/`failed`
  arrives for a job that already reached a different terminal while its row still shows it active (a cancel landing after
  `ChapterSynthesisTask` published `completed`, before the orchestrator's own `done`), the row settles on the first terminal.
- Admission: a job row that existed after the `queued` publish and is gone while the task waits for admission was deleted by the user;
  the task is not dispatched. A row that was never seen stays fail-open. Clearing the queue (`DELETE /processing_queue` deletes
  `queued`/`waiting_for_resources` rows without calling `cancel()`) therefore also stops tasks still waiting for admission.
  This relies on user delete, clear-queue and the startup sweep (which runs before recovery) being the only paths that remove a
  non-terminal job row; a future pruning path that drops a live job's row would silently stop that job from being dispatched.
  "Deleted before admission" means after `submit()` began: a delete in the instant before the background `submit()` starts is
  recreated by the `queued` publish. Resubmitting the same `task_id` while an earlier `submit()` for it is still alive is unsupported
  (production ids are unique).
- `Job.kind` says what a job does and `Job.engine` names the engine (#337, `app/db/job_kind.py`). A task with no pre-created job
  (gateway) gets a stub row with `engine` from the payload `engine_id` (the task type only when the payload names none) and
  `kind` from its task type; its first `queue.items` frame carries both. The History "API" filter keys on `kind: "api_synthesis"`.
  The frontend reads `kind`, never `engine`, for what a job does (labels, History chips, segment scoping, the assembly title and
  card, the building-voice marker, Queue Remaining); a job without `kind` is treated as a plain render. Queue Remaining matches a live
  job to its chapter by `chapter_file`, else by `chapter_id`; a job with neither covers no chapter (#626).

### 3.5 Terminal reset (rerun)

When a job in `done`/`failed`/`cancelled` is updated with
`status="queued"` or `status="preparing"`, a **terminal reset** is triggered.
The following fields are cleared (set to None) unconditionally before the
caller-supplied value is applied:

```
finished_at, started_at, eta_seconds, eta_basis, estimated_end_at,
active_segment_id, active_segment_progress, active_render_batch_id,
active_render_batch_progress, active_segment_eta_seconds,
active_segment_eta_basis, active_segment_updated_at, reason_code, error
```

**Caller-value precedence (B5 fix):** if the caller passes a non-None value
for any cleared field in the same `update_job` call, that value is applied
after the clear.  Example: passing `started_at=<timestamp>` alongside
`status="queued"` stores the caller's `started_at`, not None.

On terminal reset, two broadcasts fire outside the lock:
- `broadcast_chapter_updated(reason="JOB_RESET_TO_ACTIVE")` (if `chapter_id` present)
- `broadcast_queue_update(reason="JOB_RESET_TO_ACTIVE")`

These also fire from `put_job` when `put_job` detects a terminal → active
status change.

The `reason_code` in the broadcast dict is set to `"JOB_RESET_TO_ACTIVE"`.

A terminal reset (or any `queued`/`preparing` re-entry) also unlatches the
per-job terminal latch in `ProgressService`, restoring normal frame flow.
`delete_jobs` does NOT clear it (#336): the latch outlives the row so a late
publish cannot recreate a deleted job. `clear_all_jobs` (full state reset)
clears every entry. See live-events.md §"Terminal ordering guarantee".

### 3.6 WAV-first synthesis (binding — audit Slice 7)

Ordinary chapter synthesis is **WAV-first**: engine handlers (XTTS, Voxtral)
complete with `status="done"` and `output_wav` only. They MUST NOT emit a
`finalizing` phase and MUST NOT convert to MP3 inside the synthesis lifecycle.
MP3 production is an explicit export/assembly action (`ExportTask`, assembly
pipeline) or an explicit format request on the external TTS gateway
(`/api/v1/tts`). The `Job.make_mp3` / task `make_mp3` fields remain in the
contract for those explicit paths but are **inert for ordinary synthesis**;
queue-row display filenames for chapter renders always use the `.wav` name.

**Voice-sample exception (owner ruling 2026-06-11):** voice sample/preview jobs
also synthesize WAV-first, but the result is then automatically converted to
`sample.mp3` and the WAV is deleted (`finalize_sample_artifact`,
`app/engines/audio_ops.py`); on conversion failure the WAV is kept and served
as fallback. This matches `design-docs/specs/voice-bundles.md` (previews are MP3).
Chapter renders are never auto-converted — assembly converts WAV → AAC.

---

### 3.7 Rebuild vs Queue: chapter audio reuse (binding)

Two distinct entry points act on a chapter's render audio, with **opposite**
reuse semantics. Conflating them loses already-rendered audio, so the
distinction is binding.

**Queue (additive — the default).** `POST /processing_queue` with
`force_rerender=False` (`app/api/routers/generation.py`). This is the normal
"render the missing parts" path: it deletes **nothing**. Engine handlers reuse
every render group whose segment WAV already exists and is marked `done`, and
synthesize only the missing/stale groups, then concatenate existing + new
segment WAVs into the chapter output. The reuse decision is per-group, made
against validated artifact metadata plus per-segment DB state — never raw
file existence alone — on **all four render paths**: xtts bake, voxtral
bake, and mixed via the shared `StudioPluginContext.group_needs_render`
(`studio_plugin_sdk/context.py`, PL-2, replacing three near-identical
`_group_needs_render` locals), and xtts standard's `_group_is_done`
(`standard_handler.py`) via the same context's `.is_valid_segment_artifact`
method (1.11.2 — closes the residual drift recorded in 1.11.1, where this
path still checked bare `chunk_path.exists()`).

Queueing a chapter that already has finished audio keeps that audio on disk
while the new render runs. The old chapter-level outputs are removed only when
the whole chapter task completes and its new output is validated (a non-empty
file written during that dispatch); a failed or cancelled render leaves them.

**Rebuild (destructive).** One request: `POST /processing_queue` with
`force_rerender=True`. The route runs every voice and engine check first, and
that the chapter belongs to the project. A request these checks refuse (400 or
404) leaves all audio and line states in place. After the reset, only a chapter
deleted mid-request (404), a bake queued in between (`already_queued`, rarely a
400) or an unexpected error (400) can still stop it. Once
the checks pass, it calls the reset route's own function (`api_reset_chapter_audio_route`, also served as
`POST /chapters/{id}/reset`): it cancels the chapter's active jobs, deletes all
of the chapter's segment WAVs (`reset_chapter_audio` →
`cleanup_chapter_audio_files`, `app/db/chapters.py`), resets every segment
`audio_status` to
`unprocessed`. `force_rerender=True` then makes the handlers re-synthesize
every group unconditionally (it short-circuits `_group_is_done` /
`ctx.group_needs_render(..., force_rerender=True)` to "render"), so nothing is
reused even if a stray WAV survived.

`POST /processing_queue` requests run one at a time, so two overlapping rebuilds
leave one queue row. The bake endpoint does not take that lock.

The flag guards reuse in **all three render paths** — xtts standard
(`tts_engines/tts_xtts/plugin/studio/standard_handler.py`), xtts bake
(`tts_engines/tts_xtts/plugin/studio/bake.py`), and voxtral bake
(in the engine's own `senigami/studio-tts-voxtral` repo) — so rebuild behaves identically
regardless of engine. See invariant I18.

**After a restart (#591).** A recovered whole-chapter fan-out
(`_reconstruct_chapter_task_from_context`) reads `force_rerender` from its queue
row. When set, a line it already rendered (every segment `done` with
`audio_generated_at` at or after the row's `started_at`) is kept, and every
other line renders again even if its audio is valid. Without the flag only
lines whose audio fails validation render.

The rebuilt task finds the voice for unassigned lines through the same chain as
a live render (`default_voice_profile`: chapter, book, global). A one-off voice
picked at queue time is not on the queue row, so it is not recovered. A
whole-chapter row (no `segment_ids`) takes its engine through
`chapter_queue_engine`, so a row queued under an engine without
`segment_orchestration` recovers line by line.

**Resync (#424).** Committing an edited chapter text is neither of the two
above. It saves, then queues with `force_rerender=False`. The sync gave every
unchanged line its row and audio back and every edited or new line a fresh
unrendered row, so only those groups fail the reuse gate and render; the rest
are stitched in from their existing validated audio. `force_rerender=True`
applies to a bake as well as a standard render.

---

### 3.8 Per-group render phase vs. durable job status (INV-1)

The durable `Job.status` lifecycle (`queued → preparing → running → done /
failed / cancelled`) is **monotonic and regression-guarded** in `state_jobs.py`.
`apply_status_regression_guard` (in `app/db/state_job_guards.py`) enforces this:
once a job reaches `"running"`, any attempt to write `status="preparing"` or
`status="queued"` is silently dropped unless it is an explicit terminal reset
(new status `queued`/`preparing` entering from a terminal state) or
`force_broadcast=True`. See §3.4 (Transition enforcement).

**Per-group preparing phase is a UI/progress concept, not a status transition.**
Within a running job, an individual render group may be in a **preparing phase**
— loading its engine's model before synthesis can begin (the model-load window
documented in `live-events.md` §"Model-load preparing window"). This per-group
state is communicated exclusively through:

- The live frame `reason_code` field (`"SEGMENT_PENDING"` on the `[START_SEGMENT]`
  announce — ETA-neutral; `"LOADING_MODEL"` when a real model-load window is
  actually detected for the active group) on `segments.progress` /
  `chapters.progress` frames.
- `indeterminate: true` on the `LOADING_MODEL` frame (not the `SEGMENT_PENDING`
  announce), signalling the UI to display a spinner rather than a paced bar. The
  announce frame stays ETA-neutral so warm renders don't flash; see
  `live-events.md` §"Model-load preparing window".

These fields are per-frame properties on the WebSocket event stream. They do NOT
correspond to a write of `status="preparing"` to `state.json`. The durable job
status MUST remain `"running"` throughout the model-load window.

**INV-1 (binding):** A job whose durable `status` has reached `"running"` MUST
NOT have its durable status regressed to `"preparing"` by any code path — including
the model-load preparing window, a `SEGMENT_PENDING` broadcast, or any per-group
phase signal. The orchestrator MUST enforce this by not calling `update_job` with
`status="preparing"` on a job that is already `"running"`.

**Initial cold-load is not a regression.** Before the very first segment of the
first render group, the job legitimately passes through `status="preparing"` (the
forward path: `queued → preparing → running`). This is the normal TTS server
warm-up path, not a regression. INV-1 prohibits only the backward transition after
`running` has been reached.

**Cross-reference:** `live-events.md` §"Model-load preparing window" documents the
exact frame shape (`indeterminate`, null ETA clears, force-emit) that carries the
per-group preparing phase to the frontend without touching the durable status.

### 3.9 Client retention: `preparingWithEta` (`QueueItem.tsx`) — W-MIX-LA load-aware ETA

The global queue row (`frontend/src/components/queue/QueueItem.tsx`) normally
retains its "active" display params (started time, ETA, ETA basis) only while
`displayStatus` is `running`/`finalizing`, or during the brief
done-transition/visually-pending windows. A plain `preparing` row has none of
these — there is nothing to count down.

**The `pre_load_eta` frame (`live-events.md` 1.8.0) breaks that assumption:** a
cold-engine dispatch can emit a `preparing`-status frame carrying a real positive
`eta_seconds` before any segment has started. Without a retention rule, the row's
existing param-suppression logic would discard that ETA on every re-render (since
`preparing` isn't in the retained-status list), and the queue row would flash
"Preparing…" with no countdown even though the backend already knows how long the
load will take.

`preparingWithEta` is a derived boolean: `displayStatus === 'preparing' && (rawEtaSeconds ?? 0) > 0`.
When true, it is OR'd into `shouldRetainActiveParams` alongside the
running/finalizing check, so the row retains `started`/`etaSeconds`/
`etaBasis` exactly as it would for an active render. This is presentation-only —
it does not touch `displayStatus`, does not imply the durable job status is
anything other than `preparing`/`running` per §3.8, and does not fabricate a
value: if `rawEtaSeconds` is absent or non-positive (no load history for the
engine), `preparingWithEta` is `false` and the row falls back to the plain
"Preparing…" label with no number (no-fabrication principle,
`progress-presentation.md`).

**Cross-reference:** `progress-presentation.md` §2.6 / I10 (amended 1.8.0) documents
the backend-side rule that a positive `eta_seconds` on a `preparing` frame MUST be
displayed, not suppressed; this section documents the specific client mechanism
(`QueueItem.tsx`) that satisfies that rule for the global queue row.

### 3.10 Per-segment dispatch isolation (W-PAR 003) + parent/child emission model

**Dispatch shape.** `app/orchestration/scheduler/orchestrator_helpers.py`
exposes two methods:

- `_dispatch(self, *, task, context) -> TaskResult` — a thin fan-out driver.
  At today's fan-out (N=1: one dispatch unit per chapter task) it calls
  `_dispatch_segment` exactly once and returns its `TaskResult`. Byte-identical
  to the pre-003 single-`_dispatch` path (INV-1: same event sequence, same
  durable status transitions, same timing fields).
- `_dispatch_segment(self, *, task, context) -> SegmentResult` — owns a fully
  isolated per-call scope for the timing/marker/model-load state that was
  previously shared `_dispatch` closure state: `timing`, `segment_starts`,
  `segment_announced`, `segment_load_observed`, `marker_state`,
  `pending_engine_activity`, `load_state` (W-MIX-LA proactive/reactive load
  blocks), and the active-segment cells. Isolation is by **Python closure
  scope**, not by keying a shared dict on `segment_id` — two concurrent
  `_dispatch_segment` calls (once a multi-child fan-out is wired into the live
  path) cannot observe or corrupt each other's state (INV-6). Returns a
  `SegmentResult` dataclass carrying `task_result` plus the isolated
  `timing`/`marker_state`/`segment_load_observed`/`segment_starts`/
  `segment_announced` dicts, so a parent aggregator (task 005/enable-gate) can
  combine multiple children's results into chapter-level stats without
  reaching into shared mutable state.

**Parent/child model — LIVE (W-PAR 008, the enable-gate).**
`app/orchestration/tasks/segment_synthesis.py` defines `ChapterSynthesisTask`
(the durable parent — the sole DB/UI/recovery-visible unit, INV-4) and
`SegmentSynthesisTask` (an ephemeral child, never persisted). As of 008,
`app/api/routers/generation.py`'s chapter-render submission
(`_build_chapter_synthesis_task`) constructs a `ChapterSynthesisTask` instead
for every chapter, for both the normal chapter-render and bake queue
endpoints. Both take the job's engine from `chapter_queue_engine`: a chapter
with mixed voices, or whose engine does not declare `segment_orchestration`,
is queued as `mixed`, so each line reaches its own engine with its own voice
and recovery rebuilds the same fan-out from the queue row. Bake also queues as
`mixed` when the engine does not declare `bake_rendering`. `ChapterSynthesisTask.is_chapter_fanout = True` is
checked by `orchestrator_helpers._dispatch`: a chapter fan-out coordinator
renders nothing itself, so `_dispatch` calls `task.run()` directly and
bypasses `_dispatch_segment` for the PARENT (avoids an idle log_listener
registration and a spurious "Loading voice model…" frame). Each
`SegmentSynthesisTask` child renders via
`make_dispatch_segment_bridge_call(orchestrator)`: it builds a synthetic
single-group task + `TaskContext` and calls `orchestrator._dispatch_segment`
once, reusing ALL of 003's per-segment timing/marker/load isolation. Routing
inside that call: a group whose OWN resolved engine is `"mixed"` calls
`render_one_group` (extracted from `tts_engines/tts_mixed/handler.py`'s
`handle_mixed_job` — the per-group render body ONLY: markers, the engine
call, INV-3 artifact validation, `[SEGMENT_SAVED]`, per-group segment DB
writes; explicitly NO chapter-terminal job-status write, NO stitch, NO
chapter-wide DB rebuild, so it is safe to call once per concurrent child);
any other engine (e.g. `xtts`) routes through the existing bridge-dispatch
branch (`orchestrator.voice_bridge.synthesize`) — enforced by
`_SyntheticSegmentTask.skip_registry_dispatch = True`, which makes
`_dispatch_segment`'s step-1 legacy per-engine registry lookup a no-op for
these children (escaped defect, fixed 2026-07-05 — see the 1.11.3 changelog
row below). A bridge-routed child sends its group's own voice profile as
`voice_profile_id` and that profile's synthesis settings (`voice_asset_id`,
`model`, `speed`, whatever the engine's manifest declares), read the same way
the mixed handler reads them for a single-segment generate (1.33.0, #561).
`handle_mixed_job` itself is
UNCHANGED for any other caller (its sequential loop now calls
`render_one_group` internally, same behavior). The stitch barrier
(`ChapterSynthesisTask._stitch_fn`, `run()`) fires exactly once after ALL
children join, with paths in manuscript (`segment_order`) order — including
paths for any already-valid groups a recovery `needs_render_fn`/
`resolve_existing_output_fn` pair excluded from the fan-out (a K-of-N
recovery bug fixed in the same change: a skipped group's existing output
previously never reached the stitch collection at all).

At `max_concurrent_workers=1` (the default — a manifest must explicitly raise
`behavior.max_concurrent_workers` above 1 to enable visible parallelism; the
parent's own pool bound is derived from the SAME manifest cap so it is never
a second, lower ceiling) this remains byte-identical to the pre-008 sequential
path — pinned by a dedicated regression test comparing the old
(`SynthesisTask`/`handle_mixed_job`) and new (`ChapterSynthesisTask`,
cap=1) per-segment event sequences for an identical single-group chapter.

**Recovery.** `TaskOrchestrator._reconstruct_chapter_task_from_context`
(orchestrator.py) reconstructs a `ChapterSynthesisTask` from a bare recovered
`TaskContext` for `task_type == "synthesis"` when the recovered job's engine
uses segment orchestration — `needs_render_fn`/`resolve_existing_output_fn`
wire `group_needs_render`/`group_ready_audio_path` from
`app/domain/chapters/render_output.py` (INV-8) so only the N-K unfinished segments are
resubmitted, and the K already-valid segments' known-good paths still reach
the stitch barrier.

**`active_segments_map` emission (C2 contract) — event-driven, LIVE at any
cap including cap=1 (fixed 2026-07-05; see 1.11.4 changelog for the
escaped-defect writeup).** `ChapterSynthesisTask._current_active_segments_map`
now returns a snapshot of `self._live_segments_map`, an in-memory dict
maintained INCREMENTALLY by `_on_child_segment_tick` — called from each
child's OWN dispatch thread at the exact point it already publishes its
per-tick progress (`_dispatch_segment` → `orchestrator_publish._publish`,
already ≥1%-gated by `ProgressService`; `_SyntheticSegmentTask.describe()`
threads an `on_segment_tick` callback into its payload for `_publish` to
invoke, duck-typed exactly like `skip_registry_dispatch`/`is_chapter_fanout`
elsewhere — no new import/coupling). This replaced the prior
completion-boundary-only sampling (`_publish_progress`, called solely inside
the `as_completed` loop), which was structurally always empty regardless of
concurrency level — the just-finished child was already excluded and the
next hadn't started at that exact call site. Keyed by `segment_id` (the REAL
segment/leader id, never the synthetic per-child task_id), each entry
`{phase, progress, eta_seconds}`. Written via a diff-gated (0.01-quantized)
`update_job(self.task_id, active_segments_map=snapshot, skip_job_updated=True)`
call — `skip_job_updated=True` emits the chapters.progress frame (carrying
the map) but skips the queue.items frame AND the §4A ETA-velocity sample, so
a map-only tick never corrupts confidence tracking between real group
completions. At cap=1 the map generally carries at most one entry; a
transient two-entry N/N+1 handoff is possible for a few microseconds when
the ThreadPoolExecutor's single worker thread picks up the next child before
the main thread's `as_completed` loop pops the just-finished one — benign
and self-correcting, invisible against real multi-second segment render
times (see `tests/orchestration/test_correctness_invariants.py`'s
`TestActiveSegmentsMapStartedGating`).

**Delivery leg (fixed 2026-07-05).** `build_chapter_progress_event`
(`app/api/contracts/events.py`) previously had NO `active_segments_map`
parameter at all — the field could never reach a `chapters.progress` frame no
matter how often the backend wrote it to job state, since a map-only update
(no status change) never triggers the `queue.items` frame either (gated on
`status_changed or terminal_reset`). `app/api/ws.py`'s
`broadcast_job_updated` now threads `merged.get("active_segments_map")`
through on every chapter-classified event, matching
`build_queue_item_status_event`'s existing support for the same field.

**`segments.progress` per-segment completion — unchanged in this version.**
`app/api/ws.py`'s `broadcast_job_updated` infers a segment's completion from
the **transition** of `active_segment_id` (previous → new) — unchanged by
008. Each concurrent child's own `_dispatch_segment` call independently emits
its own `SEGMENT_SAVED`/completion frame (scoped to that child's own
synthetic `TaskContext`), so this per-call transition inference remains
correct per-child even though multiple children now run concurrently; a
chapter-level aggregation of these into one combined transition stream (if
ever needed) remains a candidate fast-follow, not required by this version.

---

## 4. JobKind Values

```
JobKind = Literal["synthesis", "mixed", "assembly", "voice_build", "voice_test", "voice_ab_test", "api_synthesis"]
```

`app/db/job_kind.py` holds the runtime copy. `Job.kind` is optional on the dataclass, but every job, queue row, jobs snapshot and
`queue.items` status frame the backend sends carries one; the `queue_item_invalidated` and `queue_paused` frames carry no job (queue rows store it in their own column; `resolve_job_kind` reads a legacy kind value out of `engine`
for a job or row stored without it). The frontend switches on `kind` only (#337).

---

## 5. SQLite Queue Statuses and Reconciliation

### 5.1 Queue status sets

```python
ACTIVE_QUEUE_STATUSES   = ("queued", "waiting_for_resources", "preparing", "running", "finalizing")
TERMINAL_QUEUE_STATUSES = ("done", "failed", "cancelled")
```

### 5.2 `update_queue_item` chapter-sync rules

| Job status | `started_at` column | `completed_at` | `chapters.audio_status` |
|---|---|---|---|
| `queued` | NULL | NULL | (no change) |
| `preparing` | NULL | NULL | (no change) |
| `running` | COALESCE(existing, now) | NULL | `processing` |
| `done` | (unchanged) | now | `done` + file/length written |
| `failed` | (unchanged) | now | `unprocessed` |
| `cancelled` | (unchanged) | now | `unprocessed` only if it was `processing` |

Chapter sync only fires when `chapter_scoped=True` (the default; set False for
segment-only jobs). When the row is already gone (cancel all, clear queue), a
`failed` or `cancelled` update uses `force_chapter_id` so the chapter still
leaves `processing`; the chapter list's reconcile later restores `done` from
kept chapter audio that is not stale.

### 5.3 Startup order: snapshot → clear → reconcile → recover

The web-server startup sequence executes these steps in order to preserve
interrupted task state while cleaning up stale in-memory records:

1. **Snapshot** — `load_recoverable_task_contexts()` is called first, capturing
   DB rows in `running`/`queued`/`waiting_for_resources`/`waiting` into a `recovery_contexts` list.
   Wrapped in `try/except`; startup never crashes on snapshot failure (returns
   empty list + warning log).

2. **Clear** — Stuck in-memory jobs (`state.json` entries in
   `queued`/`running`/`preparing`/`finalizing`) are deleted from `state.json`.

3. **Reconcile** — `reconcile_queue_status()` cancels any `processing_queue`
   rows that are no longer live in `state.json` (see §5.4 below).  The
   snapshotted contexts' rows are cancelled here — this is expected and
   intentional.

4. **Register listeners** — Job listeners and the progress broadcaster are wired
   so that subsequent recovery events reach the UI.

5. **Recover** — `run_startup_recovery(recovery_contexts)` is called with the
   pre-snapshotted contexts.  It delegates to `TaskOrchestrator.recover(contexts=…)`,
   which reconciles each task's artifact state and re-submits work that still
   needs synthesis.  A synthesis row that falls back to a plain `SynthesisTask`
   (segment-scoped, Voxtral) gets its output path derived from the chapter and
   project, because the queue row stores none (1.21.0).  Re-submission calls `submit()`, which publishes
   `status="queued"` — this reactivates the DB row (via `update_queue_item`)
   from `cancelled` back to `queued`/`preparing`.  Every recovery terminal
   (reused, submission failed, could not reconstruct, interrupted assembly)
   goes through `_settle_recovered_terminal`: it writes the queue row, then
   publishes through `_publish`, which writes the job row, so the latched
   terminal frame never disagrees with the rows (1.34.0).

**Escape hatch:** set `STUDIO_RECOVER_ON_STARTUP=0` to skip step 5 entirely.
The default is `"1"` (enabled).  Log line on success:
`"Startup: recovered N interrupted task(s)."`.

### 5.3a Asking before resuming (optional)

The setting `ask_before_resuming_jobs` (`state.json` settings, boolean, default `false`) changes only the
last step of §5.3. Off, `run_startup_recovery` calls `recover()` as above. On, it calls
`TaskOrchestrator.hold_recovery(contexts)`:

- An interrupted assembly is never held. It goes through `recover()` at once and ends `failed`, as in §5.3.
- Every other context is kept in the orchestrator and in the held-jobs record. Nothing is published and nothing is
  submitted; the queue rows stay `cancelled`, as startup reconciliation left them, so the queue and the
  progress bars show no active work.
- `GET /api/processing_queue/interrupted` returns `{jobs: [{id, kind, title, project_id, chapter_id,
  interrupted_status, percent_complete}], ready}`. `ready` is false until startup recovery has held,
  resumed or given up on the jobs; it is also true after a start with nothing to recover, with recovery
  off, or where recovery raised. `percent_complete` is `get_chapter_summary`'s figure for the
  chapter (finished characters from the line records), or `null` for a job with no chapter. It never
  comes from a file on disk.
- `POST /api/processing_queue/interrupted/resume` passes the held contexts to `recover()` one at a time, so reuse is
  decided by the same validated-artifact reconcile as an automatic recovery. A held job whose chapter
  has an unfinished job by then is dropped; the newer job covers it. When resuming fails part way, the jobs
  not yet submitted stay held and stored; the submitted ones are removed from both.
- `POST /api/processing_queue/interrupted/discard` writes each row `cancelled` and drops the contexts.
  No task is built, no audio or line record is touched.
- Both answers empty the held list, so a second answer does nothing. Any other action is a 404.
- The held list survives a restart. The record is the top-level `state.json` key `held_recovery`,
  `{version: 1, jobs: [{task_id, task_type, project_id, chapter_id, payload}]}`. With the setting on, boot
  writes it before stuck jobs are deleted or rows reconciled, merging the earlier held jobs with the newly
  interrupted ones: one per chapter, the newest wins. Resume and discard remove what they handled. With the
  setting turned off in between, the held jobs are recovered with the rest and the record is cleared.
  `STUDIO_RECOVER_ON_STARTUP=0` neither reads nor writes it. A record that cannot be read is logged and
  ignored; it never stops startup.
- A failed write of the record never shortens it: the merged list is still held, and `hold_recovery` merges the
  stored jobs back in before it writes. A held job whose chapter no longer exists is logged, dropped and
  removed from the record; it is never offered.

The frontend asks on load and on reconnect, and every 2 seconds while `ready` is false. A request that fails
is retried after 2 seconds, doubling to at most 30. A list that arrives after Resume or Discard is ignored. It shows
`InterruptedJobsPrompt` (a modal dialog mounted in `App.tsx`) when the list is not
empty: each job's title, kind and recorded progress, with **Discard** and **Resume**. Escape does not
close it. The setting is the **Ask before resuming jobs** row in Settings, General.

### 5.4 Reconciliation on restart (`reconcile_queue_status`)

Called during boot with `active_ids` = job IDs currently live in `state.json`
and `known_job_statuses` = their statuses.

Reconciliation steps:

1. For each job in `known_job_statuses` whose status is terminal
   (`done`/`failed`/`cancelled`): update its `processing_queue` row from
   active → terminal if it has not already been updated.

2. For any `processing_queue` row still active (`running`/`queued`/
   `preparing`/`finalizing`) that is **not** in `active_ids` and **not** in the
   terminal set: set status to `cancelled` with `completed_at = now`.

3. **Done-row guard (B3):** chapter `audio_status` is reset to `unprocessed`
   only when the cancelled row's chapter has **no existing `done` row** in
   `processing_queue`.  If a `done` row exists for the chapter, the chapter
   status is left untouched.

---

## 6. Priority and Fairness Modes

Controlled by the `api_priority_mode` setting alone. An unreadable settings
store or an unknown value means `studio_first`. There is no environment
fallback (the `TTS_API_PRIORITY` env var was removed in #519).

| Mode | Constant | Behavior |
|---|---|---|
| `studio_first` | `STUDIO_FIRST` | Default. Studio/UI tasks run before API tasks. |
| `equal` | `EQUAL` | All tasks FIFO by `submitted_at`. |
| `api_first` | `API_FIRST` | API-sourced tasks run before Studio tasks. |

Within a priority bucket, tasks are ordered by `submitted_at` ascending
(earlier submission wins).

API tasks are identified by `context.source in {"api", "external"}`.

`choose_next_task(queued_tasks=...)` returns the single highest-priority
eligible task context or `None` if the list is empty.

**Drift note (1.13.2), not yet resolved:** `choose_next_task` is not called
anywhere in the live admission path. `TaskOrchestrator.submit()` never
builds a `queued_tasks` list and hands it to a chooser — each submitted task
polls `reserve_task_resources` independently in its own thread/loop
(§7.1-§7.4). This section's priority-bucket behavior (`studio_first` /
`api_first` running one source ahead of another) is therefore aspirational
for real admission today; only the FIFO-by-arrival fairness added at the
semaphore level (§7.2) is actually enforced, and it does not distinguish API
from Studio tasks. Fixing this (wiring `choose_next_task` into `submit()`,
or threading priority into `EngineClassSemaphore`) is real, scoped work, not
done as part of the 1.13.2 fix below.

---

## 7. Resource Gates and Pause

### 7.1 Pause gate

`resources.set_paused(True)` sets a `threading.Event` flag and persists
`is_paused=True` to settings.  `reserve_task_resources` checks this first; if
paused, the task receives `admitted=False` with
`waiting_reason="Orchestrator is paused."`. The admission thread publishes
`status="waiting_for_resources"` once (a real `Status`, §3.1), which
`update_job` stores and `processing_queue` mirrors, and leaves the task parked
in the waiting registry: it is neither dropped nor re-queued. Resume
(`POST /generation/resume`) clears the flag and calls
`TaskOrchestrator.resume_parked()`, which wakes admission so every parked task
is admitted in stored queue order and runs to completion. Both endpoints
broadcast `queue_paused` so every open tab hears it.

A pause stops a chapter fan-out between lines; a line already in flight
finishes. `resources.paused_seconds_between` keeps the pause history for §8.1.

`submit()` returns once the task is registered as waiting. Admission runs on one
orchestrator thread and each admitted task on its own `task-run-<id>` thread, so
no request-pool thread is held for a wait or a render. Callers that need the
result use `submit_and_wait(task, timeout)`, which cancels the task and raises
`TimeoutError` when the timeout expires. Inline `/api/v1/tts/synthesize` answers
503 while the queue is paused (it would otherwise pin a request thread until
resume) and 504 when its 120 s timeout expires. An exception while admitting one
waiter publishes `failed` for that task, releases its slots and drops it; the
waiters behind it are still admitted. Admission order follows the stored queue order
(`reorder_queue` rewrites `created_at`): the orchestrator passes it to
`resources.set_admission_order()` and the semaphore FIFO ledger sorts waiters by
that rank before arrival order.

### 7.2 Per-engine-class counting semaphores (`EngineClassSemaphore`) — W-PAR task 001

**Replaces the binary `GpuAdmissionGate` / `ExclusiveAdmissionGate` gates.**

Each engine manifest declares `behavior.max_concurrent_workers` (integer ≥ 1;
absent → 1).  `resources.py` exposes `get_engine_semaphore(engine_class, cap)`
which returns a module-level `EngineClassSemaphore` singleton keyed by the
engine-class string.  Engine class is derived from the manifest `resource`
block: `"gpu"` if `resource.gpu`, `"cpu_heavy"` if `resource.cpu_heavy`, else
`"cloud"`.

With `max_concurrent_workers=1` (any engine): exactly one task of that class
runs at a time — serial behavior identical to the prior binary gates (INV-1
"ships dark").  With N ≥ 2: N tasks run concurrently; the N+1th waits.

`GpuAdmissionGate` and `ExclusiveAdmissionGate` are deprecated thin wrappers
around `get_engine_semaphore("gpu", 1)` / `get_engine_semaphore("exclusive", 1)`
preserved for backward compatibility.

**FIFO waiter fairness (1.13.2).** Each `EngineClassSemaphore` tracks the
arrival order of tasks currently denied a slot (a monotonic sequence number
recorded on a task's first denied `try_acquire` call, self-pruned after 10s
of no polling — dead/cancelled waiters don't block admission forever). When
a slot frees and more than one task is waiting, it is granted only to the
earliest-registered waiter, never to whichever waiting task's ~1s poll
happens to land first. **§6's `choose_next_task`/priority-bucket ordering is
NOT consulted here** (see §6 note below) — this fairness is FIFO-by-arrival
only, with no `studio_first`/`api_first` bucket awareness at the semaphore
level.

### 7.3 Global cap backstop

`_global_cap_gate` is an `EngineClassSemaphore` sized to
`MAX_GLOBAL_CONCURRENT_SYNTHESIS` (default 8, overridable via env var).
Checked before the per-engine semaphore when `engine_class` is present in the
claim.  Prevents a misconfigured engine from saturating the host.

### 7.3a Per-engine-class admission gate (`ENGINE_CLASS_ADMISSION`)

**Default ON (2026-07-06, owner directive), superseding the task 001/007
"ships dark" default of OFF.** Per-engine-class admission shipped dark
(default OFF) from task 001 through task 007 while the settings/UI surface
(§7.3b) and ETA math caught up with real concurrency — that transitional
period is over: parallel rendering is the shipped default end-to-end now, not
just at the cap-setting level, so the admission gate that actually lets more
than one segment render concurrently defaults on to match.

Pre-W-PAR, **all** synthesis tasks (xtts, voxtral, and API synthesis) shared
the *single* `_exclusive_gate`, so they serialized against one another.
Routing each engine class to its own semaphore is **not** byte-identical at a
cap above 1 — it admits an xtts (`"gpu"`) and a voxtral (`"cloud"`) task
concurrently, and (at cap>1) two same-class tasks concurrently on the *same
GPU*. That is now the intended, observable behavior.

An operator can still force the old single-flight behavior by setting
`ENGINE_CLASS_ADMISSION` to `"0"`/`"false"`/`"no"`/`"off"` — any claim with a
non-empty `engine_class` is then funnelled through the shared
`_exclusive_gate` (single-flight across all synthesis), reproducing the
pre-W-PAR invariant byte-for-byte. W5 stays closed either way because `mixed`
(`engine_class="cloud"`) passes through the same admission path (per-class
semaphore when enabled, exclusive gate when explicitly disabled) instead of
bypassing admission via `ResourceClaim.none()`.

### 7.3b Parallel-cap toggle as a Studio setting — W-PAR task 007

The per-engine concurrency cap is no longer manifest-only. Two settings (in
`state.json` `settings`, surfaced via `GET /api/home` → `settings` and
`POST /api/settings`) let an operator adjust concurrency without editing a
plugin manifest, and a "Parallel Segment Rendering" toggle on the Settings
page (General → Core Synthesis Defaults) exposes the common on/off case
in-app (`frontend/src/pages/Settings/components/GeneralSettingsPanel.tsx`) —
raising or lowering the cap is a Studio setting, never a program-level/env-var
concern for a running install:

| Setting | Type | Default | Notes |
|---|---|---|---|
| `tts_parallel_cap` | int | unset (automatic) | Global cap applied to any engine without a more specific override. Unset resolves at read time to `min(2, safe max)` per engine and is never written to the store; a saved value is stored as saved and clamped to the hard limit at admission (§7.3c). |
| `tts_engine_caps` | dict[str, int] | `{}` | Per-`engine_id` cap overrides; takes precedence over `tts_parallel_cap` for that engine. |

Both settings fall back to the environment (`TTS_PARALLEL_CAP`,
`TTS_ENGINE_CAPS` as a JSON dict) when absent from the settings store. The store does not seed
`tts_parallel_cap`, so the env var is a real fallback on any install that has
not saved a cap. A stored `tts_engine_caps` map wins even when it is empty
(#387 F5): clearing every override means no overrides. The store always
materializes that map, so `TTS_ENGINE_CAPS` applies only when the store cannot
be read. Precedence for the global cap is settings, then
`TTS_PARALLEL_CAP`, then automatic (`min(2, safe max)`, below). A stored whole number of 1 or more is never rewritten; other numbers are coerced to a whole number of at least 1, and an unreadable value is dropped on the next save. Raising either setting is refused only when it exceeds the hard limit; see §7.3d.

`app/orchestration/scheduler/cap_settings.resolve_effective_cap(engine_id,
manifest_max)` is the single resolution function (INV-5 — no engine-ID
branching; `engine_id` is used only as a dict key):

```
requested_cap   = tts_engine_caps.get(engine_id, tts_parallel_cap)   # unset: auto_cap
effective_cap   = min(requested_cap, manifest_max)
```

`auto_cap` is `min(2, safe max)` for that engine; callers that have no memory
context fall back to the constant `DEFAULT_GLOBAL_CAP` (2).

The manifest's `behavior.max_concurrent_workers` is always the ceiling — a
Studio setting can only **lower** the effective cap, never raise it above what
the plugin author declared safe.

**Updated 2026-07-11 (W-PAR task 014, §7.3c below):** `_manifest_resource_claim`
(synthesis.py) no longer bakes `resolve_effective_cap`'s result into
`ResourceClaim.cap` — `cap` (and the new `manifest_max` field, same value) is
now purely the manifest ceiling. `resolve_effective_cap` is instead called
fresh, on every admission attempt, inside `reserve_task_resources` — see
§7.3c for why this split exists and what it fixes.

**Parallel rendering is the shipped default (automatic cap of up to 2).** Parallel rendering is the default mode,
sequential is just the `cap=1` case of the same code path (still explicitly
reachable via the Settings toggle above, or `{"tts_parallel_cap": 1}`), not a
separately maintained mode. `effective_cap` for any given engine is still
`min(requested, manifest_max)`, so engines whose manifest declares a lower
ceiling (Voxtral, Mixed — both `max_concurrent_workers: 1`) stay sequential
regardless of this default; the default itself is `min(2, safe max)`, so a machine that can run only one worker stays at 1. As of 1.12.1, XTTS's manifest ceiling is 8 (not
2), so `requested` — the user's own `tts_parallel_cap`/`tts_engine_caps`
setting — is the practical, user-explorable limit for XTTS up to the global
backstop. INV-1's narrower guarantee — that explicitly setting
`tts_parallel_cap=1` reproduces pre-007 single-stream behavior byte-for-byte —
is unchanged and still enforced by the cap=1 parity tests; only the *shipped
default value* changed, not that contract. **Superseded 2026-07-11 (§7.3c):**
"next job submission" undersold what actually happens after W-PAR task 014 —
a setting change now reaches *already-queued and already-running* work too,
not just newly-submitted tasks.

### 7.3c Live cap admission — settings changes reach already-queued work (W-PAR task 014)

Before this task, the sentence just above was the whole story: each
`SynthesisTask.__init__` re-resolved `resolve_effective_cap` once, into
`ResourceClaim.cap`, at construction time. That meant a setting change was
only visible to *tasks constructed after* the change — anything already
queued or already fanned out into chapter-segment children kept whatever
effective cap was baked in when it was built, until the process restarted.

**The fix separates two concerns that used to be conflated in one field:**

- `ResourceClaim.cap` (and a new `ResourceClaim.manifest_max` field, carrying
  the same value) is now purely the **structural ceiling** — the manifest's
  `behavior.max_concurrent_workers`. This is the only value `ensure_min_cap`
  (§7.4a) ever sees; the class/per-engine-id semaphores are grown to it and
  nothing else, exactly as before.
- `EngineClassSemaphore.try_acquire(task_id, limit=None)` gained the optional
  `limit` parameter — the **live limit**, resolved fresh by
  `reserve_task_resources` via `resolve_effective_cap(engine_id,
  manifest_max)` on *every single call*, never cached. The admission
  threshold for that call is `min(structural_cap, limit)` — a live limit can
  only narrow admission for that attempt, never widen it past the manifest
  ceiling. The limit is applied to the per-engine-id semaphore only; the
  class semaphore, shared by every engine in the class, enforces its own cap
  (1.21.0), so one engine's low cap cannot throttle a sibling.

**Why already-queued work is reached without a restart:** both the
orchestrator's top-level `submit()` (§7.1's ~1s retry loop on denial) and
per-child segment dispatch (`SegmentSynthesisTask.run()`, its own ~0.5s retry
loop — confirmed this session to reserve **individually per child**, not via
one shared parent-level reservation) re-enter `reserve_task_resources` with
the *same* claim on every retry while denied. Because the live limit is now
resolved fresh each time rather than read once from a frozen claim, a
settings write becomes visible to every currently-waiting task within one
retry cycle — no restart, and (since `release_task_resources` was already
unconditional and remains so) a shrink never evicts an in-flight task, it
only blocks the next admission until the active count drops below the new
limit.

**Unset default.** When no global cap or per-engine override is set,
`cap_default.resolve_live_effective_cap(engine_id, manifest_max)` supplies the
live limit: `min(2, safe max)`, or 1 when memory cannot be measured (for every engine, including one that declares no footprint). The chapter admission pool has no manifest, so it takes the one global value (`min(2, global safe max)`, the `global_cap` the GET reports), still clamped by the ceiling the caller passes. The value is cached
per engine for 30 s and is computed from the memory sample and the running-worker
count taken together (the count is read after the sample, and the entry is stamped with the time the refresh began), so a worker that starts after the refresh is not counted twice; one that starts during a slow sample can be, bounded by the ceiling of 2;
the manifest claim is read once per refresh. Admission, the ETA bracket and the GET snapshot all
call it. `TTS_PARALLEL_CAP`, a `TTS_ENGINE_CAPS` entry and any explicit cap of 1
bypass the sample and take the path above unchanged.

**Saved cap clamp (#286).** A cap read from the settings store (a
`tts_engine_caps` entry, or `tts_parallel_cap` for an engine without one) above
1 is clamped to the engine's hard limit (`engine_hard_max`: no reserve, running
renders added back, the caller's `manifest_max` as the ceiling); the chapter pool
is clamped to `global_hard_max` over the engines that inherit the global cap (an
engine with its own override never does, so it does not constrain chapters). It narrows new admissions only; a running render
is never evicted. The hard limit is cached 30 s per engine under its own key, on
the same terms as the automatic value. Unmeasurable memory or a sampler failure
leaves the saved cap as saved (logged), so a broken sampler never throttles a
saved choice to 1. The stored value is never rewritten.

**New API:** `GET /api/engines/concurrency` (global cap + per-engine
`engine_class`/`manifest_max`/`requested_cap`/`effective_cap`/`active_count`
snapshot) and `PUT /api/engines/{engine_id}/concurrency` (body
`{"cap": <int>|null}`, HTTP 422 on out-of-range rather than silent clamping)
in `app/api/routers/engines.py`. Writes go through
`app.db.state_settings.set_engine_cap` — a single-key read-merge-write under
the settings lock, so two concurrent writes to *different* engines' overrides
can no longer clobber each other (the prior only path, a whole-object
`update_settings({"tts_engine_caps": {...}})`, replaced the entire map).

### 7.3d Save-time safe maximum and hard limit for parallel caps (#251, #285)

Purpose: a save-time guide and wall for the parallel-render cap. Four workers of a roughly 4 GB model froze a 24 GB Mac. The safe maximum is the guide and the default; the hard limit is the only thing a save is refused above.

- **Inputs.** psutil `available` RAM (never `free`, never total), a reserve of total RAM, and a per-engine footprint declared in the manifest as `resource.vram_mb` (XTTS 4000). RAM is always charged (host policy), so when no VRAM can be measured the footprint is charged against system RAM alone. Where VRAM is measurable for a GPU engine (nvidia-smi), the same formula also runs on VRAM with the same reserve fraction of total VRAM, and the smaller budget wins. A non-finite memory reading (NaN or infinity) counts as unmeasurable.
- **Safe maximum (the guide).** Per engine, `safe_max = max(1, min(manifest_max, floor(budget / footprint)))`, `budget = available - 0.20 x total + (running renders x footprint)`. The running term is added back because those renders already hold memory that `available` no longer counts. A footprint of 0 means no memory term: the manifest ceiling applies alone. An unusable RAM sample (psutil failure, missing, non-finite or nonsense figures) makes `safe_max` and `hard_max` 1 with basis `unmeasurable` for every engine, including one whose manifest footprint is 0: with unknown memory no engine earns its manifest ceiling.
- **Hard limit (the wall).** `hard_max` is the same formula with the reserve at zero on both RAM and VRAM: `budget = available - 0 x total + (running renders x footprint)`. It is never below `safe_max`. `global_hard_max` is the largest global cap no engine would exceed its own hard limit under, as `global_safe_max` is for the safe maximum.
- **Why `available`.** Measured on one Mac: total 24576 MB, available 10934 MB, free 1504 MB. `free` would call the machine full; `available` gives a safe budget of 10934 - 4915 = 6019 MB (XTTS `safe_max` 1) and a hard budget of 10934 MB (XTTS `hard_max` 2).
- **The rule.** One check on EFFECTIVE caps (`resolve_effective_cap` before versus after the change, both with the same automatic default) over EVERY known engine, enabled or not: the engines with a plugin manifest on disk (a folder matching the plugin loader's rule (`^tts_[a-z][a-z0-9]{1,14}$`) that holds a `manifest.json`, so a stray folder such as `tts_xtts_old` is not an engine), unioned with those the TTS Server registry reports. A down server, a registry that raises, or a plugin that failed to load therefore does not hide an engine. It refuses only where an engine's effective cap goes up and ends above that engine's `hard_max`. Between `safe_max` and `hard_max` the save succeeds. Cap 1 is always allowed; lowering, re-saving the current value and unrelated saves are never refused. A string value (`"8"`) and the removal of an override that re-exposes a higher global value are handled by the same comparison. A stored value above the hard limit is never rewritten.
- **Write paths.** `POST /api/settings` (fields `tts_parallel_cap`, `tts_engine_caps`) and `PUT /api/engines/{engine_id}/concurrency`. The POST calls the guard only when it carries a cap field; the PUT always does. Both call it before writing and hold one module-level lock across check and write (the POST runs its locked check-and-write in a thread pool, off the event loop), so two individually safe saves cannot interleave into an unsafe combined cap. A refusal saves nothing, including any unrelated field in the same POST (atomic). The guard runs outside the handler's broad `except` so it cannot be swallowed.
- **Refusal contract.** HTTP 422, `detail = {code: "parallel_cap_unsafe", message, correlation_id, violations: [{setting, engine, requested, safe_maximum, hard_maximum, basis}]}`. `basis` is `memory` or `unmeasurable`. `message` is one fixed template with the smallest `hard_maximum` filled in; the sampled numbers go to the server log under the same `correlation_id`. A non-numeric or non-finite `tts_parallel_cap` or per-engine value (including `Infinity` and `1e400`) is refused with 422 `detail = {code: "invalid_cap", message, correlation_id}` (no raw value echoed; it goes to the log only) instead of being silently ignored; a per-engine value of `null` is not an error: it is dropped from the map before saving, so the guard checks exactly what is stored (an emptied map means no overrides, #387 F5). A `tts_parallel_cap` of `null` is not an error either: it clears the global cap back to automatic (the key is removed from the store under the same lock, and the guard checks the cap that results, which can be a raise, for example from 1 to the automatic 2). Clearing is only ever an explicit `null`; the guard never rewrites a stored cap. `violations[].engine` is a known engine id string (from a manifest on disk or the registry, never user text) and `basis` is exactly `memory` or `unmeasurable`. Only when NO engine is known at all and the request would raise a cap does the guard fail closed with 503 and a plain string `detail` ("Cannot verify parallel cap safety: no engines are currently known."), not the coded shape; a request that cannot raise a cap (lowering, re-saving, cap 1, unrelated fields) always succeeds, with no memory sample taken.
- **PUT out-of-range.** The PUT route's out-of-range 422 body is `{detail: {code: "cap_out_of_range", message, correlation_id, manifest_max}}`.
- **POST out-of-range (#387 F1).** `POST /api/settings` refuses, before the memory check and inside the same lock, a `tts_parallel_cap` above `MAX_GLOBAL_CONCURRENT_SYNTHESIS` (`message` "cap must be between 1 and N") and a `tts_engine_caps` value above that engine's manifest ceiling (`message` "<engine> cap must be between 1 and N"), with 422 `{detail: {code: "cap_out_of_range", message, correlation_id, maximum}}`. Nothing in the request is saved.
- **Read side.** `GET /api/engines/concurrency` returns per-engine `safe_max` and `hard_max`, and top-level `global_cap`, `global_cap_is_auto`, `global_safe_max`, `global_hard_max` and `memory_measurable`, computed by the same functions as the refusal so the hint and the refusal cannot disagree. `global_cap_is_auto` is true when no global cap is set in settings or the environment, and `global_cap` is then `min(2, global_safe_max)`. The read side builds its engine list and these figures from the same enumeration as the guard (`cap_limits.collect_limits`: manifests on disk unioned with the registry), so they agree even when the server is down or partly up. Each engine's `effective_cap` is resolved live through `cap_default` (§7.3c), which samples memory itself (30 s cache per engine), so on an unset install it can differ from the guard's sample by up to 30 s of memory change. The chapter value and each engine's value are separate cache entries, so for up to 30 s chapters may be admitted at a different value than one engine's segments, bounded by the ceiling of 2. The same holds on the `PUT /api/engines/{id}/concurrency` response, where `requested_cap` (guard sample) and `effective_cap` (`cap_default`) may come from samples up to 30 s apart. Top-level `global_running_cap` is the chapter pool's live value (what new renders start under: `global_cap` clamped to the hard limit when saved). Per engine, `limited_by` says why `effective_cap` is below `requested_cap`: `engine` when the manifest ceiling is the reason, `memory` otherwise (the hard-limit clamp, or the engine's own automatic value), null when it runs as requested. The Settings page and the engine card show a line when a cap runs below the one asked for.

What this does not do: the cached automatic value can sit one worker above the hard limit for up to 30 s after a load-lag sample or sudden outside memory pressure, never above the old default of 2; `TTS_PARALLEL_CAP` set by an operator is an explicit value outside the hard-limit check and applies as set (the guard checks saves, not the environment, and the admission clamp in §7.3c covers saved caps only); the clamp's hard limit is cached for up to 30 s, so a sudden drop in free memory reaches admission up to 30 s late; the add-back counts admitted renders only, so a loaded but idle XTTS warm worker (system-architecture.md §3.1) is counted as used memory, and on a tight machine the clamp can step down by one while a worker sits idle, then back up once that worker retires (one model reload); no cross-engine sum (engines are checked independently, which equals the sum rule while one heavy engine exists); no measured RSS. The 4000 MB XTTS figure is a declared estimate, not a measurement.

Code: `app/orchestration/scheduler/cap_safety.py` (`safe_cap_ceiling`, `engine_safe_max`, `engine_hard_max`, `find_cap_violations`, `global_safe_max`, `global_hard_max`), `app/orchestration/scheduler/cap_default.py` (`resolve_live_effective_cap`), `app/orchestration/scheduler/cap_limits.py` (`collect_limits`), `app/api/routers/cap_guard.py` (`refuse_if_unsafe_settings`, `unsafe_engine_cap_response`).

### 7.4 Admission order

1. Pause gate checked first.
2. Legacy fallback: if `engine_class` is set and `ENGINE_CLASS_ADMISSION` is
   explicitly disabled (§7.3a), route through the shared exclusive gate and
   return.
3. Global cap backstop checked (when `engine_class` is claimed and the gate
   is enabled — the default).
4. Per-engine-class semaphore checked (acquire one of N slots).
5. Per-engine-id semaphore checked (§7.4a), only when the claim declares
   `engine_id` — acquired *in addition to* step 4, never instead of it.
   — Legacy path (no `engine_class`): exclusive gate, then GPU gate.

### 7.4a Per-engine-id admission ceiling — W-PAR task 007 (folded-in review finding)

The class-level semaphore (§7.2) is keyed by `engine_class` (e.g. `"gpu"`,
`"cloud"`), and its capacity is **grow-only** (`ensure_min_cap`, fixed in
commit `7dd218aa`): once any caller requests a larger cap for that class, the
shared semaphore permanently grows to that size. This means two *different*
`engine_id`s that both resolve to the same `engine_class` (e.g. two future
GPU-class plugins) would share one semaphore sized to whichever cap was
requested **largest** — an engine declaring `max_concurrent_workers=1` could
be admitted for a second concurrent task purely because a co-resident
same-class engine asked for a larger cap first. **Not live today** (only XTTS
resolves to `"gpu"`; Voxtral and mixed resolve to `"cloud"`, both at cap=1),
but a real latent bug for the next GPU-class or `cpu_heavy`-class plugin.

Fix: `get_engine_id_semaphore(engine_id, cap)` is an **independent** registry
keyed by the concrete `engine_id`, checked *alongside* (never instead of) the
class-level gate. A claim only opts in by declaring `engine_id` in
`resource_claims` — claims that omit it (any caller predating task 007) are
governed by the class gate alone, so this is purely additive: it can only
make admission **more** restrictive for opted-in callers, never less
restrictive, and changes nothing for callers that don't declare `engine_id`.
`reserve_task_resources`/`release_task_resources` acquire/release both gates
symmetrically; a per-engine-id denial releases the class-level slot it just
acquired (and the global cap slot) before returning `admitted=False`.

`EngineClassSemaphore` also hard-pins the `"exclusive"` class: constructing
or growing (`ensure_min_cap`) a semaphore for `class_name="exclusive"` above
cap=1 raises `ValueError`. Today only `ResourceClaim.exclusive_claim()` ever
requests this class (always at cap=1) — this was safe by accident; the guard
makes it an enforced contract.

### 7.5 `ResourceClaim` fields (W-PAR additions)

| Field | Type | Default | Notes |
|---|---|---|---|
| `gpu` | bool | false | GPU resource needed |
| `vram_mb` | int | 0 | Estimated VRAM usage |
| `cpu_heavy` | bool | false | Sustained heavy CPU |
| `exclusive` | bool | false | Legacy single-flight flag |
| `engine_class` | str | `""` | Semaphore key; derived from manifest resource block |
| `cap` | int | 1 | Structural semaphore ceiling: the manifest's `max_concurrent_workers`. The live limit is resolved at admission (§7.3c) |
| `engine_id` | str | `""` | Task 007: opts the claim into the per-engine-id ceiling (§7.4a); dict key only, no behavioral branch (INV-5) |
| `manifest_max` | int | 1 | The manifest's declared ceiling; `reserve_task_resources` resolves the live limit from it (§7.3c) |

### 7.6 `ResourceClaim` factories

| Factory | GPU | engine_class | Notes |
|---|---|---|---|
| `ResourceClaim.none()` | false | `""` | CPU-only tasks; no semaphore |
| `ResourceClaim.exclusive_claim()` | false | `"exclusive"` | Single-flight (cap=1); rejects growth above 1 (§7.4a) |
| `ResourceClaim.gpu_heavy(vram_mb=4000)` | true | `"gpu"` | Default VRAM 4000 MB |
| `ResourceClaim.chapter_admission()` | false | `"chapter_admission"` | Chapter-level admission pool, separate from the per-engine segment pools; exempt from the global cap backstop |
| `ResourceClaim.from_engine_manifest(manifest)` | from manifest | `""` | Copies `gpu`, `vram_mb`, `cpu_heavy` and `exclusive`; sets no engine class |

`SynthesisTask.__init__` calls `_manifest_resource_claim(engine_id)` which
reads the engine manifest, picks the engine class from its resource block
(`gpu`, `cpu_heavy`, else `cloud`), and returns a `ResourceClaim` with
`engine_class` and `engine_id` set and `cap` and `manifest_max` both at the
manifest ceiling. No `if engine_id == "mixed"` branch
remains (INV-5, W5 closed).

---

## 8. ETA Field Ownership

All ETA writes on `state.json` jobs go through `update_job`.  No module may
write ETA fields directly to the JSON dict outside of `state_jobs.py`.

| Field | Written by | When |
|---|---|---|
| `eta_seconds` | `update_job` | When `eta_seconds` passed explicitly, or via observed-progress projection |
| `eta_basis` | `update_job` | Set to `"remaining_from_update"` when `eta_seconds` is set without an explicit basis |
| `estimated_end_at` | `update_job` | `updated_at + eta_seconds` when `eta_basis == "remaining_from_update"` |
| `eta_updated_at` | `update_job` | Cleared to None on terminal transition; set by callers |
| `active_segment_eta_seconds` | `update_job` | When passed in `**updates`; cleared when `active_segment_id` → None |
| `active_segment_eta_basis` | `update_job` | Same clearing rule |
| `active_segment_updated_at` | `update_job` | Same clearing rule |

### 8.1 Observed-progress projection

When `update_job` is called **without** an explicit `eta_seconds` and all of
the following hold:

- `status == "running"`
- `started_at` is set
- `0.03 ≤ progress < 0.98`
- `reason_code` is not in `ETA_PROJECTION_SKIP_REASONS`
  (`heartbeat`, `synthesis_progress`, `synthesis_finished`, `post_processing`,
  `metadata_update`, `segment_start`, `segment_saved`, `START_SEGMENT`,
  `SEGMENT_PROGRESS`, `SEGMENT_SAVED`)
- `elapsed > 1` second

…then `eta_seconds` is computed as
`ceil(elapsed × (1 − progress) / progress)`, where `elapsed` is the time since
`started_at` minus the time the queue was paused within it, with an EMA blend at
`progress < 0.15` (alpha = `progress / 0.15` applied between extrapolated and
previous ETA).  Values outside `[1, 86400]` are discarded.

### 8.2 Terminal ETA clear

On any transition to `done`/`failed`/`cancelled`, `update_job` sets
`eta_seconds`, `eta_basis`, `estimated_end_at`, and `eta_updated_at` all to
None before writing.

### 8.3 `estimate_eta_seconds` helper

`app/orchestration/progress/eta.py` provides `estimate_eta_seconds(completed_units,
total_units, observed_cps, baseline_cps)` for use by task implementations.  It
is separate from the observed-progress projection in `update_job` and intended
for cases where the caller has explicit throughput data.  When `observed_cps`
is less than 25% of `baseline_cps`, the baseline is used as the rate instead.

### 8.4 Chapter dispatch ETA for a delegation-only chapter (#597)

A chapter whose engine declares `delegation_only` (Mixed) renders nothing
itself and has no speed of its own (1.36.1). Its dispatch ETA
(`_publish_delegated_chapter_dispatch_eta`, `orchestrator_helpers.py`; the
arithmetic is `delegated_chapter_dispatch_eta`, `orchestrator_eta.py`) is:

- each line's engine is `group["engine"]`, else the chapter's engine, the same
  pick `_fan_out_chapter` makes for the line's child; queue code never names an
  engine;
- per engine with lines left: `calculate_chapter_startup_eta(chars_left,
  cps, lines_left, overhead)` from that engine's own calibration and model
  (`_resolve_engine_calibration`), plus its cold-load term
  (`_expected_cold_load_seconds`); done lines are subtracted per engine as the
  single-engine path subtracts them;
- `eta_seconds = max(1, round(sum over engines))`, published as the same
  durable `preparing` / `pre_load_eta` frame and stashed as
  `_dispatch_eta_seconds`;
- if any engine with lines left has no usable history, nothing is published
  and the chapter shows no countdown (never a guessed rate);
- `_dispatch_eta_seconds_per_char` (engine to seconds per character) weights
  the live decay in `ChapterSynthesisTask.run`: the fraction done is the
  finished lines' expected seconds over all lines' expected seconds, so a slow
  engine's lines take their real share off the countdown. If any child's engine
  has no stashed speed, the whole chapter decays by characters.

Single-engine chapters never take this path; their ETA is unchanged.

### 8.5 Where calibration comes from (#609)

Every ETA that uses an engine's speed reads it from
`engine_model_render_history(engine_id, tts_model)`
(`app/tts_server/performance_settings.py`): the newest 100
`render_performance_samples` rows of that engine whose model matches, chosen
in SQL (`get_render_history(engine=..., tts_models=..., include_null_model=...)`).
A row with no model counts as the engine's default model. A long render on one
engine can never push another engine's rows out of the window. A
`delegation_only` engine has no history.

Each rendered line records one row under the engine that rendered it:

- an engine that returns timing (XTTS) records from that timing, as before;
- a fan-out line sent through the bridge to an engine that returns no timing
  and emits no segment markers records the bridge call's wall time
  (`times_bridge_call_as_render` on `_SyntheticSegmentTask`), with the model
  `resolve_engine_settings_model` gives for that engine, so the row matches
  what calibration looks up;
- a line reused from existing audio records nothing.

Retention (`apply_performance_retention_policy`, run at startup) keeps every row
from the last 30 days, and older rows only while they are among the newest 100
of their own `(engine, tts_model)`; a row with no model is its own group. So the
window calibration reads is never cut by another engine's renders (#612).
Rows older than 180 days are deleted regardless.

So a Mixed chapter's countdown (§8.4) appears once each of its engines has a
recorded sample (a rendered line, or a verification on the Engines page). A chapter already rendering does not gain one mid-render: the
dispatch ETA is computed when the chapter starts.

---

## 9. Broadcast-Flag Routing Summary

Full details are in `design-docs/specs/live-events.md`.  Summary of the three flags
consumed by `update_job`:

| Flag | Effect |
|---|---|
| `force_broadcast` | Bypasses terminal-state guard (except a move from terminal to any status that is neither terminal nor a `queued`/`preparing` reset), regression guards, and empty-diff early-return; propagated to listeners as `broadcast_dict["force_broadcast"]=True`; triggers `broadcast_queue_update` for non-terminal statuses |
| `skip_job_updated` | Suppresses the per-job `JOB_UPDATED` WebSocket event; queue/chapter invalidation broadcasts are unaffected |
| `skip_studio_job_event` | Suppresses the `STUDIO_JOB` envelope event; all other broadcasts fire normally |

Broadcast events that fire from `update_job`:

| Event | Condition |
|---|---|
| `_JOB_LISTENERS` (all listeners) | `changed_fields` non-empty **or** `force_broadcast=True` |
| `broadcast_chapter_updated` | Terminal transition (`done`/`failed`/`cancelled`), terminal reset, or `force_broadcast=True` with `status`/`started_at` in `changed_fields` |
| `broadcast_queue_update` | `terminal_reset=True` **or** (`force_broadcast=True` and resulting status is not terminal) |

`broadcast_dict` always includes `previous_status` (captured before any
mutations) and `status_changed` (True iff the status actually changed).  The
`log` field is never included in `broadcast_dict`.

Listeners that accept `(job_id, updates, current_job)` (snapshot-aware) receive
the full post-write job dict as `current_job`; listeners with only
`(job_id, updates)` do not.  Snapshot support is cached per-listener in
`_LISTENER_SNAPSHOT_SUPPORT`.

---

## 10. Presentation Surfaces

This section documents **where** jobs are presented. Sections 1–9 own the job
*data* — its statuses, transitions, ETA fields, and broadcast routing — but say
nothing about which UI surfaces show it. The redesign settled that question
(owner north-star decision 9, "The Queue stops pretending"): there are exactly
two surfaces, with distinct postures, and **both read the same underlying job
data**. Neither surface is a separate source of truth.

| Surface | Posture | Where | Audience question |
|---|---|---|---|
| Queue slide-out | Glance | Side sheet from the sidebar (or phone menu) Queue item | "What's happening right now, without losing my place?" |
| Queue page | Depth | Routed page at `/queue` | "Show me everything: in-flight, history, calibration, totals." |

### 10.1 Queue slide-out (glance)

The queue slide-out (`frontend/src/app/QueueDrawerHost.tsx`, in the shared
`Drawer`) opens from the sidebar's Queue item, which carries the live queue
count (see [site-shell-and-book-pipeline.md](site-shell-and-book-pipeline.md)
§2.4.1), from the phone menu's Queue item, and from pages ("Queue remaining").
It is a modal side sheet named "Queue" over the current page, full width at
phone size, so the user does not lose their place. It renders `GlobalQueue`
in compact form: every in-flight and waiting job with its whole-chapter bar,
segment expansion, Pause or Resume, reordering and the cancel controls (§10.4).
**Show all** opens the Queue page. Escape or the close button closes it and
focus returns to the button that opened it; a page change closes it.

### 10.2 Queue page (depth)

The Queue page (`/queue`; component `frontend/src/pages/Activity/ActivityPage.tsx`)
is the **depth view**. The former Activity page folded into it, and
`/activity` redirects to `/queue`. It composes four panels, all derived from the
same job data:

- **Now / in-flight + ETA** — active jobs with progress and ETA, via the
  `GlobalQueue` component (non-compact mode).
- **History** — full terminal-job history with filters (`All` / `Renders` /
  `Samples` / `API`).
- **Stats — per-engine calibration** (`EngineCalibrationCard`): calibrated
  characters-per-second and confidence percentage per engine, derived from
  render-performance samples (the same calibration the ETA model in §8 consumes).
- **Production Tally** (`ProductionTallyCard`): cumulative audio rendered,
  word/character counts, render time spent, and per-engine breakdown.

### 10.3 Shared data; no duplicate authority

Both surfaces render from the same job state described in §1–§2 and receive the
same live updates. The slide-out and the Queue page are **views**, not stores:
neither holds an independent copy of queue truth, and a job's status/progress/ETA
shown in one MUST match the other. Both read one per-run progress floor
(progress-presentation §3.5), and a row the user is removing (inside the undo
window) is hidden from the Queue page, the sidebar count and the slide-out alike
(`frontend/src/store/queueRemovals.ts`). Each view publishes its rows under its
own owner key (`queue-page`, `queue-slide-out`) and the shell reads the union,
so opening the slide-out on the Queue page never shows a row the page is
removing. Live-row authority is unchanged — the
`queue.items` topic is the sole row authority and every other topic is overlay-
only on existing rows (see [live-events.md](live-events.md) §"Queue row
authority" / `QUEUE_OVERLAY_FIELDS`). Chapter-status and progress presentation
that these surfaces render are governed by
[progress-presentation.md](progress-presentation.md).

### 10.4 Stopping a render

A render that has started (`preparing`, `running`, `finalizing`) stops at once,
after a confirmation; there is no undo window, because waiting it out kept the
render going for ten seconds after the user stopped it. Every surface that can
stop a running render uses the app's `ConfirmModal` with one copy
(`frontend/src/utils/stopRenderConfirm.ts`): title "Stop Rendering?", body
"NAME stops right away. Lines already rendered are kept. This can't be undone."
(the middle sentence only for chapter and line renders), confirm "Stop
Rendering", cancel "Keep Rendering". The surfaces are the running row's Cancel Job
on the Queue page and in the queue slide-out (the same `GlobalQueue`), and the
chapter editor (Stop All, and More > Stop rendering). The On Air light shows
state only and cannot stop a render. The stop goes through the orchestrator (`POST /chapters/{id}/cancel`
and `DELETE /processing_queue/{id}` both call `orchestrator.cancel`). A refused
stop shows a red toast. `POST /chapters/{id}/cancel` also marks the chapter's
queue rows cancelled in every active state: `queued`, `waiting_for_resources`,
`preparing`, `running` and `finalizing` (#592).

A row still waiting to start (`queued`, `waiting_for_resources`) is removed
behind the 10 second Undo toast on the Queue page and in the slide-out (§10.3).
Leaving the Queue page inside that window sends the removal at once
(`usePendingDeletes`). Closing the slide-out does not: its host
(`QueueDrawerHost`) stays mounted and owns the slide-out's undo state, passed
to `GlobalQueue` as `pendingDeletes`, so the window runs its full 10 seconds
and Undo still works. The chapter editor
stops such a render without asking.

---

## 11. Invariants

**MUST:**

- I1. `progress` MUST be rounded to exactly 2 decimal places before storage.
- I2. `status="finalizing"` MUST be remapped to `"running"` by both `put_job` and `update_job`.
- I3. `updated_at` MUST be set to a float on every write that changes at least one field.
- I4. On terminal reset, all fields in the cleared-field list MUST be set to None before any caller-supplied value is applied.
- I5. Caller-supplied non-None values for cleared fields MUST be applied after the clear (B5 rule).
- I6. `previous_status` in `broadcast_dict` MUST reflect the job's status before any mutations in the current `update_job` call.
- I7. Terminal ETA fields (`eta_seconds`, `eta_basis`, `estimated_end_at`, `eta_updated_at`) MUST be None after a terminal transition.
- I8. `active_segment_progress` MUST be 0.0 when `active_segment_id` is None.
- I9. `active_render_batch_progress` MUST be None when `active_render_batch_id` is None.
- I10. Reconciliation MUST NOT reset a chapter's `audio_status` to `unprocessed` if a `done` row exists for that chapter in `processing_queue` (B3 rule).
- I11. `update_queue_item` MUST be called by `update_job` for every status or `started_at` change; callers MUST NOT write queue status directly.
- I19. For a task that reached `_active`, its terminal event MUST be published by the party that removes it from `_active` (§3.4a). A task `cancel()` took MUST end with its row `cancelled` even if a later in-dispatch re-entry frame reactivated it; the non-owner tail re-asserts it.

**MUST NOT:**

- I12. `state_jobs.py` MUST NOT be imported at module level by code outside `app.db`; it MUST NOT start threads or register listeners on import.
- I13. Progress MUST NOT regress once `progress ≥ 0.03` while `status` is `running`/`finalizing`/`done` unless `force_broadcast=True`.
- I14. Status MUST NOT regress to a lower-priority value unless it is a terminal reset or `force_broadcast=True`; even forced, a terminal job only leaves its terminal state through a reset (`queued`/`preparing`).
- I15. Updates to terminal jobs MUST NOT be applied unless the incoming status is `queued`/`preparing` (reset), or `force_broadcast=True` with no status or a terminal status.
- I16. ETA fields MUST NOT be written by any path other than `update_job` / `state_jobs.py`.
- I17. A cancelled render MUST NOT write segment `audio_status="done"`. `cancel()` sets the task's cancel flag (`on_cancel()`) and detaches its engine-log listener synchronously; both `[SEGMENT_SAVED]` done-write sites (orchestrator `log_listener`, xtts `chapter_on_output`) MUST drop the write while the task is cancelled, so a straggler save cannot resurrect state a chapter reset cleared.
- I18. When `force_rerender=True`, engine handlers MUST NOT reuse an existing segment WAV regardless of its `audio_status`; every render group is re-synthesized. The flag MUST be honored identically in all three render paths (xtts standard, xtts bake, voxtral bake) — §3.7.
- I21. No code path may read the job state (`get_jobs`, `_STATE_LOCK`) while holding the database lock (`_db_lock`): `update_job` takes the state lock and then the database lock, so the reverse order deadlocks. `get_queue` (#572) and `get_chapter_segments` (#573) read jobs with the database lock released.
- I20. `submit()` MUST NOT publish `failed` for a `cancelled` task result, and MUST NOT publish any terminal event for a task `cancel()` already took (§3.4a).

---

## 12. Conformance Checklist

Each invariant is verified by at least one existing test.

| Invariant | Test |
|---|---|
| I1 — progress rounding | `tests/db/test_state_rules.py::test_progress_rounding_rule` |
| I2 — finalizing→running remap | `tests/db/test_state_rules.py::test_finalizing_status_mapped_to_running` |
| I3 — updated_at stamped | `tests/db/test_state_rules.py::test_update_job_stamps_updated_at_for_state_and_broadcast` |
| I4/I5 — terminal reset clear + caller value | `tests/db/test_state_jobs_broadcast.py::test_terminal_reset_preserves_explicit_started_at` |
| I6 — previous_status not clobbered | `tests/db/test_state_jobs_broadcast.py::test_update_job_status_transition_broadcast_previous_status` |
| I6 — status_changed=False when unchanged | `tests/db/test_state_jobs_broadcast.py::test_update_job_no_status_change_status_changed_false` |
| I7 — terminal ETA clear | `tests/db/test_state_rules.py::test_reset_to_queued_from_terminal_status` (implicit via progress=0.0) |
| I8 — active_segment_progress forced 0 | `tests/db/test_state_rules.py::test_active_segment_progress_forced_to_zero_when_id_is_none` |
| I8 — active_segment ETA cleared | `tests/db/test_state_rules.py::test_active_segment_eta_fields` |
| I10 — B3 done-row guard | `tests/db/test_db_reconcile.py::test_reconcile_queue_status_does_not_reset_chapter_with_done_row` |
| I17 — cancelled render no segment resurrection (path A: orchestrator listener) | `tests/orchestration/test_cancel_no_segment_resurrection.py::test_cancelled_render_does_not_remark_segment_done` |
| I17 — cancelled render no segment resurrection (path B: xtts handler) | `tts_engines/tts_xtts/tests/test_handler.py::test_cancelled_chapter_render_does_not_remark_segment_done` |
| I19/I20 — cancel owns its terminal publish; cancelled result not mapped to failed | `tests/orchestration/test_cancel_terminal_ownership.py` |
| I19 — cancelled row survives a later re-entry `preparing` frame; non-owner tail re-asserts `cancelled` and never creates a row (§3.4a) | `tests/orchestration/test_cancel_revival_race.py` |
| I19/I20 — job deleted before admission is not dispatched (§3.4a admission) | `tests/orchestration/test_cancel_before_admission.py` |
| I20 — late running/completed progress frame cannot revive a cancelled chapter (guard test; no source change) | `tests/orchestration/test_cancel_no_late_running_frame.py` |
| I13 — progress regression blocked | `tests/db/test_state_rules.py::test_progress_regression_protection` |
| I14 — status regression blocked | `tests/db/test_state_rules.py::test_status_regression_protection` |
| I15 — terminal updates dropped | `tests/db/test_state_rules.py::test_force_broadcast_overrides_protection` |
| I14/I15 — late forced `running` frame cannot revive a finished job, its queue row, chapter row or live frames (#249 hardening) | `tests/orchestration/test_finished_job_not_revived.py` |
| requeue clean slate | `tests/db/test_state_rules.py::test_requeue_clean_slate` |
| requeue terminal-reset broadcast | `tests/db/test_state_jobs_broadcast.py::test_requeue_emits_terminal_reset_broadcast` |
| terminal → preparing reset applies status + clears reset fields | `tests/db/test_state_rules.py::test_reset_to_preparing_from_terminal_status` |
| ETA projection uses clamped progress | `tests/db/test_state_rules.py::test_eta_projection_uses_clamped_progress` |
| segment ETA fields not clobbered by chapter update | `tests/db/test_state_rules.py::test_chapter_queue_updates_do_not_overwrite_active_segment_eta` |
| B2 concurrency: status_changed invariant | `tests/db/test_state_jobs_broadcast.py::test_concurrent_put_job_update_job_broadcast_consistency` |

---

## 13. Known Gaps

**G1 — `finalizing` in SQLite queue statuses.**  `ACTIVE_QUEUE_STATUSES` in
`queue.py` includes `"finalizing"`, but `update_job` / `put_job` both silently
remap `finalizing` → `running` before writing to `state.json`.  A
`processing_queue` row could therefore show `finalizing` only if inserted
directly (e.g. via `upsert_queue_row` with a `finalizing` status string from
an external caller) — this cannot occur through the normal orchestrated path.
The mismatch is benign but should be documented when SQLite statuses are next
revised.

**G2 — RESOLVED (v1.0.2 / B18).** `list_jobs_by_status(status: str) -> list[dict]`
is implemented in `app.db.queue` and used by `load_recoverable_task_contexts()`.
The function returns all `processing_queue` rows for a given status string.
Startup recovery is now fully wired via `run_startup_recovery()` in `app.core.boot`.

**G3: RESOLVED (v1.16.0 / #266).** `waiting_for_resources` is a member of the
`Status` Literal and has a `STATUS_PRIORITY` entry (1, same as `queued`), so
`update_job` keeps it and `state.json` and `processing_queue` can hold it. Only
`cancelling` and `completed` remain orchestrator-internal transition labels:
`_publish` maps `completed` to `done`, and the progress service maps `cancelling`
to `cancelled` for the queue frame.

**G4 — RESOLVED (v1.0.1 / B20).** `requeue()` now calls `update_job` with
`status="queued"` and no `force_broadcast=True`, relying on the standard
terminal-reset branch.  The broadcast therefore carries `terminal_reset=True`,
`reason_code="JOB_RESET_TO_ACTIVE"`, `previous_status`, and `status_changed`
identically to any other terminal→active transition.  Stale ETA and segment
fields are cleared by the branch rather than by explicit caller arguments.
Covered by `tests/db/test_state_jobs_broadcast.py::test_requeue_emits_terminal_reset_broadcast`.

**G5 — No test for I7 (terminal ETA clear) in isolation.**  The behavior is
exercised as a side-effect of other tests but there is no dedicated test
asserting that all four ETA fields are None after a `done`/`failed`/`cancelled`
transition.

**G6 — Cancellation is cooperative, not prompt.** `cancel()` signals the engine
(`on_cancel()` → bridge cancel) and returns immediately; the engine subprocess
keeps rendering its in-flight segment until it next checks the cancel signal.
I17 makes this *correct* (the dead render can no longer resurrect segment state),
but not *prompt* — wasted compute continues until the subprocess stops. A future
hardening should make `cancel()` (or the chapter-reset path) wait, with a bounded
timeout, for the engine to confirm the task stopped, and add a between-segments
cancel poll in the xtts worker loop (`tts_engines/tts_xtts/plugin/core/xtts_inference.py`)
so an in-flight chapter render aborts within one segment instead of running to
completion.
