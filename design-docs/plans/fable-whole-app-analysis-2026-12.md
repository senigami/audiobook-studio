# Whole-app analysis, December 2026

Date: 2026-12-23. Code read at `studio-2.0` commit `2f59ca2a`. Analysis only: no app code changed.

Every finding below was checked against the code. Where a consequence was reasoned and not run, it is marked **inferred**. Where something was not looked at, it is marked **unverified**. Three findings were confirmed with a small script against a scratch database (never the live server or its data).

## Summary

| Severity | Meaning |
| --- | --- |
| P1 | Data loss or security |
| P2 | Wrong behavior |
| P3 | Performance |
| P4 | Cleanup |

| # | Severity | Finding | Issue |
| --- | --- | --- | --- |
| 1 | P1 | Queued chapter renders the lines as they were when it was queued | #522 |
| 2 | P2 | Write-back guard rejects every line voiced through its character | #523 |
| 3 | P2 | Queue GET can cancel a chapter that is still being queued | #524 |
| 4 | P2 | Cancel does not stop lines already rendering | #525 |
| 5 | P2 | Reading a chapter resets finished lines when the segments folder is missing | #526 |
| 6 | P2 | One voice change deletes the finished chapter audio at once | #527 |
| 7 | P2 | Assemble accepts chapters whose text changed after render | #528 |
| 8 | P2 | Clear queue deletes rows without cancelling the jobs | comment on #509 |
| 9 | P3 | state.json rewritten under a global lock on every job update | #529 |
| 10 | P3 | Hot read paths write, scan disk or block the event loop | #530 |
| 11 | P4 | Cleanup group | #531 |

No new security defect was found. See "Looked at and found sound" at the end.

## P1

### 1. Queued chapter renders the lines as they were when it was queued (#522)

**Evidence**
- `app/api/routers/generation_shared.py:256` reads the segment rows at enqueue; `:325` passes them as `script=segments`.
- `app/orchestration/tasks/segment_synthesis.py:536` stores them; `:1042-1043` builds render groups from `self.script` when the task runs.
- `app/db/segments.py:502` (`write_back_segment_audio_guarded`) rejects a write whose text hash, character or profile no longer match, but the child task still returns completed and its WAV is stitched.
- `generation_shared.py:293-314`: `stitch_fn` selects every current row of the chapter and marks them all done, then marks the chapter done.
- `update_chapter` and `update_segment` do not look for a queued or running job.

**Failure scenario.** Queue ten chapters. While chapter 7 waits, fix a typo or repaint a voice in it. Chapter 7 renders the old text or voice, shows done and not stale (`audio_generated_at` is later than the edit), and goes into the audiobook.

**Proposed fix.** Build the script from fresh rows when the task starts, as `tts_engines/tts_mixed/handler.py:464` already does. Stitch marks only the ids it stitched, through the guard. Any stale write-back leaves the chapter stale.

**Unverified:** whether the editor blocks edits on a queued chapter. The API does not.

## P2

### 2. Write-back guard rejects every line voiced through its character (#523)

**Evidence**
- `app/db/segments.py:174-175`: `get_chapter_segments` overwrites `speaker_profile_name` with the character's profile when the row's own is empty.
- `app/domain/chunk_groups.py:415-425` fingerprints that resolved value.
- `app/db/segments.py:546-565` compares it with the raw column, which is NULL.
- **Confirmed by probe:** character with profile "AliceVoice", line with `character_id` set and its own profile NULL. The guard returned `{'applied': [], 'stale': [<id>]}`.

**Failure scenario (inferred end to end).** On the XTTS path the guarded write is the only write. The row is not marked done and its WAV gets a tombstone. Stitch sets status done with no path, the next read flips it to unprocessed, and the collector deletes the WAV after the hour of grace. The cast brush normally writes a profile onto the row (`frontend/src/hooks/chapter/useChapterAssignments.ts:97-165`), so this hits API clients, the entries path (`CastTool/index.tsx:327`) and migrated data.

**Proposed fix.** Fingerprint from raw columns. Add a guard test with a non-null `character_speaker_profile_name`; none exists today.

### 3. Queue GET can cancel a chapter that is still being queued (#524)

**Evidence**
- `app/api/routers/generation_chapters.py:92` inserts the queued row; the state job is written at `:172`, after a file write, a segment query and `_ensure_engines_enabled` (`:150`).
- `app/api/routers/queue.py:73-86`: the GET reconciles any active row that has no state job, with no grace period.
- `app/db/queue.py:359-382` marks the row cancelled and the chapter unprocessed. `upsert_queue_row` at `generation_chapters.py:173` does not restore the status.

**Failure scenario (likelihood inferred).** "Queue all" posts chapters in sequence (`frontend/src/hooks/useProjectActions.ts:143`); each post triggers a queue refetch that can land in the next post's window. The chapter shows cancelled until it starts, loses its stored order, and can be queued twice. Possibly related to #249.

**Proposed fix.** Write the state job first (as `api_bake_chapter` does at `:317-318`), add a grace window, and make the GET read-only.

### 4. Cancel does not stop lines already rendering (#525)

**Evidence**
- `app/orchestration/tasks/segment_synthesis.py:1439-1441`: the chapter task's `on_cancel` only sets the stop event; nothing calls the child's `on_cancel` (`:360`), which is the one that cancels at the bridge.
- `app/orchestration/scheduler/orchestrator_helpers.py:1727`, `:1908`, `:2048` read `task._cancelled` on the child, which stays False.
- `app/orchestration/scheduler/orchestrator.py:1164-1167` frees the slots before the engine stops.

**Failure scenario (inferred).** Cancel with two lines in flight, then reset or edit the chapter. The lines finish, write WAVs and mark rows done. The next chapter starts while the engine is still busy.

**Proposed fix.** Use `_is_cancelled()` in the three checks; cancel in-flight children from the parent; free slots when the children return.

### 5. Reading a chapter resets finished lines when the segments folder is missing (#526)

**Evidence.** `app/db/segments.py:157-210`: `get_chapter_segments` lists the folder and sets every done row with a missing file to unprocessed with a NULL path. A missing folder counts as every file missing. `:135-152` also resets rows stuck in processing.

**Failure scenario (inferred).** The library is on a drive that is not mounted at one launch. Opening a chapter wipes its done state. The files survive but are no longer linked, so the chapter renders again.

**Proposed fix.** No writes from the read; skip when the folder is missing; repair in an explicit reconcile that re-links by segment id.

### 6. One voice change deletes the finished chapter audio at once (#527)

**Evidence**
- `app/domain/chapters/operations.py:309-317` calls `cleanup_chapter_audio_files` with the default `delete_chapter_outputs=True`; `app/db/chapters_cleanup.py:80-91` deletes every `chapter.*` audio file.
- **Confirmed by probe:** done chapter, one voice change. `chapter.wav` and that line's WAV were deleted. The chapter row still said done until the next list, then unprocessed. `text_last_modified` did not move.

**Failure scenario.** A finished chapter loses its audio before a new render exists. A text edit keeps the old file and shows stale; a voice edit deletes it. Same class as the re-queue item in #360.

**Proposed fix.** Keep the file, mark the chapter stale, drop the old file when the new render lands (`remove_superseded_chapter_audio`).

### 7. Assemble accepts chapters whose text changed after render (#528)

**Evidence**
- `update_chapter` sets unprocessed on a text change and keeps the path; `app/db/reconcile.py:25-61` (run by the chapter list at `app/api/routers/chapters.py:54`) sets it back to done.
- **Confirmed by probe:** status went done, unprocessed, done with `text_last_modified` later than `audio_generated_at`.
- `app/api/routers/projects_assembly.py:194` checks only status and path.

**Failure scenario.** Edit a rendered chapter, skip the re-render, assemble. The M4B carries the old audio with no warning from the server.

**Proposed fix.** Refuse or warn on stale chapters with an explicit override. **Unverified:** whether the page warns.

### 8. Clear queue deletes rows without cancelling the jobs (comment on #509)

**Evidence.** `app/api/routers/queue.py:123-133` deletes rows, including 'preparing', never calls the orchestrator, and answers "processes stopped". `update_queue_item` takes `force_chapter_id` (`app/db/queue.py:237`, passed at `app/db/state_jobs.py:420`) and never uses it, so a job whose row is gone cannot update its chapter.

**Proposed fix.** Cancel through the orchestrator before deleting; use `force_chapter_id` when the row is gone. Not filed separately because #509 covers the symptom.

## P3

### 9. state.json rewritten under a global lock on every job update (#529)

**Evidence.** `app/db/state_jobs.py:202-495` holds `_STATE_LOCK` for the whole of `update_job`. Each call deep-copies and rewrites the full file (`app/db/state_helpers.py:170-186`), and runs the SQLite update, ffprobe (`state_jobs.py:410`), broadcasts and listeners inside the lock. `get_jobs` (`:57-68`) rebuilds every Job per call and the admission loop calls it per waiter per second.

**Failure scenario.** Parallel segment progress updates queue behind one lock; one ffprobe stalls all of them.

**Proposed fix.** Slow work outside the lock; debounced writes or jobs in SQLite.

### 10. Hot read paths write, scan disk or block the event loop (#530)

**Evidence**
- `app/db/segments.py:109-226`: folder listing and possible UPDATEs on every segments read.
- `app/db/reconcile.py:16-62`: ffprobe inside `_db_lock` on a chapter list.
- `app/orchestration/scheduler/orchestrator_helpers.py:265`: two queries per one-second admission pass.
- `app/api/routers/chapters.py:107`: `async def` save route running sync work.
- `app/db/queue.py:182`: one query per cancelled chapter.
- `app/db/core.py`: a connection per call.

**Proposed fix.** Read-only reads, reconcile at boot and on completion, plain `def` save route, batched stop-point query, per-thread connection.

## P4

### 11. Cleanup group (#531)

- `POST /api/chapters/{id}/sync-segments` (`app/api/routers/chapters.py:374`) has no frontend caller and can desync offsets from the chapter text.
- `stalled_segments` (`app/orchestration/tasks/segment_synthesis.py:1135`) is never read.
- `force_chapter_id` is unused (`app/db/queue.py:237`).
- `cleanup_orphaned_segments` (`app/db/segments.py:602`) deletes without the tombstone check.
- `PUT /api/segments/{id}` and `bulk-status` (`chapters.py:352`) accept any `audio_status`.
- `state.json`: fixed temp name, no fsync, empty file silently replaced with defaults (`app/db/state_helpers.py:99-152`).
- `tts_engines/tts_mixed/handler.py:408-413` marks lines done without the guard.
- Orchestrator and generation routes import private helpers from the mixed engine handler.
- #360 lists three items that look fixed in code (reorder, request thread hold, revision guard).

## Suspected, not confirmed

- The remote segment path treats `voice_bridge.synthesize` status ok as completed without validating the output file (`orchestrator_helpers.py:2162-2193`).
- Interactions between the FIFO waiter ledger and the three admission gates under cancel were not traced.
- `chapter_locks` go stale only after 900 s, so a crash mid-edit may block edits for 15 minutes.
- `/ws` is outside the LAN HTTP middleware, so job events may be readable from the network when the LAN switch is off. This may be by design (#384).
- Recovery rebuilds a chapter task from stored segments and its stitch marks every line done (`orchestrator.py:932-1061`); it has the same shape as finding 1 but was not run.

## Looked at and found sound

- Path handling: `safe_join`, `secure_join_flat`, `find_secure_file`, `contained_path` and their callers in the routes read.
- Plugin install: size, member count and symlink limits, staging folder, GitHub URL allow-list (`app/tts_server/plugin_staging.py`).
- Voice bundle import and manuscript import: bounded sizes, DOCTYPE and ENTITY rejected.
- API keys: redacted in responses, key endpoints loopback-only, TTS gateway behind key and rate limit, transient outputs swept.
- TTS server: host allow-list and cross-site write check.

## Not covered

- Frontend re-render cost and bundle size were only sampled (routes are lazy-loaded; queue refresh is WebSocket-first with a fallback timer). No profile was taken.
- `orchestrator_helpers.py` lines 760 to 1700 (ETA and marker plumbing), backups and restore, exports, and the watchdog restart path were not read in detail.
- No test suite was run. The three probes were one-off scripts on a scratch database.
