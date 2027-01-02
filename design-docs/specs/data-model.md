# Data Model

```
spec_version: 1.42.5
status: active
updated: 2027-01-02
sources:
  - app/domain/chapters/operations.py
  - app/db/segment_alignment.py
  - app/db/state.py
  - app/db/state_jobs.py
  - app/db/state_settings.py
  - app/db/state_performance.py
  - app/db/state_helpers.py
  - app/db/state_job_audio.py
  - app/db/state_job_maintenance.py
  - app/db/__init__.py
  - app/db/characters.py
  - app/db/lexicon.py
  - app/db/chapter_notes.py
  - app/domain/projects/templates.py
  - app/db/insights.py
  - app/utils/text/lexicon.py
  - app/db/segment_gc.py
  - app/db/chapters_cleanup.py
  - app/db/segments.py
  - app/db/queue.py
  - app/db/migrations/steps/queue_force_rerender.py
  - app/db/migrations/steps/queue_kind.py
  - app/storage/transient_sweep.py
  - app/db/performance.py
  - app/domain/chapters/timing.py
  - app/domain/chapters/timing_generator.py
  - app/domain/projects/models.py
  - app/domain/projects/migration.py
  - app/domain/voices/migration.py
  - app/db/migration.py
  - app/db/migrations/runner.py
```

> **TL;DR:** Studio 2.0 uses two complementary stores — volatile in-memory state.json for live job state and settings, and durable SQLite for project/chapter/queue history — with disk artifact state as the ultimate source of truth.

## Changelog

| Version | Date       | Change             |
|---------|------------|--------------------|
| 1.42.5 | 2027-01-02 | **Cast saves (#810).** Joining painted words judges each pair of rows once. Casting Call removes the characters it made only when the save did not commit. Any route that finds the chapter lock held answers 409. |
| 1.42.4 | 2027-01-02 | **A cast save is one transaction, and a plugin write never leaves a stale basis (#810).** `save_script_assignments` commits all of its splits, paints and joins once, under one `chapter_lock`, with one contiguity check and one `render_epoch` bump; any error rolls back every row. A plugin SDK write that changes a line's speaker clears `speaker_basis`. |
| 1.42.3 | 2027-01-02 | **Only a real speaker choice is stored as `you` (#810); `state.json` holds unanswered interrupted jobs.** A cue edit that repeats the speaker and a plugin SDK write record nothing; an empty `character_id` is stored as NULL; later entries in one batch are judged against earlier ones; a protected automatic entry leaves `performance_data` alone. |
| 1.42.2 | 2027-01-02 | **An unlabelled record write cannot replace a person's choice (#810).** A write that sends `needs_review` without `basis: "you"` counts as automatic, so it leaves a `you` line alone. |
| 1.42.1 | 2027-01-02 | **Joining lines keeps notes and, for a record-only write, audio (#450, #810).** A note on a line that is joined into the one before it moves to the joined line. A range that only records how a line was decided no longer joins rendered lines. |
| 1.42.0 | 2027-01-01 | **Who says each line, shared with Storyteller Stage (#810).** `speaker_basis` and `needs_review` on `chapter_segments`, additive columns that existed unread since 1.11.0, are now written and read (`app/domain/chapters/speaker_record.py`). No migration: existing rows read as an empty basis that needs no review. See Speaker record. |
| 1.41.0 | 2027-01-01 | **`chapter_notes` table (#450).** Listening notes, one row per note: the chapter, the line (`segment_id`), the time in the chapter audio (`position_seconds`, null when none was loaded), the text, and the job that renders the line again once one was asked for. Additive: `init_db` creates it with `CREATE TABLE IF NOT EXISTS` on every boot, so a fresh database and an existing one both have it and no runner version is added (the shipped demo library stays at the versions it records). The notes payload carries `version: 1`. Deleting a chapter or a book deletes its notes. |
| 1.40.0 | 2027-01-01 | **`lexicon` entries for a series or every book (#428).** Two additive nullable columns, `scope` (`book` \| `series` \| `global`; null reads as `book`) and `series` (the series name a series entry belongs to). `get_lexicon(project_id)` now returns what a render substitutes: the book's entries, its series' and the global ones, one per word with the most specific scope winning. `list_lexicon(project_id)` returns all of them with `active`. Every render path already reads `get_lexicon`, so precedence is decided in one place. The unused `app/domain/text/pronunciation.py` stub is removed. |
| 1.39.0 | 2027-01-01 | **Book templates (#446).** New section: one versioned JSON file per template in the templates folder, holding chapter titles, book-wide cast and settings, never text or audio. No database change. |
| 1.38.0 | 2026-12-29 | **Stored text is LF only, and drifted rows are realigned before an edit.** A save with Windows line endings left them on the segment rows, so a later line edit cut the chapter text in the wrong place. Saves now normalize line endings for the chapter and its rows, and an edit, split, range paint or compaction on a chapter whose rows differ only in whitespace repairs it first, converting the chosen positions; any difference in words is refused with 409. No schema change. |
| 1.37.2 | 2026-12-29 | Corrections: orphan cleanup deletes only tombstoned files, single-chapter export has no timing file, a forced update may change one finished status to another, and what a restore does without a timing file. |
| 1.37.1  | 2026-12-29 | **A range assignment takes blank edges (#699).** When what is left before or after the painted words is only spaces, the range covers it too, so a split never leaves a line of only spaces. A blank remainder with a line break stays on its own, because it ends a paragraph. After a range paint, the painted rows merge with same-voice neighbours in the same sentence, because one row is one recording. Rows stay apart at a sentence end or line break, when `performance_data` differs, and when the joined text would pass the engine's chunk limit. The merge keeps offsets, `text_hash` and contiguity, tombstones the old audio and bumps `render_epoch`. |
| 1.37.0  | 2026-12-27 | **`processing_queue.kind`: migration registry entry version 5, `processing_queue_kind` (#337).** A queue row stores what its job does. Purely additive: existing rows get the kind the queue already showed for them (read from `engine`), and `engine` and every other value stay as they were. `upsert_queue_row(..., kind=)` writes it, deriving it from `engine` when the caller names none. `demo/demo.zip` holds a database already at version 5. |
| 1.36.1 | 2026-12-27 | Corrections: terminal reset exception, segment statuses, code-point offsets, render-block resync, orphan cleanup, peaks sidecar, restore route. |
| 1.36.0  | 2026-12-25 | **v1 upgrade fixes from the 2.0 fresh-install test (#343).** Voices: `run_voice_layout_migration()` (`app/core/boot.py`) runs `migrate_voices_to_v2()` in `startup_event()` before `migrate_voice_profiles()` and the project layout move, so v1 flat voice folders move at startup instead of on the first voices-list call. Plain `<voice>` folders migrate before `<voice> - <variant>` ones; a plain folder takes its `profile.json` `variant_name` as the variant (falling back to `Default` when it is missing, unsafe, contains ` - `, or is already claimed by a flat `<voice> - <variant>` folder or an existing subfolder, compared without case). The first folder migrated into a voice sets its `default_variant` and later ones never move it, so a bare v1 `<voice>` reference keeps rendering with the plain folder's files. A migrated `profile.json` with no `engine` gets `xtts` (`_LEGACY_ENGINE_ID_FALLBACK`; v1 had only XTTS); a recorded engine is kept. Speakers: `migrate_voice_profiles()` reads a v2 voice with no `Default` variant through its recorded default variant, and repoints `speakers.default_profile_name` to the speaker name only when the current value resolves to no profile (v1's `Male_1`); a valid variant choice is kept. Projects: during a v1 project's layout move (only then), `canonicalize_v1_voice_references()` rewrites `speaker_profile_name` on the project, its chapters, characters and segments to the name the voice list shows (`Default` variant: the voice name; otherwise `<voice> - <variant>`) when the reference resolves to an existing voice folder, then `clear_v1_copied_line_voices()` clears a segment's voice when the segment has a character and both resolve to the same folder (v1 copied the character's voice onto every line, which 2.0 counts as a one-line override); unresolvable references are left. Runner: the pre-migration backup is skipped when no table other than `schema_migrations` has a row (`database_holds_rows()`), so a brand-new install makes no backup. Tests: `tests/db/test_storage_normalization.py`, `tests/core/test_project_layout_migration.py`, `tests/db/test_migration_runner.py` (R1 revert-checked). |
| 1.35.0  | 2026-12-24 | **state.json: progress ticks are written on a debounce, writes are fsynced; segment status values are checked; the orphan cleanup spares files a line still uses (#529, #531).** (1) #529: a job update that changes only progress fields (`PROGRESS_ONLY_JOB_FIELDS` in `app/db/state_job_guards.py`: progress, ETA, active segment and render-group counters, `updated_at`) is adopted in the in-memory cache at once and reaches disk after `STATE_FLUSH_DELAY_SECONDS` (0.5 s, one daemon timer started on the first deferred write, never at import) or with the next write that is not progress-only, whichever is first; `flush_state()` also runs at exit. A crash can lose only those progress fields of the last half second, which startup recovery resets anyway. A job update copies only its own job record, not the whole state. If the file changes on disk while a deferred write is pending (an external write or a `STATE_FILE` switch), the file wins. (2) #531: `_atomic_write_text` writes a uniquely named temp file in the same folder, fsyncs it and renames it into place; an empty `state.json` is still replaced with defaults but now logs a warning. (3) #531: `PUT /api/segments/{id}` and `POST /api/segments/bulk-update` answer 400 for an `audio_status` outside `unprocessed`, `processing`, `done`, `failed`, `cancelled`, `error` (`SEGMENT_AUDIO_STATUSES`, the set `bulk-status` already used). (4) #531: `cleanup_orphaned_segments` (called by the XTTS handler) keeps a file any row names as its `audio_file_path`, not only files named after a segment id, and leaves a tombstoned file to `segment_gc`. (5) #531: `POST /api/chapters/{id}/sync-segments` is removed; it had no caller and resynced lines without saving the text or taking the chapter lock. Tests: `tests/db/test_state_json_update_cost.py`, `tests/db/test_db_segments_cleanup.py`, `tests/api/test_api_chapters.py` (R1 revert-checked). |
| 1.34.0  | 2026-12-24 | **Deleting a character marks its chapters stale; render history reads per engine (#574, #609).** (1) #574: `delete_character` resets the character's lines (as before) and marks every chapter those lines were in stale the way a voice change does (#527): `text_last_modified` moves to now and `audio_status` becomes `unprocessed`; the chapter file and its render time stay until a re-render replaces it. (2) #609: `get_render_history` takes optional `engine`, `tts_models` and `include_null_model` filters, applied in SQL before the `limit`, so an engine's newest rows are read from its own history rather than from the newest rows of every engine. Called with no filter it returns the newest rows of every engine, as before. |
| 1.33.0  | 2026-12-24 | **`processing_queue.force_rerender`: migration registry entry version 4, `processing_queue_force_rerender` (#515).** The queue row records whether its job was a forced re-render (`INTEGER NOT NULL DEFAULT 0`). `add_to_queue(..., force_rerender=)` writes it at enqueue (`POST /processing_queue` passes the form flag); `upsert_queue_row(..., force_rerender=None)` keeps what the row already records unless a value is given. `get_queue()` returns it as a bool and the cancelled row's stop count reads it from the row, so a forced render cancelled long ago still counts only the lines it rewrote; the job-state lookup (`_forced_rerender_job_ids`, newest 50 finished jobs only) is gone. Migration 4 is additive: `ALTER TABLE ... ADD COLUMN` when the column is missing, so every row from before it reads `0` (not forced), which is the count those rows showed before; a no-op on a fresh database, whose `init_db` table already has the column. Runs after migration 3, so a legacy NOT NULL table rebuilt by 3 gains the column too. Tests: `tests/db/test_migration_004_queue_force_rerender.py`, `tests/db/test_queue_cancel_stop_point.py`, `tests/api/test_queue_get_during_enqueue.py` (R1 revert-checked). |
| 1.32.0  | 2026-12-23 | **Stale chapter audio is kept and shown stale; the write-back guard compares the voice a line renders with; reads keep finished lines when the folder cannot be seen (#523, #526, #527, #528).** (1) #523: `write_back_segment_audio_guarded` and the fingerprint compare the effective voice, `COALESCE(segment.speaker_profile_name, character.speaker_profile_name)` (`guard_profile_name`), so a line voiced through its character is no longer rejected as stale, and a character voice change mid-render is. (2) #526: `get_chapter_segments` heals `done` rows with missing files only when the chapter folder exists and the segments folder could be listed; a missing chapter folder or an unreadable segments folder leaves the rows alone. (3) #527, #528: chapter audio goes stale instead of being deleted. A voice change (`save_script_assignments`) or a line edit (`update_segment`) moves `chapters.text_last_modified` and sets a `done` chapter to `unprocessed`, keeping `audio_file_path`, `audio_generated_at` and the chapter file. `chapters.audio_generated_at` is the time the current chapter file was stitched: segment writes no longer touch it and `add_to_queue` no longer clears it. A chapter is stale when `text_last_modified > audio_generated_at`. The chapter list's reconcile does not flip a stale chapter back to `done`. `POST /api/projects/{id}/assemble` answers 409 `{error, stale_chapters}` for stale chapters unless the form sends `allow_stale=true`. Tests: `tests/db/test_writeback_fingerprint_guard.py`, `tests/db/test_segments_read_keeps_state_without_folder.py`, `tests/api/test_stale_chapter_audio.py`, `tests/db/test_chapters_ops.py` (revert-checked). |
| 1.31.0  | 2026-12-23 | **`Job.kind` is the job kind; `engine` is the engine (#337).** The `kind` vocabulary is now `synthesis` \| `mixed` \| `assembly` \| `voice_build` \| `voice_test` \| `voice_ab_test` \| `api_synthesis` (`generic` dropped: nothing wrote it). The voice test, voice build, A/B test and assembly routes write `kind` explicitly; a gateway stub row writes the real engine id and `kind: "api_synthesis"`. A `state.json` job without a stored `kind` reads one back through `resolve_job_kind` (`app/db/job_kind.py`) on `get_jobs()`; nothing is rewritten on disk. `processing_queue` gains no column: `get_queue()` derives `kind` from the legacy kind value its rows keep in `engine` (`audiobook` is `assembly`). The `kind` column migration is designed in the #337 PR and held for the owner (ask-first). |
| 1.30.0  | 2026-12-23 | **Cap settings notes for #286 and #387 (F1, F5).** `tts_parallel_cap` and `tts_engine_caps`: a stored value is clamped to the hard limit at admission (never rewritten); a value above `MAX_GLOBAL_CONCURRENT_SYNTHESIS` (global) or the engine's manifest ceiling (per engine) is refused with 422 `cap_out_of_range`; a stored `tts_engine_caps` map wins even when empty, so `TTS_ENGINE_CAPS` applies only when the store cannot be read (queue-jobs.md 1.30.0). |
| 1.29.0  | 2026-12-23 | **Rollup lists each character's chapters (#502).** Each `get_character_rollup` row gains `chapters`: the 1-based positions, in Contents order (`sort_order`), of the chapters the character has lines in, ascending, or `[]`. Additive; read-only; no schema change. The Cast stage shows it as "Ch 1 to 9". |
| 1.28.0  | 2026-12-23 | **Range-assignment offsets are code points; one snap parity fixture (#433).** `range_assignments[].start_offset`/`end_offset` on `PUT /api/chapters/{id}/script-view/assignments` count Unicode code points, the Python string indices `_apply_range_assignment` slices. The chapter editor now converts before posting: the book-view selection snaps in UTF-16 then converts (`snapOffsetForServer`), and the word brush converts the source word bounds, both through the shared `frontend/src/utils/codePoints.ts` (`toCodePointOffset`, moved there from the Revise tool). Before, an emoji or CJK extension character earlier in a line shifted the posted offset by one per character, so the backend snapped to the wrong word. With safe text shown and the line's safe text different from its source, the book view offers no range assignment for a selection that starts or ends in that line (the DOM offset indexes the safe text, which has no reliable map back); the word brush keeps mapping words as before. `tests/fixtures/snap_parity.json` (`fixture_version` 1) holds (text, offset, boundary, expected) cases read by both `tests/domain/test_snap_parity_fixture.py` and `frontend/tests/unit/pages/ChapterEditor/snapParity.test.ts`, including U+FEFF, U+0085, U+001C (the documented whitespace-class divergence, as `expected_js`) and astral characters. The snap twins' comments now claim word-level integrity only: a disagreement or a wrong-unit offset can drop a selected word as well as add one. Tests: `ScriptViewRangeOffsets.test.tsx` (revert-checked), the two parity tests. |
| 1.27.0  | 2026-12-22 | **Line edits keep the chapter counts; split offsets are code points (#453, #454).** The `update_segment` text splice now writes `chapters.char_count`, `word_count` and `predicted_audio_length` from `compute_chapter_metrics` of the new canonical text, in the same `chapter_lock` transaction. A split leaves the canonical text unchanged, so its counts stay as they were. The Revise tool then calls the book data `reload()` so the book header and Contents show the new counts. `compute_chapter_metrics` counts the LF-normalised text (`\r\n` to `\n`, as `create_chapter` and `update_chapter` store it), so chapter create and save no longer count the `\r`. `POST /api/segments/{id}/split` takes `offset` in Unicode code points (Python string indices); the Revise tool converts its UTF-16 index with `toCodePointOffset` before sending, so a line with emoji splits where the user pointed. Tests: `tests/api/test_api_segment_split_and_performance.py` (counts test revert-checked; the emoji split test pins the unchanged server contract), `ReviseTool.test.tsx` (emoji tests revert-checked). |
| 1.26.0  | 2026-12-21 | **Per-book character rollup (#431).** `get_character_rollup(project_id)` in `app/db/characters.py`, served at `GET /api/projects/{project_id}/characters/rollup`: for each character, `line_count`, `word_count` (whitespace-split words of `text_content`) and `overridden_line_count` (lines carrying their own `speaker_profile_name`) across every chapter in the project, a `voice_source` following the render cascade (a line's own voice, then the character's, then its chapter's `speaker_profile_name`, then `projects.speaker_profile_name`, then the default): `character`, `chapter`, `book`, `default`, or `mixed` when its lines resolve to different levels in different chapters, and a `narrator` entry for lines with no character. Read-only; no schema change. |
| 1.25.0  | 2026-12-21 | **`tts_api_key` is generated (#270):** `tts_api_key` is set only by Studio (generated on enabling, replaced by Regenerate). An install with a stored key and no stored `tts_api_enabled` normalizes to enabled. |
| 1.24.0  | 2026-12-19 | **Segment edits keep INV-1; write-back also guards the cue; speaker create never adopts by name.** (1) `update_segment` with `text_content`, on a row that has offsets, splices the chapter's canonical `chapters.text_content`, sets the row's `end_offset` and `text_hash`, shifts later segments by the length change, asserts contiguity and bumps `render_epoch`, all under `chapter_lock`. Rows without offsets keep the plain write. `POST /api/segments/{id}/split` answers 409 instead of 500 on a `ContiguityViolation`. (2) `write_back_segment_audio_guarded` also compares `performance_data` (decoded) against the fingerprint captured at submission, so a cue or stage-direction change mid-render discards the result. (3) `POST /api/speakers` no longer adopts an existing same-named profile folder unless its `profile.json` already names the speaker or the caller sends `adopt_unassigned=true` (the Voices page attach flow); otherwise it picks the next free `{name}_{n}`. Tests: `tests/api/test_api_segment_split_and_performance.py`, `tests/db/test_writeback_fingerprint_guard.py`, `tests/engines/test_speaker_manager.py` (revert-checked). |
| 1.23.0  | 2026-12-15 | **Data safety: old chapter audio survives a re-render, removed-segment files are reclaimed, transient outputs expire (#327, P2-5, P2-11).** (1) `add_to_queue` no longer deletes the chapter's finished audio (`chapter.wav`/`.mp3`/`.m4a`) at enqueue. When a whole chapter task completes, `_dispatch` calls `chapters_cleanup.remove_superseded_chapter_audio`, which first checks the new output (non-empty regular file in the chapter folder written after the dispatch began; a file that predates it is the old audio and never counts) and then deletes only chapter-level audio older than the dispatch start. Never called per segment. A failed or cancelled render leaves the old audio available; the chapter returns to `done` on the next refresh, when `reconcile_project_audio` re-adopts the kept file (pinned by a test). (2) `POST /processing_queue` rolls back the queue row (and any job entry) when it answers 400 after enqueueing. (3) `sync_chapter_segments` writes a `segment_audio_tombstones` row for every removed segment's audio file in the same transaction as the row delete; if the disk delete then fails, `segment_gc` removes the file once the tombstone is past the grace period. GC also clears a tombstone whose file is already gone. A schema without the tombstone table is tolerated. (4) `app/storage/transient_sweep.py` deletes regular files older than 7 days (`TRANSIENT_MAX_AGE_SECONDS`) directly inside `TRANSIENT_DIR/api` and in each job folder of `TRANSIENT_DIR/voice-ab-test` (removing an emptied job folder); symlinks, a symlinked `api` or `voice-ab-test` root, and other folders are untouched. It runs from `boot_studio()` only, never at import. Tests: `tests/orchestration/test_chapter_requeue_keeps_old_audio.py`, `tests/db/test_removed_segment_tombstones.py`, `tests/core/test_transient_sweep.py`, `tests/api/test_api_generation.py` (R1 revert-checked). |
| 1.22.1  | 2026-12-14 | `lan_binding_enabled` row corrected: it does not change the bind; it lets other machines make writes (see `security.md` LAN Binding Protection). Settable through `POST /api/settings` and the Settings LAN Access switch (#382). |
| 1.22.0  | 2026-12-08 | **`tts_parallel_cap` can be cleared (#289).** The `tts_parallel_cap` row now says a `null` in `POST /api/settings` removes the stored number, returning to automatic (`queue-jobs.md` §7.3d). |
| 1.21.0  | 2026-12-09 | **v1 project layout migration and state.json import (#357).** `run_project_layout_migration()` (`app/core/boot.py`) runs in the startup handler after the schema migrations and before task recovery, so the server accepts requests once it finishes. It logs how many projects need work before it starts and how many finished. A project is pending, and migrated, only when its `project.json` is readable and below version 2, or when it has no manifest and the legacy `audio/` or `text/` folders exist; a project with neither is neither counted nor warned about; an unreadable manifest is left byte for byte and the project is skipped with a warning. A failure in one project is logged and does not stop the others, and migrated projects are skipped on later boots. Files move from the flat `audio/` and `text/` folders into `chapters/<id>/`: within one device by hard link then unlink (refuses to overwrite, so an interrupted run leaves two names for one file and a re-run finishes it); across devices by a copy to a uniquely named temp file that is compared with the source and renamed into place before the source is removed. A destination that already holds different data keeps the source in place. The old `audio/` and `text/` folders are removed only when empty, and any files left in them are named in one warning per project (first 20). A moved chapter audio file updates `chapters.audio_file_path` (v1 stored `<chapter_id>.wav`; the row becomes `chapter.wav` and stays `done`). Segment rows are read raw and relinked only when they still name a legacy file (`chunk_<segment_id>.wav`, or `seg_<segment_id>.wav` from v1.3 to v1.7), so an invalidated segment stays unprocessed. `migrate_state_json_to_db` finds the state file through `get_state_file()`, keeps v1's `xtts_cps` speed calibration (written as the engine's cps setting before the old blob is dropped), imports any legacy render history without duplicating samples already present, and rewrites the cleaned state under the state lock so jobs committed meanwhile are kept. |
| 1.20.0  | 2026-10-03 | **`tts_parallel_cap` is unset by default (#285).** The store no longer seeds it; unset means automatic, `min(2, safe max)` resolved at read time and never written (precedence settings, then `TTS_PARALLEL_CAP`, then automatic), and an unreadable stored value counts as unset. The `tts_parallel_cap` and `tts_engine_caps` rows now say a raise is refused only above the hard limit (`queue-jobs.md` §7.3d) and that between the safe maximum and the hard limit it saves. |
| 1.19.0  | 2026-10-03 | **Settings notes for the parallel-cap safe maximum (#251).** The `tts_parallel_cap` and `tts_engine_caps` rows now say the API refuses a raise above the safe maximum (`queue-jobs.md` §7.3d) and that a stored value above it is not rewritten; a non-numeric or non-finite value is refused with 422 `invalid_cap`, and a per-engine `null` clears that override (dropped before saving; an emptied map falls back to `TTS_ENGINE_CAPS`). Drive-by correction: the `tts_parallel_cap` default is `2` (it has been since queue-jobs 1.11.5), not `1`. |
| 1.18.0  | 2026-10-03 | **`processing_queue` NOT NULL rebuild moves onto the migration runner: registry entry version 3, `processing_queue_nullable_ids` (#245).** The rebuild that drops NOT NULL on `project_id`/`chapter_id` (so system tasks with no project or chapter can be queued) used to run inside `init_db()` behind a swallowing `except Exception`. It is now `app/db/migrations/steps/queue_nullable_ids.py`, run by `run_migrations()` like any other step: one transaction, rolled back and raised as `MigrationError` on failure instead of being logged and skipped. Behavior on existing databases is unchanged (same rebuilt table, rows copied, missing legacy columns defaulted, `idx_processing_queue_chapter_status` restored); it is a no-op where `project_id` is already nullable, which is every fresh database. `init_db()` no longer performs the rebuild, so a legacy database is only fixed once the runner has run (always the case through `startup_event()`/`boot_studio()`). |
| 1.17.0  | 2026-10-03 | **Migrations are explicitly one-way; the unused `down` field is removed (#263).** `Migration` no longer has a `down` field. The runner never invoked it, so it read like a rollback capability that did not exist; declaring `down=` now raises `TypeError`. Real rollback is deferred until a migration actually needs it. Documented in the Migration section: migration 2 (`segment_render_block_collapse`) is destructive and one-shot, and restoring the pre-migration `<db>.backup-<unix-ts>` is the only supported recovery for it (which also discards anything committed after the migration ran). |
| 1.16.0  | 2026-09-03 | **The resync preview now aligns at render-block grain, matching the commit path (#232 follow-up).** `get_resync_preview()` (`app/domain/chapters/operations.py`) called `align_segments` while `sync_chapter_segments` had moved to `align_render_blocks` (Task 005c), so preview and save disagreed on every multi-sentence row: `align_segments`' position-anchored first pass compares a whole render-block row against one fresh sentence and can never match, so each such row was reported unmatched. Reproduced directly — one unchanged two-sentence render block carrying a character assignment yielded `is_destructive: True` with the character named as at risk, while the real sync returned `RowOutcome(kind='unchanged')` and lost nothing. The editor therefore warned of a destructive resync on a chapter where nothing had changed, which is the same contradictory UI the RC-1 fix removed. The preview now uses `align_render_blocks` and derives its counts from `RowOutcome`: a `deleted` outcome on a row carrying `character_id` is the only assignment loss, and a `split` keeps the original id on one piece so its assignment travels with it. `total_segments_after` is now the surviving row count plus the rows `sync_chapter_segments` will actually create for leftover sentences (new helper `_count_new_rows`, mirroring that function's chunk-limit grouping and its virgin-import exemption) rather than a raw sentence count. `is_destructive` remains keyed purely to actual assignment loss. One pre-existing test asserted `total_segments_after == 2` for a fragment-run case where the sync has always produced 4 rows; it was pinning the sentence-grain preview's own answer, and now measures the sync instead of hard-coding a number. |
| 1.15.0  | 2026-08-31 | **Destructive collapse migration lands: migration registry entry version 2, `segment_render_block_collapse` (#232 Task 005).** Every chapter's sentence-grain `chapter_segments` rows collapse into render-block-grain rows in place: a contiguous run of rows sharing one non-null `audio_file_path` collapses into its leader row (id, filename preserved verbatim — zero renames); never-rendered rows group by the live `build_chunk_groups` decision instead. `start_offset`/`end_offset` are populated for every surviving row via sequential (never global) location against `chapters.text_content`, and `ux_seg_start`/`ux_seg_end` (unique per `chapter_id`) plus a new partial unique index `ux_seg_audio_file ON chapter_segments(chapter_id, audio_file_path) WHERE audio_file_path IS NOT NULL` are added once every chapter's rows pass the non-overlap/contiguity assertion (INV-1). **Known, accepted gap, not fixed by this version:** the task's own spec also calls for a `CHECK (end_offset > start_offset)` table constraint; SQLite has never supported adding a table-level CHECK to an existing table via `ALTER TABLE` (only a full table rebuild does), so this version does NOT add it — INV-1's one-time migration-time assertion is the only enforcement of that property today. Also flagged, not resolved: `ux_seg_audio_file` is only durably compatible with the live write path once Task 005b (grouping new rows into render-blocks at creation time) ships — until then, an ordinary multi-sentence render on a chapter re-synced after this migration writes the same filename to more than one row and violates this index (confirmed empirically against this session's own test suite, not just theorized). `sync_chapter_segments` is NOT yet wired to Task 002's `align_render_blocks`/Task 004's `chapter_lock` in this version — see the Task 005 report for why that wiring was flagged back rather than built here. |
| 1.14.0  | 2026-08-31 | **First additive schema migration lands: migration registry entry version 1, `segment_render_block_foundations` (#232 Task 001).** `chapter_segments` gains three nullable columns: `start_offset`, `end_offset` (INTEGER, populated by the future destructive collapse migration — Task 005 — not by this one), and `text_hash` (TEXT, backfilled for every existing row by this migration via `app/db/segments.py::segment_text_hash()`, `sha256(text_content.strip())`, so no row is ever NULL from the moment this migration completes). `chapters` gains `render_epoch` (`INTEGER NOT NULL DEFAULT 0`), a coarse per-chapter "something structurally changed" counter for future cache-invalidation use — not load-bearing for correctness. Two new tables: `chapter_locks` (`chapter_id` PK, `held_by`, `acquired_at` — observability only, not the serialization mechanism; SQLite's own writer lock does that) and `segment_audio_tombstones` (`filename`, `chapter_id`, `created_at`, composite PK — GC only ever deletes a committed tombstone past its grace period, never on inference). No `ux_seg_start`/`ux_seg_end` unique index yet: `start_offset`/`end_offset` are still NULL for existing rows, so the non-overlap invariant can't be meaningfully asserted until Task 005 populates real values. |
| 1.13.2  | 2026-08-31 | **Schema migrations now run synchronously before startup recovery (#247, prerequisite for #232).** `run_schema_migrations()` (extracted from `boot_studio()`) is now called directly from `startup_event()` (`app/api/web.py`) immediately after `init_db()`, before the recovery-context snapshot, DB reconciliation, and `run_startup_recovery()`. Previously `boot_studio()` — which runs migrations — was dispatched to a background daemon thread *after* recovery had already resubmitted interrupted jobs and the web server had started serving chapter/segment routes, so a schema migration reshaping segment state could run concurrently with real traffic and with jobs referencing pre-migration segment_ids. `boot_studio()` still calls `run_schema_migrations()` itself (now a cheap idempotent no-op when `web.py` already ran it) so other entry points (tests, CLI) that call `boot_studio()` directly are unaffected. |
| 1.13.1  | 2026-08-31 | **`backup_database()` now WAL-safe (#246).** Replaced the raw `shutil.copy2` with `sqlite3.Connection.backup()`, which reads through the live WAL and writes a single consolidated file — the old copy could silently omit a committed write still sitting only in the `<db>-wal` sidecar, producing a backup that opens fine but has quietly rewound past real work. Backups are now written to a `.partial` path and renamed to their final name only on success, so a crash mid-backup can't leave a truncated file mistaken for a complete one. That scratch path is unique per call and removed on failure — the final name has one-second resolution and `boot_studio()`'s `_booted` guard is an unsynchronized flag, so two overlapping migration runs would otherwise collide on one scratch file and all but one would fail on a locked database; and an orphaned `.partial` poisons any later backup landing on the same path. This is the entire rollback plan for #232's destructive migration, so it had to actually be correct before that migration ships. |
| 1.13.0  | 2026-08-28 | **Versioned, transactional schema-migration runner (#233).** New `app/db/migrations/` package: `Migration`/`run_migrations`/`schema_migrations` tracking table, one real transaction per migration with explicit rollback-and-raise on failure, pre-migration DB backup, and a `dry_run` mode. `boot_studio()` now runs this **before** the legacy one-shot data migrations and does NOT swallow its failure — a failed schema migration aborts boot rather than starting on a half-migrated schema, replacing the previous blanket `except Exception` around migration. `registry.py::MIGRATIONS` is empty for now; #232 (chapter_segments redesign) is expected to add the first real entry. The legacy `app/db/migration.py` data migrations are unchanged and still best-effort/swallowed. |
| 1.12.0  | 2026-07-17 | **Chapter timing sidecar (synced-reader plan) + backup `bundle_version`.** New § documenting the self-describing, versioned `<chapter_wav_stem>.timing.json` sibling artifact (`chapter_segment_timing` schema, `version: 1`) written by `app/domain/chapters/timing_generator.py::build_chapter_timing` whenever a chapter WAV finishes stitching, and validated at load time by `app/domain/chapters/timing.py::validate_timing_sidecar`. Served read-only (never lazily recomputed, unlike the peaks sidecar) via `GET /api/projects/{project_id}/chapters/{chapter_id}/timing`. Also documents the new `bundle_version` field (default `1`) added to `ProjectBackupBundleModel` (`app/domain/projects/models.py`) — the model previously had no version field at all — plus the paired `timing_path` backup-bundle chapter-map entry and the new `POST /projects/{project_id}/backups/{filename}/restore` endpoint that can recover a chapter's audio + timing sidecar from a backup even when per-segment WAVs were never archived. |
| 1.11.0  | 2026-07-16 | **W-PERF safe-foundation: additive performance-metadata columns.** `chapter_segments` gets `performance_data`/`speaker_confidence`/`speaker_basis`/`speaker_evidence`/`needs_review`/`review_reasons`/`locked`/`ai_suggested`; `characters` gets the parallel set plus `display_name`/`role`/`character_type`/`aliases`/`source_presence`/`source_profile`/`voice_guidance`. All additive, nullable/defaulted, forward-only migration — existing rows read back with documented defaults, nothing reads these columns yet (no behavior change). No `span_start`/`span_end`/`sentence_index` columns added — `segment_order` remains the ownership unit (see corrected `03-db-schema-changes.md`). AI extraction pipeline and export layer explicitly deferred per 2026-07-10 owner decision. |
| 1.10.1  | 2026-07-10 | **Chapter peaks sidecar density raised 8→60 peaks/sec, `version` 1→2.** Example JSON and version-bump note updated to match `PEAKS_PER_SEC`/`SIDECAR_VERSION` in `app/engines/audio_ops.py`. Fixes visibly "low resolution" waveform at the tape's tightest zoom (3 s window vs. the tape's 180-bar render budget). Existing version-1 sidecars are transparently recomputed on next request via the loader's already-documented staleness check — no migration needed. |
| 1.10.0  | 2026-07-10 | **Chapter peaks sidecar (derived artifact, not a DB/manifest field).** New § documenting the self-describing, versioned `<chapter>.peaks.json` sibling file that lets the global player's tape (`audio-player.md` §5.4) render long chapters without a full browser decode. Computed lazily on first request by the chapter-asset serving route (never at production time — the original orchestrator-chokepoint design was found to miss this app's default-engine render path entirely), staleness detected by comparing the sidecar's `source` stat stamp against the live WAV's current stat. No existing table/manifest changes. |
| 1.9.0   | 2026-07-09 | **`lexicon`: reject case-insensitive duplicate words on add.** `add_lexicon_entry()` now raises `ValueError` (surfaced by `POST /api/projects/{project_id}/lexicon` as a 400 `{"status": "error", "message": ...}`) when the project already has an entry whose `word` matches case-insensitively. Prevents two entries for the same word from silently chaining through `apply_lexicon`'s sequential-substitution pass (e.g. `read`→`red` then `red`→`reed` turning `read` into `reed`). Editing an existing entry's word (`update_lexicon_entry`) is unchanged — this only guards entry creation. |
| 1.8.0   | 2026-07-09 | **Book tab front door: `projects.description`.** Add the optional `description` column to the durable `projects` table (additive migration, same idiom as `series_position`) and document it as part of the canonical schema. `update_project()` round-trips the field with no special-casing (plain string, unlike `series_position`'s null-vs-empty handling); no manifest or legacy v1→v2 migration change is needed (write-once manifest, no legacy source data for a field that didn't exist in v1). |
| 1.7.0   | 2026-07-08 | **Library project usability: `projects.series_position`.** Add the optional `series_position` column to the durable `projects` table and document it as part of the canonical schema. Project create/update flows now round-trip the field, and update requests reject invalid `series_position` values with a structured 400 instead of crashing the handler. |
| 1.6.0   | 2026-07-03 | **W-PAR task 007 — `tts_parallel_cap` / `tts_engine_caps` settings fields.** New `settings` keys documenting the cap-default-1 toggle surfaced as a real Studio setting (see `queue-jobs.md §7.3b`). No storage schema change beyond the two new keys; existing `state.json` files without them fall back to the documented defaults via `_normalize_settings`. Parent/child job shape and validated-artifact completion fields are unchanged by task 007 (confirmed no drift — those were introduced by W-PAR tasks 002/003/005, already documented in prior versions of this spec). |
| 1.5.0   | 2026-07-02 | **`model_load_seconds` is now consumed, not just recorded (W-MIX-LA load-aware ETA).** Doc catch-up for `app/db/performance.py::expected_model_load_seconds(engine, tts_model)`, which reads a trimmed mean of `render_performance_samples.model_load_seconds` (filtered to `>= 1.0`, treating smaller values as warm-reuse noise, and to matching `tts_model` when known) to produce the load term the orchestrator adds to the live chapter ETA during a cold-engine dispatch (`live-events.md` 1.8.0 `pre_load_eta` / `LOADING_MODEL` frames). Returns `None` on no cold-load history — callers must not inject a load term in that case (no-fabrication principle). See render_performance_samples below. |
| 1.4.1   | 2026-06-25 | Clarify render-performance samples are orchestrator-owned and `synthesis_duration_seconds` is synthesis-only (engine-confirmed group time), excluding load windows and inter-group overhead; align the mixed render contract with the single-writer path |
| 1.4.0   | 2026-06-23 | Sharpen source-of-truth invariant to *validated metadata, not raw file existence*; add § Segment audio artifacts & orphan reconciliation (group→filename fan-out, orphan GC keyed on referenced filenames, per-book on-open sweep); see [ADR-0013](../decisions/ADR-0013-segment-orphan-reconciliation.md) |
| 1.3.1   | 2026-06-21 | Correct lexicon application-point docs: xtts/voxtral apply it in per-plugin text-prep handlers, NOT in `SynthesisTask.to_bridge_request()` (api_synthesis path only) |
| 1.3.0   | 2026-06-21 | Add `lexicon` table (per-project pronunciation substitutions); document `apply_lexicon` pre-synthesis application point |
| 1.2.0   | 2026-06-21 | Add `chapter_id` column to `characters` table for chapter-scoped temp characters; document scope rule (NULL=book, set=chapter-temp) and promote semantics |
| 1.1.0   | 2026-06-16 | Clarify `finalizing` is a transient phase coerced to `running` on persist in both `put_job` and `update_job`; not a stored value |
| 1.0.0   | 2026-06-10 | Initial canonical spec |

---

## Overview

Audiobook Studio maintains two tracking stores:

| Store | File | Durability | Purpose |
|-------|------|-----------|---------|
| **state.json** (in-memory) | `state.json` | Volatile — lost on crash | Live job state, settings, event listeners |
| **SQLite** | `audiobook_studio.db` | Durable | Projects, chapters, segments, characters, speakers, queue history, performance samples |

**Source of truth invariant:** **validated artifact metadata** is the canonical source of truth — *not raw file existence*. An on-disk artifact is authoritative only when a durable DB row validates it (e.g. a `chapter_segments.audio_file_path` pointing at it); a file present on disk but referenced by no DB row is an **orphan**, never promoted to "done" on the strength of existing alone. Reconciliation enforces this. `state.json` is volatile and MUST NOT be treated as authoritative after a process restart. See [§ Segment audio artifacts & orphan reconciliation](#segment-audio-artifacts--orphan-reconciliation) and [ADR-0013](../decisions/ADR-0013-segment-orphan-reconciliation.md).

---

## state.json

Managed by `app/db/state.py`, which is a facade over decomposed modules:

- `state_jobs` — job map, status transitions, listener callbacks
- `state_settings` — runtime settings
- `state_performance` — ETA/performance samples
- `state_helpers` — RLock, atomic writes, corruption-resistant persistence

All access is RLock-guarded. Writes are atomic: a uniquely named temp file in the same folder, fsynced, then renamed into place. A job update that changes only progress fields is held in memory and written on a 0.5 s debounce or with the next other write (§ changelog 1.35.0); every other mutation is written before the call returns.

### Top-level shape

```json
{
  "jobs": { ... },
  "settings": { ... },
  "held_recovery": { "version": 1, "jobs": [ ... ] }
}
```

`held_recovery` is present only while interrupted jobs wait for an answer (queue-jobs.md §5.3a).

### jobs

Each key is a job UUID. Values conform to:

| Field | Type | Values |
|-------|------|--------|
| `id` | string | Job UUID |
| `status` | string | `queued` \| `preparing` \| `running` \| `finalizing` \| `done` \| `failed` \| `cancelled` — note: `finalizing` is a transient phase only; both `put_job` and `update_job` coerce it to `running` before persisting, so it is never written to disk |
| `kind` | string | `synthesis` \| `mixed` \| `assembly` \| `voice_build` \| `voice_test` \| `voice_ab_test` \| `api_synthesis`. What the job does (#337). A job stored without one reads it back from a legacy kind value in `engine` (`resolve_job_kind`) |
| `progress` | float | 0.0–1.0, rounded to 2 decimal places |
| `eta_seconds` | number \| null | Estimated seconds remaining |
| `chapter_id` | string \| null | Chapter UUID |
| `project_id` | string \| null | Project UUID |
| `engine` | string \| null | Engine ID. Rows written by the voice and assembly routes still hold a legacy kind value here (`voice_test`, `voice_build`, `voice_ab_test`, `audiobook`); read `kind` for what the job does |
| `created_at` | float | Unix epoch seconds |
| `started_at` | float \| null | Unix epoch seconds |
| `finished_at` | float \| null | Unix epoch seconds |
| `log` | string | Human-readable progress log |
| `error` | string \| null | Error message if `status` = `failed` |

**Invariants:**

- Progress MUST advance monotonically (never decrease for a given job).
- Progress broadcast MUST only fire when the new value advances ≥ 1% over the last broadcast value.
- A job in `done`, `failed`, or `cancelled` status MUST NOT transition to any other status, except the clean-slate reset to `queued` or `preparing` (`queue-jobs.md` §3.5). A forced update may also change one finished status to another, but never back to an active one (`queue-jobs.md` §3.4).

### settings

| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `default_engine` | string | `"xtts"` | Active TTS engine ID |
| `safe_mode` | bool | `true` | Enables extra sanitization guards |
| `tts_api_enabled` | bool | `false` | Enables the external `/api/v1/tts` sub-app |
| `tts_api_key` | string | `""` | Generated when the API is turned on; empty with the API on is refused (no open mode) |
| `tts_api_rate_limit` | integer | `10` | Requests per window |
| `lan_binding_enabled` | bool | `false` | Other machines may make writes (the bind never changes); set from this machine only |
| `api_priority_mode` | string | `"studio_first"` | `studio_first` \| `equal` \| `api_first` |
| `is_paused` | bool | `false` | Pauses the task queue |
| `default_speaker_profile` | string | `""` | Default voice profile name |
| `enabled_plugins` | object | `{}` | Map of engine ID → bool |
| `verified_plugins` | object | `{}` | Map of engine ID → bool |
| `tts_parallel_cap` | integer | (unset) | W-PAR task 007: global per-engine concurrency cap; clamped to each engine's manifest `max_concurrent_workers` at admission time (never raises above it). Unset is automatic: `min(2, safe max)` per engine, resolved at read time and never written. `POST /api/settings` with `tts_parallel_cap: null` clears the stored number back to automatic (the key is removed, queue-jobs.md §7.3d). Raising it is refused by the API only when it exceeds the hard limit (queue-jobs.md §7.3d); between the safe maximum and the hard limit it saves. Above `MAX_GLOBAL_CONCURRENT_SYNTHESIS` it is refused with `cap_out_of_range`. A stored value is clamped to the hard limit at admission (queue-jobs.md §7.3c). A stored whole number of 1 or more is never rewritten; other numbers are coerced to a whole number of at least 1, and an unreadable value is dropped on the next save. |
| `tts_engine_caps` | object | `{}` | W-PAR task 007: map of engine ID → per-engine cap override; takes precedence over `tts_parallel_cap` for that engine. Raising it is refused by the API only when it exceeds the hard limit (queue-jobs.md §7.3d); between the safe maximum and the hard limit it saves. A value above the engine's manifest ceiling is refused with `cap_out_of_range`. A stored value is clamped to the hard limit at admission. The stored map wins even when empty, so `TTS_ENGINE_CAPS` applies only when the store cannot be read. A stored whole number of 1 or more is never rewritten; other numbers are coerced to a whole number of at least 1, and an unreadable value is dropped on the next save. |

Settings MUST be persisted to `state.json` on every mutation. Callers MUST NOT modify the settings dict directly — use the `state_settings` API.

---

## SQLite (audiobook_studio.db)

Managed by `app/db/`. The DB MUST NOT auto-migrate on import — callers invoke `migrate_state_json_to_db()` explicitly via `app/db/__init__.py`.

### projects

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `name` | TEXT | |
| `series` | TEXT | |
| `series_position` | INTEGER | Optional series index used for sorting and display; NULL when unset |
| `author` | TEXT | |
| `speaker_profile_name` | TEXT | Default voice for the project |
| `cover_image_path` | TEXT | Relative path to cover image |
| `description` | TEXT | Optional book description/synopsis shown on the Book tab; NULL when unset |
| `created_at` | REAL | Unix epoch seconds |
| `updated_at` | REAL | Unix epoch seconds |

### chapters

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `project_id` | TEXT FK | → projects.id |
| `title` | TEXT | |
| `text_content` | TEXT | |
| `speaker_profile_name` | TEXT | Overrides project default if set |
| `sort_order` | INTEGER | Display/processing order |
| `audio_status` | TEXT | `unprocessed` \| `processing` \| `done` \| `failed` |
| `audio_file_path` | TEXT | |
| `audio_generated_at` | REAL | Unix epoch seconds; when the current chapter file was stitched. Segment writes and enqueue never move it |
| `audio_length_seconds` | REAL | |
| `text_last_modified` | REAL | Unix epoch seconds; moved by text edits and voice changes. `text_last_modified > audio_generated_at` means the kept chapter audio is stale |
| `predicted_audio_length` | REAL | |
| `char_count` | INTEGER | Kept in step with `text_content` by chapter text saves and line text edits |
| `word_count` | INTEGER | Same as `char_count` |

### chapter_segments

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `chapter_id` | TEXT FK | → chapters.id |
| `segment_order` | INTEGER | Order within chapter |
| `text_content` | TEXT | Raw text |
| `sanitized_text` | TEXT | Sanitized for TTS |
| `character_id` | TEXT FK nullable | → characters.id |
| `speaker_profile_name` | TEXT | Resolved speaker for this segment |
| `audio_file_path` | TEXT | Bare filename (no path) of the segment's rendered audio under `chapters/<id>/segments/`; NULL until rendered. See § below. |
| `audio_status` | TEXT | `unprocessed` \| `processing` \| `done` \| `failed` \| `cancelled` \| `error` |
| `audio_generated_at` | REAL | Unix epoch seconds |
| `performance_data` | TEXT (JSON) | W-PERF: sparse performance-script annotation blob, nullable; validated shape defined in `app/domain/chapters/performance_schema.py`. NULL on most rows and unread by any code path yet. |
| `speaker_confidence` | REAL | W-PERF: 0.0–1.0 AI speaker-assignment confidence; NULL = human-assigned. Unread by any code path yet. |
| `speaker_basis` | TEXT | How the speaker was decided: `you`, `text`, `ai`, `pronoun`, or NULL (nobody knows). The API calls it `basis`. See Speaker record. |
| `speaker_evidence` | TEXT (JSON) | W-PERF: array of evidence quotes from AI extraction, nullable. Unread by any code path yet. |
| `needs_review` | INTEGER | 1 while a spoken line has no speaker and was sent or found as unresolved, else 0. See Speaker record. |
| `review_reasons` | TEXT (JSON) | W-PERF: array of reason strings, nullable. Unread by any code path yet. |
| `locked` | INTEGER | W-PERF: boolean, default 0 — human has confirmed, AI must not overwrite. Unread by any code path yet. |
| `ai_suggested` | INTEGER | W-PERF: boolean, default 0 — row was AI-seeded, not yet confirmed. Unread by any code path yet. |
| `start_offset` | INTEGER | #232 Task 005: Unicode code-point offset into `chapters.text_content` where this row's text begins. Populated for every row by migration version 2 (`ux_seg_start` unique per `chapter_id`); NULL only on a schema between migration 1 and 2. |
| `end_offset` | INTEGER | #232 Task 005: Unicode code-point offset where this row's text ends (exclusive). Same population/uniqueness story as `start_offset` (`ux_seg_end`). No DB-level `end_offset > start_offset` CHECK yet — see the 1.15.0 changelog row for why. |
| `text_hash` | TEXT | #232 Task 001/005: `segment_text_hash(text_content)` (`sha256(text_content.strip())`), the write-back fingerprint guard's (Task 003) comparison key. Never NULL from migration 1 onward. |

#### Speaker record (#810)

`PUT /api/chapters/{id}/script-view/assignments` takes optional `basis` (`you`, `text`, `ai`, `pronoun`, and `empty`, `""` or null for nobody knows) and `needs_review` on each assignment and range assignment; `script-view` returns both on every span (`basis` is `""` when empty). An unknown value, or `needs_review: true` with a character, a voice or `basis: "you"`, is refused (422) before anything is written.

- An entry that sends neither field is a person's choice: naming or changing a speaker stores `you`, taking the speaker away stores nothing, and either clears `needs_review`. A cue edit that repeats the line's speaker keeps the record. `PUT /api/segments/{id}` and `POST /api/segments/bulk-update` follow the same rule. A plugin SDK write (`StudioPluginContext.update_segment`) is not a person: one that changes a line's speaker clears the basis (NULL), and one that does not leaves it. An empty `character_id` is stored as NULL.
- A line with no speaker needs review when `needs_review` is sent true, or when `basis` `empty`, `pronoun` or `ai` is sent without `needs_review`. A line with a speaker, or one the audiobook does not read, never does.
- A write that sends either field without `basis: "you"`, or sends `needs_review: true`, is automatic and MUST NOT change a line whose basis is `you`: that line keeps its speaker, record and `performance_data`. A range that touches such a line is skipped whole. Entries in one request are judged in order, each against the result of the ones before it.
- A change to the record alone MUST NOT drop audio. A range that only records and covers rendered text is applied to the whole rows instead of splitting them, and never joins a rendered row to its neighbour.
- A chapter whose lock row is held answers 409 ("This chapter is busy with another change. Try again in a moment.") on the script-view save, compact, Casting Call accept, segment edit and split routes; nothing is written.
- Splitting a line, by hand or by a text edit, copies the record to both halves; quotation-free words left beside a quotation that was given a speaker stop needing review. A row whose text is edited keeps its record; new text starts empty. Rows with different `needs_review` are never merged, and a merged row is `you` if either half was. Deleting a character clears the record of its lines.

#### Rows and chapter text stay in step

`create_chapter`, `update_chapter`, `sync_chapter_segments` and `update_segment` turn `\r\n` and lone `\r` into `\n` before writing, in both `chapters.text_content` and the rows. `text_revision` is computed on the same form.

A line edit, a split, a range assignment and a compaction work by position, so each first compares every row's `text_content` with the chapter text at its offsets (`app/db/segment_realign.py`). When they differ, only whitespace and line endings are repaired: every row keeps its id, voice, `performance_data` and audio, takes the chapter's whitespace and gets a new `text_hash`. If the words differ anywhere, neither side is trusted: nothing changes and the route answers 409 with "This line no longer matches the chapter text. Open Write, check the text and save it, then try again." A text save is what resyncs rows to new words.

**Positions are counted in the text the client saw, before the repair.** A split offset and both ends of a range are converted by counting the non-space characters before the position in the row's old text and finding the same place in the new text: before the next word if it pointed at one, otherwise right after the last word. A line edit keeps the realigned row's leading and trailing space wherever the edit left the old one as it was.

There is no migration or startup repair: a chapter with drifted whitespace is repaired by its next save or edit. A plain resync may leave an unchanged row without whitespace that was added after it; the next edit realigns it.

#### Segment audio artifacts & orphan reconciliation

**Pre-#232-Task-005 / not-yet-resynced-post-collapse rows:** rendering groups consecutive compatible segments into a **render group** and synthesizes **one** WAV per group, written to `projects/<project_id>/chapters/<chapter_id>/segments/` and named `<batch_timestamp_ns>_<leader_segment_order_index>.wav`. On success that single filename is written as the `audio_file_path` of **every** member segment of the group (the **group→filename fan-out**): many `chapter_segments` rows share one bare filename.

**Post-Task-005 collapsed rows:** one row = one file, enforced by `ux_seg_audio_file` (see the 1.15.0 changelog row). A chapter's rows are in this state after the collapse migration runs. `sync_chapter_segments` aligns edited text at render-block grain (`align_render_blocks`): sentences added to a chapter that already has rows are grouped into new rows with `build_chunk_groups`, while a chapter's first import gets one row per sentence.

Consequences and rules:

- **DB is the source of truth, not the disk.** A segment file is "live" only while at least one row references its basename. Reset paths (text re-segmentation, `update_segments_status_bulk('unprocessed')`, reassignment) NULL `audio_file_path` on rows; because the deletion helper (`cleanup_chapter_audio_files`) matches a segment file either by exact name (`explicit_files`) or by the `{segment_id}.*` prefix — and group files are named `<ts>_<index>`, never `{segment_id}` — a reset that does not pass `explicit_files` strands the group WAVs as **orphans** (on disk, referenced by no row).
- **Orphans are garbage-collected, never adopted.** `app/db/segment_gc.py::reconcile_orphan_segment_files_for_project(project_id)` deletes a file in a chapter's `segments/` dir only when its basename is not in the keep-set `{audio_file_path basenames of that chapter's rows}` and it has a tombstone past the grace period. An unreferenced file with no tombstone is counted and left alone. It is keyed on **referenced filenames** (NOT on `file.stem` as a segment id — that would delete valid shared group files; `cleanup_orphaned_segments` likewise keeps any file a row references, and skips tombstoned files). It skips chapters with an active render (`_chapter_has_active_generation`) and never touches chapter-root outputs (`chapter.wav`/`.m4a`).
- **Removed segments are tombstoned.** `sync_chapter_segments` writes a tombstone for each removed row's audio file in the same transaction as the delete, so a failed disk delete is reclaimed by a later GC run once the tombstone is past `GC_TOMBSTONE_GRACE_PERIOD_SECONDS`. A tombstone whose file no longer exists is cleared by the same pass.
- **Chapter-level audio outlives a re-queue.** Queueing a chapter again keeps its finished `chapter.*` audio; it is removed only when the new whole-chapter render completes (`chapters_cleanup.remove_superseded_chapter_audio`), and only files older than that render.
- **Transient outputs expire.** `TRANSIENT_DIR/api` and `TRANSIENT_DIR/voice-ab-test` files older than 7 days are deleted at boot (`app/storage/transient_sweep.py`).
- **The GC runs per-book, on book open** (`GET /api/projects/{id}` schedules it via FastAPI `BackgroundTasks`), **not library-wide at boot.** Rationale and the boot-vs-on-open decision: [ADR-0013](../decisions/ADR-0013-segment-orphan-reconciliation.md).

### processing_queue

Records every job that has ever been submitted. This is the durable history; live status lives in `state.json`.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | Job UUID |
| `project_id` | TEXT FK nullable | → projects.id |
| `chapter_id` | TEXT FK nullable | → chapters.id |
| `segment_ids` | TEXT | JSON array of segment UUIDs, or NULL |
| `split_part` | INTEGER | Default 0; chunk index for split jobs |
| `status` | TEXT | `queued` \| `preparing` \| `running` \| `finalizing` \| `done` \| `failed` \| `cancelled` — note: `finalizing` is listed for completeness but is coerced to `running` in the state layer before any DB sync, so it will not appear in durable rows |
| `created_at` | REAL | Unix epoch seconds |
| `started_at` | REAL | Unix epoch seconds |
| `completed_at` | REAL | Unix epoch seconds |
| `error` | TEXT | Error message if failed |
| `custom_title` | TEXT | Display title override |
| `engine` | TEXT | Engine ID used, or a legacy kind value (`voice_test`, `voice_build`, `voice_ab_test`, `audiobook`, `api_synthesis`). Read `kind` for what the job does |
| `force_rerender` | INTEGER NOT NULL DEFAULT 0 | 1 when the job re-renders every line (rebuild). Written at enqueue; a cancelled forced row counts only lines rewritten since its `started_at`. Added by migration version 4; rows from before it read 0. `get_queue()` returns it as a bool |
| `kind` | TEXT nullable | What the job does; same vocabulary as `Job.kind` (#337). Written by `upsert_queue_row`. Added by migration version 5, which fills older rows from `engine`. An explicit kind wins, then the stored one, then one derived from `engine`. NULL when a row was written with neither, as `add_to_queue` does until the job object exists; `get_queue()` returns such a row as `synthesis` |

### characters

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `project_id` | TEXT FK | → projects.id |
| `name` | TEXT | Display name |
| `speaker_profile_name` | TEXT | Assigned voice |
| `default_emotion` | TEXT | |
| `color` | TEXT | Hex color, default `"#8b5cf6"` |
| `chapter_id` | TEXT nullable | Scope key: `NULL` = book-scoped (visible everywhere in the project); a chapter UUID = chapter-scoped temp (visible only within that chapter). Added via idempotent `ALTER TABLE` migration — existing rows default to `NULL`. |
| `display_name` | TEXT | W-PERF: rich-profile display name override, nullable. Unread by any code path yet. |
| `role` | TEXT | W-PERF: story role (e.g. `character`, `narrator`), nullable. Unread by any code path yet. |
| `character_type` | TEXT | W-PERF: character classification, nullable. Unread by any code path yet. |
| `aliases` | TEXT (JSON) | W-PERF: array of alternate names/references, nullable. Unread by any code path yet. |
| `source_presence` | TEXT (JSON) | W-PERF: where/how the character appears in source text, nullable. Unread by any code path yet. |
| `source_profile` | TEXT (JSON) | W-PERF: AI-inferred profile facts, nullable. Unread by any code path yet. |
| `voice_guidance` | TEXT (JSON) | W-PERF: default delivery/performance guidance for this character, nullable. Unread by any code path yet. |
| `needs_review` | INTEGER | W-PERF: boolean flag, default 0. Unread by any code path yet. |
| `review_reasons` | TEXT (JSON) | W-PERF: array of reason strings, nullable. Unread by any code path yet. |
| `locked` | INTEGER | W-PERF: boolean, default 0 — human has confirmed, AI must not overwrite. Unread by any code path yet. |
| `ai_suggested` | INTEGER | W-PERF: boolean, default 0 — row was AI-seeded, not yet confirmed. Unread by any code path yet. |

**Scope rule:** A character with `chapter_id IS NULL` is a book character and appears in all chapter contexts. A character with `chapter_id` set is a temporary character belonging to that chapter only.

**`get_characters(project_id, chapter_id=None)` semantics:**
- When `chapter_id` is `None` (default): returns all characters for the project regardless of scope (backwards-compatible).
- When `chapter_id` is supplied: returns `WHERE project_id = ? AND (chapter_id IS NULL OR chapter_id = ?)` — book characters plus that chapter's temps, but NOT other chapters' temps.

**Rollup:** `get_character_rollup(project_id)` (`GET /api/projects/{project_id}/characters/rollup`) returns `{characters: [{character_id, line_count, word_count, overridden_line_count, voice_source, chapters}], narrator: {line_count, word_count, overridden_line_count}}`, computed in the backend over all chapters so clients never sum it themselves. `voice_source` is `character`, `chapter`, `book`, `default` or `mixed`. `chapters` lists the 1-based Contents positions of the chapters the character speaks in, ascending.

**Promote:** `promote_character(character_id)` sets `chapter_id = NULL`, converting a temp to a permanent book character. Exposed via `POST /api/characters/{character_id}/promote`.

### lexicon

Pronunciation substitutions for one book, a series or every book. Each entry maps a source word to a replacement string that is substituted **before** text is sent to the TTS engine.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `project_id` | TEXT FK | → projects.id |
| `word` | TEXT | Source word (matched whole-word, case-insensitive) |
| `replacement` | TEXT | Plain-text replacement |
| `created_at` | REAL | Unix epoch seconds |
| `scope` | TEXT NULL | `book` \| `series` \| `global`. Null (rows from before 1.40.0) reads as `book` |
| `series` | TEXT NULL | For a `series` entry, the series name copied from the book it was added from. Matched to `projects.series` ignoring case and extra spaces |

`project_id` is the book the entry was added from, for every scope.

**Application:** `app/utils/text/lexicon.apply_lexicon(text, entries)` is called with all entries for a project loaded once per render job. Application points by path:
- **xtts** (standard, bake, segments): loaded once then applied per group in `tts_engines/tts_xtts/plugin/studio/standard_handler.handle_xtts_standard()`, `bake.handle_xtts_bake()`, and `segments.handle_xtts_segments()`.
- **voxtral** (bake, segments): same pattern in `tts_engines/tts_voxtral/plugin/studio/bake.handle_voxtral_bake()` and `segments.handle_voxtral_segments()`; standard (single-text) path: applied in `handler.handle_voxtral_job()` after `render_text` is resolved.
- **mixed engine**: applied in `tts_engines/tts_mixed/handler.handle_mixed_job()` before each segment group is dispatched to `_render_segment`.
- **api_synthesis (bridge) path**: applied in `app/orchestration/tasks/synthesis.SynthesisTask.to_bridge_request()` for external TTS API requests.

**Zero-impact invariant:** when a project has no lexicon entries, the original text string is returned unchanged (no allocation, no regex compile). Existing renders for projects without a lexicon are byte-identical.

**Scope and precedence:** `db.lexicon.get_lexicon(project_id)` returns the book's own entries, the `series` entries whose series matches the book's, and every `global` entry, then keeps one per word (case-insensitive): book beats series beats global (`resolve_lexicon`). `list_lexicon(project_id)` returns all of them with `active: false` on an overridden one. A series entry follows the series name: renaming a book's series detaches it from entries stored under the old name. Plain-text substitution only (no IPA/SSML): no engine contract declares a phonetic input, so there are no phonetic entries.

**Duplicate-word rejection:** `add_lexicon_entry(project_id, word, replacement)` raises `ValueError` when the same scope (that book, that series, or global) already has an entry whose `word` case-insensitively matches *word*. `apply_lexicon` applies entries as sequential substitutions over the same running string in insertion order, so two entries for the same word would otherwise chain unpredictably (e.g. `read`→`red` followed by `red`→`reed` silently turns `read` into `reed`). This guards entry *creation* only — `update_lexicon_entry` does not re-check for collisions when a word is edited in place; general substitution-chaining semantics across *different* words are out of scope.

API: `GET` answers `{ entries, series }` (every entry that reaches the book, each with `scope` and `active`; `series` is the book's series name or null). `POST` takes an optional form field `scope` (default `book`; `series` on a book with no series and any unknown value are `400`). `POST /api/projects/{project_id}/lexicon/preview` (JSON `{ text, allow_cloud }`) queues one scratch render of the text in the book's voice, or the default voice, as a `voice_ab_test` job exactly as an audition does, with the same `409 confirm_cloud` answer for a cloud voice. `GET/POST /api/projects/{project_id}/lexicon`, `PUT/DELETE /api/projects/{project_id}/lexicon/{entry_id}`. `POST` returns `400 {"status": "error", "message": "A lexicon entry for \"<word>\" already exists."}` on a duplicate word.

### chapter_notes

Listening notes written in Listen (#450). One row per note; a line can hold several.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | uuid hex |
| `chapter_id` | TEXT NOT NULL | the chapter the note belongs to |
| `segment_id` | TEXT | the line the note was started on; the row is kept when that line later leaves the chapter |
| `position_seconds` | REAL | seconds into the chapter audio when the note was started; null when no chapter audio was loaded |
| `text` | TEXT NOT NULL | plain text, trimmed, 2,000 characters at most. Never a cue: cues live only in `chapter_segments.performance_data` |
| `created_at` | REAL | unix time |
| `rerender_job_id` | TEXT | the line render job asked for from this note; null until then |
| `rerender_requested_at` | REAL | when that job was asked for |

Index `idx_chapter_notes_chapter_id`. Created by `init_db` (`CREATE TABLE IF NOT EXISTS`), not by a runner migration. Access is `app/db/chapter_notes.py`; the routes are in `app/api/routers/chapter_notes.py` and answer `{ version: 1, notes }`. A note is accepted only for a line of its own chapter. When two lines are joined, the notes of both are on the joined line. `delete_chapter` and `delete_project` delete the notes with the chapter. Notes are not part of a book backup or a template.

### speakers

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | Speaker profile name (used as identity key) |
| `name` | TEXT | Display name |
| `default_profile_name` | TEXT | |
| `created_at` | REAL | Unix epoch seconds |
| `updated_at` | REAL | Unix epoch seconds |

### render_performance_samples

Stores per-render timing samples used for ETA prediction. (Lives in the separate Studio operational DB, alongside a key/value `settings` table.)

| Column | Type | Notes |
|--------|------|-------|
| `id` | INTEGER PK AUTO | |
| `job_id` | TEXT | |
| `project_id` | TEXT | |
| `chapter_id` | TEXT | |
| `engine` | TEXT | |
| `tts_model` | TEXT | |
| `speaker_profile` | TEXT | |
| `chars` | INTEGER | Character count |
| `word_count` | INTEGER | |
| `segment_count` | INTEGER | |
| `render_group_count` | INTEGER | |
| `started_at` | REAL | Unix epoch seconds |
| `completed_at` | REAL | Unix epoch seconds |
| `duration_seconds` | REAL | Wall time |
| `synthesis_duration_seconds` | REAL | Synthesis-only render duration; excludes model load and inter-group overhead |
| `inter_group_overhead_seconds` | REAL | |
| `model_load_seconds` | REAL | Consumed by `expected_model_load_seconds()` (trimmed mean of samples `>= 1.0`, per engine + `tts_model`) to compute the live load-aware ETA term (`live-events.md` 1.8.0 `pre_load_eta` / `LOADING_MODEL`); samples `< 1.0` are treated as warm reuse and excluded |
| `sum_segment_render_seconds` | REAL | |
| `cps` | REAL | Characters per second |
| `seconds_per_segment` | REAL | |
| `audio_duration_seconds` | REAL | Output audio length |
| `sample_type` | TEXT | `chapter` \| `segment` \| `test` |

Index: `idx_render_performance_completed_at` on `completed_at`.

---

## Book templates

A template keeps what the next book in a series can reuse. Each is one file, `templates/<id>.json` under the data root (`TEMPLATES_DIR`), written whole under a temporary name and renamed.

| Field | Meaning |
|-------|---------|
| `template_version` | `1`. A file with any other value is skipped by the list and cannot be used. |
| `id` | 32 lowercase hex characters, made by the server. It must match the file name; any other id in a request is refused before a path is built. |
| `name`, `created_at` | The name the person gave it (120 characters at most) and when it was saved. |
| `settings` | `series`, `author`, `speaker_profile_name`, and `finishing` (the book's `finishing.json` settings). |
| `chapters` | `[{ "title" }]` in book order. Titles only. |
| `cast` | Book-wide characters (no chapter-scoped ones): `name`, `display_name`, `speaker_profile_name`, `default_emotion`, `color`, `role`, `character_type`, `aliases`, `voice_guidance`. |

A template never holds chapter text, lines, audio, the cover, the description or the pronunciation list.

Routes: `GET /api/templates` (`{ version, templates: [summary] }`), `POST /api/projects/{id}/template` (`{ name }`), `DELETE /api/templates/{id}`, `POST /api/templates/{id}/projects` (`{ name, series?, author?, series_position? }`). Starting a book from a template makes a new project with empty chapters of those titles, the cast and the settings; a series or author sent with the request wins over the template's. Export settings this version cannot read are left at the defaults.

---

## Chapter peaks sidecar (derived, lazily-computed artifact)

Lets the global player's waveform tape (`audio-player.md` §5.4) render a scrub waveform for chapters whose WAV is over the browser-decode duration cap, without downloading/decoding the full file client-side.

**Not a database or manifest field.** The existing artifact-manifest layer (`app/domain/artifacts/`) is scaffold-only in production — no concrete repository implementation, no production caller ever supplies a manifest — so a field there would be dead weight. The sidecar is instead a **self-describing file**, a deterministic sibling of the chapter WAV (`<chapter>.peaks.json` next to `<chapter>.wav`), that carries its own version and validity stamp:

```json
{
  "version": 2,
  "peaks": [0.0, 0.41, "... one float per bucket, [0, 1] max-abs magnitude"],
  "duration_sec": 3723.4,
  "sample_rate": 24000,
  "channels": 1,
  "peaks_per_sec": 60,
  "source": { "filename": "chapter.wav", "size_bytes": 123456789, "mtime_ns": 1718000000000000000 }
}
```

- **`version`** — validated at load time (owner directive: every contract declares an explicit version). A mismatch is treated identically to a missing sidecar, so the route recomputes rather than serving stale data. Bumped 1→2 on 2026-07-10 alongside `peaks_per_sec` 8→60 (density raise; see `audio-player.md` §5.4 changelog 1.6.3) — every sidecar produced under version 1 is transparently recomputed at the new density on next request.
- **`source`** — the WAV's own `stat()` (size + mtime) at the moment the sidecar was computed. Since a chapter WAV is **overwritten in place** on re-render, a path-only reference can silently go stale; the serving route re-stats the live WAV on every request and treats any mismatch as "absent," never serving a stale sidecar.
- **`peaks`** are `[0, 1]` max-abs-per-bucket magnitudes (not `[-1, 1]`), matching the frontend's existing browser-decode peak provider's convention.

**Produced at finalization, with a lazy fallback.** `TaskOrchestrator` writes it when a chapter render finishes (`_emit_chapter_peaks_sidecar`). It is also computed **lazily by the serving route** (`GET /api/projects/{project_id}/chapters/{chapter_id}/assets/peaks?filename=<wav>`, `app/api/routers/chapters_assets.py`) the first time it's requested for a WAV that has no sidecar yet, or whose sidecar's `source` stamp no longer matches — then cached (atomic write) as that sibling file for subsequent requests. The lazy path covers every chapter rendered before the finalization write existed, a sidecar whose write failed (it is best effort and never fails a render), and a WAV replaced since.

**Missing is never a hard requirement.** No sidecar (not yet requested, computation failed, or the chapter predates this feature) means the route returns 404 and the frontend falls back to browser-decode (under the duration cap) or a plain, non-scrubbable bar (over it) — exactly today's pre-sidecar behavior. Nothing retroactively mutates old artifacts.

Cross-reference: `audio-player.md` §5.4.

---

## Chapter timing sidecar (derived, finalization-produced artifact)

Lets the Book-tab player-piano read-along reader (shipped; see `wiki/Changelog.md`) track which rendered **chunk group** (the render unit consecutive same-character `chapter_segments` rows are merged into — see `app/domain/chunk_groups.py`) is currently playing, without any word-level estimation or forced alignment.

**Not a database or manifest field**, same reasoning as the peaks sidecar above: a self-describing, versioned sibling file, `<chapter_wav_stem>.timing.json` next to the chapter WAV.

```json
{
  "schema": "chapter_segment_timing",
  "version": 1,
  "chapter_id": "ch_abc123",
  "audio_file": "chapter_ch_abc123.wav",
  "audio_generated_at": 1699999999.0,
  "audio_duration_ms": 754320,
  "generated_at": 1699999999.0,
  "group_count": 42,
  "groups": [
    {
      "group_id": "grp_0001",
      "segment_ids": ["seg_0001", "seg_0002"],
      "order": 0,
      "start_ms": 0,
      "end_ms": 3180,
      "duration_ms": 3180
    }
  ]
}
```

- **`schema` / `version`** — validated at load time by `app/domain/chapters/timing.py::validate_timing_sidecar` (owner directive: every contract declares an explicit version). A schema mismatch, a `version` other than the current `1`, or any malformed shape is treated identically to a missing sidecar — the serving route 404s and the reader falls back to its "sync unavailable" state; re-rendering the chapter regenerates the sidecar for free.
- **`groups[]`** — one entry **per rendered chunk group** (not per raw `chapter_segments` row), ordered by `order`, `[start_ms, end_ms)` **tiling the timeline gaplessly**: `groups[i].end_ms == groups[i+1].start_ms`, first `start_ms == 0`, last `end_ms == audio_duration_ms`. `segment_ids[]` lets the frontend join text/character per member; if a member segment is later deleted the entry just carries a shorter/stale list — the reader still has real timing, only text lookup degrades. Both the gapless-tiling and the ordering invariants are enforced structurally by the pydantic model, not just documented.
- **`audio_generated_at`** — copied from the chapter's own `audio_generated_at` at generation time. The serving route treats a mismatch against the chapter's *current* `audio_generated_at` as "no usable timing" (404) — a **staleness binding** that guarantees a sidecar is never served against audio it wasn't measured from, independent of the schema/version check.
- No `sample_rate`, `char_count`, or `engine_id` at the sidecar root — a chapter can mix engines/rates across groups, so a single root-level value would be misleading; per-group duration is measured directly from each group's own WAV header.

**Duration measurement — no estimation.** `app/domain/chapters/timing_generator.py::build_chapter_timing` reads each contributing group's WAV duration from its WAV header (stdlib `wave`, no ffprobe subprocess), accumulating an integer-millisecond offset to avoid float drift, then reconciles the summed group durations against the assembled chapter WAV's own measured duration (tolerance `DRIFT_WARN_TOLERANCE_MS = 50`, hard ceiling `DRIFT_HARD_CEILING_MS = 250`). Drift beyond the hard ceiling raises `TimingReconciliationError` and the caller skips writing a sidecar for that render — no sidecar is safer than a wrong one.

**Produced at chapter-WAV finalization, not lazily.** Hooked into `TaskOrchestrator._emit_chapter_timing_sidecar` (`app/orchestration/scheduler/orchestrator.py`, sibling to the existing `_emit_chapter_peaks_sidecar` hook), covering every chapter-stitch finalization path. Generation failure is logged and swallowed — it must never fail the render itself. Unlike the peaks sidecar, the serving route (`GET /api/projects/{project_id}/chapters/{chapter_id}/timing`, `app/api/routers/chapters_assets.py`) does **not** lazily recompute on a miss: timing is a finalization-time product, and recomputing on GET could disagree with the audio if segments changed since the render. Missing/invalid/stale → 404; the reader shows its explicit "sync unavailable" state.

**Portability: export, backup, and restore.** The sidecar travels alongside the chapter WAV in project backup bundles (`app/api/routers/projects_helpers.py::_create_backup_archive`), not in single-chapter audio export, written under `chapters/<sanitized-text-stem>.timing.json` to match the WAV's own sanitized arc name, recorded as `timing_path` in the bundle's per-chapter `chapter_map` entry. `ProjectBackupBundleModel` (`app/domain/projects/models.py`) gained a validated `bundle_version` field (default `1`) — the model previously had **no version field at all**, so this is an addition, not a bump of a prior value. A new `POST /api/projects/{project_id}/backups/{filename}/restore` endpoint (`app/api/routers/projects_backups.py`) extracts a backup's chapter WAV and paired `.timing.json` (validating it through the same `validate_timing_sidecar`) back into the chapter's audio directory — proving the sidecar survives a round trip even when the backup contains no per-segment WAVs. Restore is scoped to chapter audio + timing for chapters that already exist in the project; it does not restore chapter text, does not reconstruct characters, speakers, or queue state, and never restores a `chapter_id` into a project other than the one it came from. A chapter with an active or cancelling job makes the restore refuse with 409 (checked up front and again just before each chapter commits). Each chapter is staged beside the live files and committed as one unit: audio, timing sidecar and chapter row are all replaced or all left as they were. When the backup has no valid timing file, the old one stays and no longer matches the restored audio, so the timing route does not serve it. A chapter deleted during the restore is skipped, and a failure part way returns the chapters already restored and the one that failed.

**Interaction with existing GC.** The per-book orphan-segment GC (`reconcile_orphan_segment_files_for_project`, `app/db/segment_gc.py`, see § Segment audio artifacts & orphan reconciliation above) only deletes files under a chapter's `segments/` dir — it does not touch chapter-level `.timing.json` sidecars living alongside the chapter WAV.

Cross-reference: `wiki/Changelog.md` (read-along reader shipped 2026-07-17).

---

## Voice Directory Layout (V2)

```
voices/
  {VoiceName}/
    voice.json              # { version: 2, name, id, default_variant }
    {VariantName}/
      profile.json          # { variant_name, engine, speaker_id }
                            # a v1 profile with no engine migrates as engine "xtts"
      1.wav .. 5.wav        # Reference audio samples
      latent.pth            # Engine-specific cached state (optional)
```

Voice bundles for export/import are MP3. Reference audio samples (`.wav`) are only used internally. The `voice.json` manifest MUST declare `version: 2` — callers MUST reject bundles without a valid version field.

---

## Migration

Two independent migration mechanisms run at boot, in order:

1. **Versioned schema-migration runner** (`app/db/migrations/`, added #233) — the mechanism any
   future destructive schema change (starting with #232's `chapter_segments` redesign) MUST use.
   - `runner.py::Migration(version, name, up)` — one migration per version number,
     never reordered or renumbered once shipped. `registry.py::MIGRATIONS` is the ordered list;
     append, never edit or remove a past entry.
   - **Migrations are one-way.** There is no `down` and no rollback path. Migration 2 (`segment_render_block_collapse`) is destructive and one-shot (it deletes non-leader rows and rewrites leader rows in place; re-running it against collapsed data would corrupt, not no-op). Restoring the pre-migration backup is the only supported recovery, and it discards everything committed after the migration ran.
   - `runner.py::run_migrations()` applies every migration whose `version` isn't yet recorded in
     the `schema_migrations` table, in ascending version order, **one real transaction per
     migration** (`BEGIN IMMEDIATE` → the migration's `up` → commit-and-record, or
     rollback-and-raise `MigrationError` on any exception). A failure stops the run immediately —
     later migrations in the set are never attempted.
   - Before the first write of a run with pending migrations, the DB is backed up to a timestamped
     `<db>.backup-<unix-ts>` sibling (`backup_database()`) via `sqlite3.Connection.backup()`
     (an online, WAL-consolidating copy) rather than a raw file copy — every connection in this
     codebase runs `PRAGMA journal_mode=WAL` (`app/db/core.py`), so a recently committed write can
     still be sitting only in the `<db>-wal` sidecar and a raw copy would silently produce a
     backup that predates it (#246). The backup is written to a `.partial` path first and renamed
     to its final name only on success, so a crash mid-backup can't leave a truncated file that
     looks complete. That `.partial` path is unique per call and is deleted if the backup fails:
     the final name has one-second resolution, so two overlapping backups would otherwise share
     one scratch file, and a leftover `.partial` makes a later backup targeting that path fail
     outright (`sqlite3` opens a junk file, then fails the copy). No backup is taken when there is
     nothing pending, in `dry_run` mode, when the DB file doesn't exist yet, or when no table other
     than `schema_migrations` holds a row (a brand-new install's empty database).
   - `dry_run=True` runs every pending migration's `up` and unconditionally rolls back —
     validates a pending set with zero persisted effect, and still raises `MigrationError` on
     failure.
   - `run_schema_migrations()` (extracted from `boot_studio()` in #247) wraps the transaction
     above and is called **synchronously from `startup_event()`** (`app/api/web.py`) immediately
     after `init_db()` — before the recovery-context snapshot, stuck-job clearing, DB
     reconciliation, and `run_startup_recovery()`. This ordering is load-bearing: recovery
     resubmitting an interrupted job, or a request reaching a chapter/segment route, while a
     migration reshaping that same state is still in flight is exactly the race #247 closes
     (a prerequisite for #232's destructive `chapter_segments` redesign). Not wrapped in a
     swallowing `try/except` — a failure here aborts app startup entirely.
   - `boot_studio()` (`app/core/boot.py`) also calls `run_schema_migrations()`, before setting its
     idempotency flag, so entry points that call `boot_studio()` directly without going through
     `web.py`'s `startup_event()` (tests, CLI) still get migrations applied. Because migrations are
     recorded in `schema_migrations` and never re-run, this second call is a no-op once `web.py`
     already applied them. `boot_studio()` likewise **does not catch `MigrationError`** — a failed
     schema migration aborts boot entirely rather than starting the app on a half-migrated schema.
     This intentionally reverses the previous `except Exception: logger.exception(...)` swallow
     around migration (#233); `_booted` is left `False` on failure so a corrected migration can be
     retried by calling `boot_studio()` again.
   - There is no rollback tooling; recovery from a failed or unwanted migration is the
     pre-migration backup file (see above).
   - Registered versions: 1 `segment_render_block_foundations`, 2 `segment_render_block_collapse`,
     3 `processing_queue_nullable_ids`, 4 `processing_queue_force_rerender`,
     5 `processing_queue_kind`. A column added by a
     migration also goes into `init_db`'s `CREATE TABLE` when the code writes it unconditionally,
     so a fresh database has it and the migration is a no-op there (versions 4 and 5; version 3 is
     likewise a no-op on a fresh database, whose table is already nullable).

2. **Legacy one-shot data migrations** (`app/db/migration.py`, pre-#233, unversioned) —
   `migrate_state_json_to_db()`, `migrate_legacy_project_covers()`, `migrate_voice_profiles()`.
   Each is self-guarding on a data condition (idempotent, not tracked in `schema_migrations`) and
   remains best-effort: each call site wraps these in `except Exception: logger.exception(...)`,
   unchanged by #233. `app/db/__init__.py` exposes `migrate_state_json_to_db()` for explicit
   invocation. The DB MUST NOT run migrations on import. Trigger sites are split as of #247:
   `startup_event()` (`app/api/web.py`) runs the schema runner, then `run_voice_layout_migration()`
   (v1 flat voice folders into the v2 layout), `migrate_voice_profiles()`,
   `migrate_legacy_project_covers()` and `run_project_layout_migration()` (the v1 to v2 project
   layout move, before the recovery snapshot; it runs only from `startup_event()`, never from
   `boot_studio()`); `boot_studio()` runs the schema runner (a no-op by then
   on the app path) and `migrate_state_json_to_db()`. Entry points that never reach
   `startup_event()` (tests, CLI) get the schema runner and the state.json import from
   `boot_studio()` alone, and do not get the project layout move. On every path the
   schema runner precedes any legacy data migration, per the order above.

---

## Cross-references

- Job lifecycle and status transitions: [queue-jobs.md](queue-jobs.md)
- Live progress broadcasting rules: [live-events.md](live-events.md)
- Path safety for file columns: [api-conventions.md](api-conventions.md)
- System architecture and boot sequence: [system-architecture.md](system-architecture.md)
