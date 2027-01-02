# Progress Presentation Contract

```
spec_version: 1.17.15
updated: 2027-01-02
status: active
sources:
  - app/api/ws.py
  - frontend/src/components/progress/PredictiveProgressBar/PredictiveProgressBar.tsx
  - frontend/src/components/progress/PredictiveProgressBar/progressMemory.ts
  - frontend/src/components/progress/progressClock.ts
  - frontend/src/pages/Book/studio/preparingSegmentIds.ts
  - frontend/src/hooks/useAnimatedSegmentProgress.ts
  - frontend/src/pages/Book/studio/useStudioChapter.ts
  - frontend/src/components/progress/PredictiveProgressBar/predictiveProgressBarHelpers.ts
  - frontend/src/components/progress/PredictiveProgressBar/useEtaConfidence.ts
  - frontend/src/components/progress/PredictiveProgressBar/predictiveProgressBarDebug.ts
  - frontend/src/components/queue/QueueItem.tsx
  - frontend/src/components/queue/ReorderableQueueItem.tsx
  - frontend/src/components/ui/StatusOrb.tsx
  - frontend/src/app/layout/bookToolbarModel.ts
  - frontend/src/app/QueueDrawerHost.tsx
  - frontend/src/pages/Book/components/ChapterTable.tsx
  - frontend/src/hooks/useSegmentHandoffQueue.ts
  - frontend/src/store/live-jobs.ts
  - frontend/src/api/contracts/liveEvents.ts
  - frontend/src/hooks/useSegmentInventory.ts
  - frontend/src/components/progress/SegmentRenderMonitor/SegmentRenderMonitor.tsx
  - app/orchestration/progress/service.py
  - app/orchestration/progress/enrich.py
  - app/orchestration/progress/eta.py
  - app/api/contracts/events.py
  - app/orchestration/scheduler/orchestrator_helpers.py
  - app/orchestration/scheduler/eta.py
  - app/orchestration/scheduler/orchestrator_eta.py
  - design-docs/specs/live-events.md
  - design-docs/specs/queue-jobs.md
```

> **TL;DR:** `PredictiveProgressBar` renders server-authoritative progress augmented by a client-side ETA confidence model; every prop that gates backward motion or floors the bar MUST be passed explicitly by callers. **As of 1.4.2, the §4A backend contract is shipped (open items are listed in the §4A status note):** confidence is ONE backend-authoritative numeric `eta_confidence ∈ [0,1]` computed by `ProgressService.enrich()` (the single RLock-guarded kernel) with a three-term formula (§4A.2), composed share-weighted from segment and chapter ETAs (§4A.3), crossfaded from calculated to observed (§4A.8), bounded by a mechanical ceiling (§4A.4), and emitted on every progress frame from both producers. `compute_progress_confidence` echo is deleted. §2.6 documents the LOADING_MODEL indeterminate window. §2.5 clarifies the two-layer monotonic floor (server enrich + client `progressMemory`).

## Changelog

| Version | Date       | Change                  |
|---------|------------|-------------------------|
| 1.17.15 | 2027-01-02 | **One condition for "Finishing..." (#807).** 100% displayed, 0:00, job running: the row no longer waits for the last line, and the header says it only for the last job left, never while a row is under 100% (§3.4a). |
| 1.17.14 | 2027-01-02 | **A late first estimate is counted from when it was made (#807).** `queue_item_status` now carries `etaUpdatedAt`, which the client already reads into `eta_updated_at`; `updated_at` and the stale-frame and newer-run guards are unchanged. The Contents row anchors on the later of `updated_at` and `eta_updated_at`. Before, the row could read "ETA: 0:00" for the rest of the job. The 1.17.11 hold is unchanged. |
| 1.17.13 | 2027-01-02 | **The last moment of a render reads "Finishing..." (#807).** In place of "ETA: 0:00" once nothing is left to render and the job has not ended; the queue header says it at the same time (§3.4a). |
| 1.17.12 | 2027-01-01 | **1.17.10 withdrawn (#770).** In live renders the queue total still read "1m remaining" beside a row at "ETA: 0:00": the row's bar reaches its end before the server's estimate does, so counting the total on the estimate's own clock changed nothing a person could see. `QueueStats` is back to its earlier sums. |
| 1.17.11 | 2027-01-01 | **The countdown stays off for the whole chapter when the load time is unknown (#770).** 1.17.8 brought the estimate back at the first finished line. That first late estimate reached the page one frame ahead of its update time, so the bar anchored it to the job's start and read "ETA: 0:00" for the rest of the chapter. The chapter now shows its real percent and no countdown; the next chapter, with the engine warm, counts down as usual (§2.6). |
| 1.17.10 | 2027-01-01 | **The queue total counts a remaining-time estimate from when it was made (#770).** For a job in progress whose `eta_basis` is `remaining_from_update`, `QueueStats` subtracts the time since `eta_updated_at` (else `updated_at`) from `eta_seconds`, on the progress clock. It used to scale the estimate by the unfinished fraction, which never reaches zero, so the header read "1m remaining" beside a row at "ETA: 0:00". It now reads the existing "Finishing..." then. Waiting jobs and jobs with a start time are summed as before (§4A). |
| 1.17.9 | 2027-01-01 | **The Contents row names a job in progress in the queue row's words (#770).** `ChapterTable` passed the raw status (`running`, `preparing`, `finalizing`) as the bar label. It now shows "Processing...", "Preparing..." and "Finalizing...", as `QueueItem` does. The bar's status and state are unchanged. |
| 1.17.8 | 2027-01-01 | **No countdown through a model load of unknown length (#770).** When the TTS server reports an engine cold and no load time is on record, a chapter's dispatch estimate is kept but not published: the `pre_load_eta` frame is skipped and `running` frames carry no `eta_seconds` until the first line finishes. The estimate, less the finished work, is published from then on. Before, the synthesis-only countdown ran out during the load and the row read 100% with no finished lines. Mixed chapters follow the same rule when any engine with lines left is in that state (§2.6). |
| 1.17.7 | 2027-01-01 | **A line with nothing to say counts as done (#802).** In a job for chosen lines, a line that is only punctuation is saved as silence with no `[START_SEGMENT]`. Its `[SEGMENT_SAVED]` is credited by its file name (the line id), once, so the job's progress reaches its total. |
| 1.17.6 | 2026-12-31 | **Progress of a job for chosen lines (#762).** The server weighs the job's own lines by length and credits each at `[SEGMENT_SAVED]`; one line's percent is never published as the job's. That progress reaches the page on `chapters.progress`, which a segment-scoped job sends only when it carries `total_render_weight`. It never sends a render group count, so the page does not take it for a chapter render. |
| 1.17.5 | 2026-12-31 | **What counts as already done, and as speed (#657, #698, #782, #783).** The dispatch estimate leaves out only the lines the task's own reuse check keeps, so a forced re-render has a countdown; a chapter line sent to render starts at 0 whatever its row says. XTTS render time starts at `[START_SYNTHESIS]`, so a model load or a wait for another line is never recorded as speed, and a check that loads the model records none. A finished row stays under Processing Now for at most 2 seconds, with no cancel button, and the heading counts its cards. |
| 1.17.4 | 2026-12-30 | A bar with no end time (queued, or running before any estimate) starts its lane clock when the first estimate arrives, so time spent waiting never counts as progress (#781). |
| 1.17.3 | 2026-12-30 | Removed pointers to the deleted planning folder; no contract change. |
| 1.17.2 | 2026-12-29 | **A segment on an engine with no measured speed shows no ETA until it has progress (#659).** The §4A.10 baseline still used the 16.7 characters per second default that 1.7.1 removed elsewhere, so a segment at 0% could show a made-up countdown. `seconds_per_char` no longer accepts a default rate at all. An engine with render history now takes its baseline from its recorded samples, looked up once per segment; before, the default stood in there too, because renders store samples and not a speed setting. The chapter ETA is unchanged. |
| 1.17.1 | 2026-12-27 | The demo's site mockup is deleted: it is no longer a source, and §7A no longer points to it as a reference implementation. |
| 1.17.0 | 2026-12-27 | **Bars, countdowns and highlights hold while the queue is paused (#672).** New §3.6. With no pause nothing changes. |
| 1.16.3 | 2026-12-27 | Corrections: §4A status states what is not wired; `studio_job_event` is not on the wire; render monitor status; source path. |
| 1.16.2  | 2026-12-27 | **The Cast highlight uses the segment's steadied ETA (#566, amends §7 H5).** A live `active_segments_map` entry carried the raw observed ETA (blank at 0%, then extrapolated from the first sentence), so the text fill raced to 99% and sat there. It now carries the §4A.10 value the segment's own `segments.progress` frame shows. The chapter bar, chapter ETA and wire shape are unchanged. |
| 1.16.1  | 2026-12-24 | **Source move only (#194, LF-6).** The §4A kernel, `ProgressService.enrich()` with its per-segment baseline-confidence helper and the pool-cap lookup, moved verbatim from `progress/service.py` to `progress/enrich.py` and is mixed into `ProgressService` as `EnrichMixin`. Callers still call `enrich()` on the service; no math, lock or output changed. |
| 1.16.0  | 2026-12-24 | **A mixed chapter shows a countdown again, from each line's own engine speed (#597).** The fan-out dispatch ETA (§2.6 note) for a chapter whose engine declares `delegation_only` sums each engine's own estimate over its lines still to render (`queue-jobs.md` §8.4); one engine with lines left and no history means no countdown. The frame, the queue bar's determinate fill and the countdown display are the ones single-engine chapters use; only the number's source differs, and its live decay follows each line's engine time. Single-engine chapters are unchanged. |
| 1.15.1  | 2026-12-24 | **Surface rename only (#589).** The Queue popover is gone; the queue slide-out took its place and draws the Queue page's own `QueueItem` bar (`PredictiveProgressBar`), so the chapter-level bar has one implementation on both surfaces. No progress, floor or ETA code changed. |
| 1.15.0  | 2026-12-23 | **A queue bar resumes where it was when its surface reopens; a finished job never pulses a line as preparing (#563, #562).** (1) #563: `progressMemory` moved to its own module (`progressMemory.ts`) and now outlives the bar. A bar unmounted while its run is still active keeps its floor (COR-F-5's unmount eviction is reversed), so the Queue page or the Queue popover reopened mid-render starts at the last shown value instead of 0 until the next backend update. Growth stays bounded by the 100-entry cap, which now evicts the least recently written run first, so a live bar's floor is never the one dropped. A terminal status still evicts the run's floor, and a new run (new `started_at`) gets its own key. (2) #563: the Queue popover reads the further of the queue row's and the jobs store's `progress` (as the Queue page row does) and floors it at the shared `progressMemory` value for the same run, then records its own reading there, so both surfaces show one value (queue-jobs §10.3). (3) #562: the editor's preparing set (`selectPreparingSegmentIds`) is empty unless the chapter's render is live or its completion handoff is still playing. A finished job can still carry a `preparing` map entry from before the backend cleanup (queue-jobs 1.33.0), and the editor selects finished jobs too, so a line that rendered fine kept pulsing, even after a reload. |
| 1.14.0  | 2026-12-23 | **Shell surfaces renamed (#534).** `RailBookBlock` is gone; its chapter glance is the book toolbar subtitle (`summarizeChapterProgress`, "N of M chapters rendered, K rendering": only `preparing`/`running`/`finalizing` count as rendering; waiting jobs are not counted). The chapter-level bar surfaces are the Queue popover (a native `<progress>` from `job.progress`, shown only once the job has started) and the Queue page, which replaced the queue drawer and the Activity page. No new signal, no estimated value. |
| 1.13.0  | 2026-12-15 | **Queued and parked chapters read as waiting, never as rendering (owner-approved wording).** A job that has not started (`queued` or `waiting_for_resources`, which includes every pending job while the queue is paused) shows: one status word per Book-page row (`ChapterTable` hides the progress bar's own lowercase label for these; the bar's right-hand "Queued" stays); a still queued-clock `StatusOrb` (no `Loader2` spinner, no "Rendering..." tooltip, no running ring); `RailBookBlock` counting it as "N queued" and only `preparing`/`running`/`finalizing` jobs as "N rendering"; and a small "Waiting to start" line under the title of a parked (`waiting_for_resources`) row in the Global Queue Up Next list. No new signal, no progress value invented. |
| 1.12.0  | 2026-08-27 | **§7A render monitor is now batch-granular, never sentence-granular (owner ruling, `glossary.md` 1.1.0 — "segment batches are as fine grained as this gets").** `useSegmentInventory.ts` (`frontend/src/hooks/`) now aggregates the per-span merge into one `SegmentRenderMonitorSegment` per **render batch**, using `ScriptViewResponse.render_batches` (already computed server-side by `get_script_view_payload`, same grouping rule as the real synthesis-time `build_chunk_groups` — no new backend endpoint or schema change needed). A batch's phase is `'failed'` if any member span failed, else `'rendering'` if any member is live, else `'done'` only when every member is done, else `'preparing'`; its progress is the char-weighted fraction across members (same math as M1); `batchSpanIds` is returned alongside so a caller can resolve a batch id back to its member span ids. `SegmentRenderMonitor`, `SegmentBlockRow`, and `SegmentPeekStrip` are unchanged (they were already generic over whatever `segments` array they're handed) — the whole fix is upstream, in what the hook hands them. `QueueItem.handleSegmentRetry` now retries every span in the clicked batch (`api.generateSegments(batchSpanIds[batchId])` — the existing multi-id generate endpoint already accepted several ids in one call; that call **was** the batch-retry capability, it just wasn't being fed a batch's full member list before), not just the batch's leader span. All user-visible copy ("Segment detail (N)" → "Batch detail (N)", per-segment aria-labels, the milestone `aria-live` announcements) now says "batch", never "segment" — new invariant **M6**. |
| 1.11.0  | 2026-07-16 | **`StatusOrb` adopts the §2.7 preparing tier + shows the live segment arc during active renders (PR 01, closes the deferred W-MIX visual-check item).** The chapter `StatusOrb` (`frontend/src/components/ui/StatusOrb.tsx`) previously collapsed to the running spinner (`Loader2 .animate-spin`) for any active job, indistinguishable from the model-load window, and its completed-vs-total segment arc rendered only in idle "stable" states. Two changes: **(1) preparing tier** — a live job whose signal is preparing (same predicate as `useStudioChapter`: `reason_code ∈ {SEGMENT_PENDING, LOADING_MODEL}` or `indeterminate === true`) now renders a distinct dimmed, spinner-less orb: a static center dot + a calm dimmed ring pulse (`orb-preparing-pulse`, opacity band 0.35→0.65, `.is-preparing`), tooltip "Preparing… loading voice model". Precedence sits **above** the running branch (both are true during the load window). Derived entirely from fields already on the `Job` the orb receives — no new signal, no call-site prop threading. **(2) live segment arc** — the existing `--accent` progress arc (real `doneSegments/totalSegments`, a discrete manuscript count, not a fabricated progress value) now also renders during `running` and `preparing`, not only idle; it reflects last-known done/total and does not animate a fake advance during the indeterminate window (no-fabrication holds). Reduced motion: the orb pulse rides the same essential-state exemption as the ScriptView preparing pulse (re-enabled in `base.css` as a calm opacity breathe, no movement). No backend/wire/ETA change. |
| 1.10.3  | 2026-07-11 | **§4A.11 wired onto the wire (W-PAR task 013 — was "utility only, not yet wired" since 1.9.0).** `ProgressService` maintains a per-job `BracketedEtaTracker`, fed at the existing SEGMENT_SAVED transition inside `publish()` — pool key = the job's `engine_id` (now threaded through `publish`/`orchestrator_publish._publish`, previously never passed), `chars_completed` = the segment's `active_render_group_weight`, `wall_seconds` = a per-segment start-time stamp taken at first observation in `enrich()`. The resulting `eta_low_seconds`/`eta_high_seconds`/`eta_display` ride the `chapters.progress` frame (see `live-events.md` 1.9.7) once a job's tracker exists (after its first real segment completion); before that, the fields are entirely absent — never emitted as `null` placeholders pretending to be data. The no-fabrication guard holds end-to-end: `eta_display == "estimating…"` with both bounds `None` until >= 3 completions, verified by a wire-level test (`tests/orchestration/test_bracketed_eta_wiring.py`). Cap=1 parity unaffected — `eta_seconds` computation (§4A.8/§4A.4 above) is untouched; the pinned `test_eta_bracket_and_engine_cap.py::TestBracketedEtaCap1Parity` tests still pass. Known limitation (flagged, not fixed here): a pool's declared cap resolves to `1` (conservative fallback) until `_resolve_pool_cap` can read that engine's manifest — a genuinely parallel render can still show a collapsed single-value ETA for the first segment of a not-yet-cached pool. The render-monitor bracket-display UI itself remains separate follow-up work. |
| 1.10.2  | 2026-07-11 | **§7A `SegmentRenderMonitor` on the Activity page hydrated from real data (W-PAR task 008) — no longer 100% fixture-fed.** New `frontend/src/hooks/useSegmentInventory.ts` fetches the active job's chapter `GET /chapters/{id}/script-view` once and merges each span with the live `active_segments_map` entry for its id (present → real phase/progress/char_count; absent → `'done'`/1 if already rendered, else `'preparing'`/0 — SegmentRenderMonitor's own idle state, not a new invented phase). Backing wire change (`live-events.md` 1.9.6): `active_segments_map` entries now carry a real per-segment `char_count` (never the render-group's combined total — see that changelog row) and a `'failed'` phase for a genuinely retry-exhausted segment. `ActivityPage.tsx` still gates this behind `useDevMode()` for this task (removing the gate is a later step once verified live, per the roadmap). |
| 1.10.1  | 2026-07-06 | **`eta_updated_at` dedupe was computed but silently dropped at the wire (found double-checking 1.10.0 against a fresh owner render capture).** `ProgressService.enrich()` already computes the §4A eta_updated_at dedupe correctly (reuse the previous anchor when `eta_seconds`/`progress` are unchanged) into its own payload dict, but `app.api.ws.broadcast_job_updated` never extracted `eta_updated_at` from that enriched payload and never passed it to `build_chapter_progress_event`, which silently falls back to `time.time()` when neither `eta_updated_at` nor `updated_at` is given. Invisible before 1.10.0 because `eta_seconds` was never positive for an extended multi-tick `preparing` window; the chapter-dispatch-ETA fix makes it positive for tens of seconds while children tick repeatedly (`_on_child_segment_tick`, `skip_job_updated=True`), exposing it: the queue bar's determinate fill re-anchored its end-time forward on every map-only tick instead of counting down — observed live as a countdown that never seems to move. Fixed: `broadcast_job_updated` now extracts `_enriched_eta_updated_at` and threads it into `build_chapter_progress_event`. |
| 1.10.0  | 2026-07-06 | **Concurrent fan-out reconciliation (owner report): chapter-level dispatch ETA restored + N-way per-segment animated text fill (amends §2.6 W-MIX-LA note, §7 H5).** Two fixes for regressions the `ENGINE_CLASS_ADMISSION` concurrent fan-out exposed. **(1) Chapter-level dispatch ETA for fan-out parents.** The fan-out parent (`ChapterSynthesisTask`, `is_chapter_fanout`) bypasses `_dispatch_segment`, which was the only emitter of the proactive chapter-scope `pre_load_eta` frame — children still compute group-scoped frames but publish them EPHEMERALLY (segments.progress only, no durable job write; the frame carries no `active_segment_id` so the parent's live-map tick drops it too). The parent job's `eta_seconds` therefore stayed null through `preparing` and the queue bar's §2.6 determinate fill never engaged ("stuck on preparing"). `_dispatch` now publishes a durable chapter-level `pre_load_eta` frame (`status="preparing"`) just before the fan-out: `eta_seconds = calculate_chapter_startup_eta(total_group_chars, calibrated_cps, group_count, calibrated_overhead) + cold_load_term`. The load term is included only when the TTS server reports the engine cold AND `expected_model_load_seconds` DB history exists (unchanged §2.6 rule); a WARM engine's dispatch ETA carries no preparing time (owner design) — this widens the pre-fan-out behavior, which emitted the frame only when cold (the single-dispatch `_dispatch_segment` path is unchanged and still emits only when cold). No-fabrication holds: no calibration history → no frame, `eta_seconds` stays null. Char weights come from the parent's own chunk groups (B9). **(2) H5 generalized to N concurrent segments.** The map-driven text-fill path (`useStudioChapter.chapterRenderRenderingBatchProgressById` reading `active_segments_map`) fed RAW `entry.progress` to ScriptView — stepping only on real ≥1% frames, so the highlight jumped between percents (H5 violation; the legacy feedback loop via the single bar's `onDisplayProgress` is single-lane by construction). New `useAnimatedSegmentProgress` hook: one independent lane per segment id, reusing the bar's existing lane math (`resolveEndAtMs`/`getLaneProgress`, same 250 ms `tickMs` cadence), anchored per segment at its latest real (progress, eta) and interpolating between frames; the backend value is the authoritative floor; no positive ETA → the lane holds (no invented velocity); `preparing`-phase entries do not animate (§2.7). Each segment filters the shared stream by its own id — a frame for one segment never disturbs a sibling's in-flight animation. |
| 1.9.0   | 2026-07-03 | **§4A.11 — bracketed throughput ETA under parallelism documented (W-PAR task 007).** `BracketedEtaTracker` (rolling-throughput / bottleneck-pool model, cap=1 parity, `"estimating…"` no-fabrication guard) is implemented and unit-tested but explicitly marked **not yet wired** into `enrich()` or any live frame — see `live-events.md` 1.9.3 Known gaps §7 for the matching honest-gap note. Documents the target contract for the follow-up wiring task rather than describing aspirational live behavior. |
| 1.8.4   | 2026-07-02 | **End-game ETA honesty (owner render job-47213119, mixed 4-group): three fixes so the chapter display "transitions from estimation to actual" all the way to the finish.** (1) **§4A.4 ceiling velocity is now recency-weighted** (`EtaSampleRing.weighted_mean()`, linear oldest=1…newest=n weights; `cv()` keeps flat statistics). The flat-mean ring still contained fast early-Voxtral samples after the engine switch (~3.7× the true recent rate), so the re-applied ceiling (1.3×remaining/velocity ≈ 2.1s) clipped the CORRECT §4A.3-composed end-game ETA (2.68–2.84 → would round to 3, matching the segment truth and reality) down to 2. The composition math was right; its input velocity was stale. Engine-agnostic — no engine-ID branching. (2) **§4A.2's "monotone-rising in progress" is now ENFORCED for the chapter-level `eta_confidence`** via a running→running per-job floor (mirrors the §2.5 progress floor; queued/requeue and terminal resets unchanged; per-segment confidence NOT floored per B12). Owner design 2026-07-02: chapter confidence is ONE steady estimation→live ramp across the whole chapter — segment boundaries and per-frame cv spikes must not make it bounce (observed live: 0.50→0.63→0.33→0.20 early, 0.98→0.94 dip at the last segment boundary). (3) **Frontend `clampSlope` collapsed-anchor recovery**: the countdown free-runs the last anchor between backend frames (no backend heartbeat exists — emission is engine-tick-driven); after a 6s silent gap the anchor collapsed to ~1-2s and the corrective +5-7s extension was capped at prevDuration×slopeCap (≤4×) — crawling for several frames while backend frames said 7-8s. The UPPER cap base is now floored at `MIN_SLOPE_CAP_BASE_MS`=2500ms so high-confidence extensions snap; the lower bound keeps raw prevDuration (shrinks unaffected, no minimum inflation). Known residual (documented, not fixed): no proactive heartbeat during engine stalls — a stalled segment tail still produces wire silence; tracked as a W-MIX-LA 007 note. |
| 1.8.3   | 2026-07-02 | **Live G0 re-check fixes (owner render job-3ee72dea): four gaps between the 1.8.0 contract and the code.** (1) **enrich() preparing-ETA gate realigned to amended I10:** the kernel still nulled `eta_seconds` for every non-`running` status (1.4.3 behavior), so the orchestrator's proactive `pre_load_eta` frame reached the wire with `etaSeconds: null` while the plugin's Path-B frame kept its ETA — inconsistent producers. Now only `queued` suppresses; a real incoming observed ETA on `preparing` survives (calculated stays running-gated). (2) **Job-level (sid-less) `MODEL_LOAD_STARTED` no longer skips the LOADING_MODEL publish.** The dispatch-time cold load carries only the task_id and no segment is announced yet, so the `if sid` gate dropped the frame entirely — the whole ~25s load window had NO loading signal (no `indeterminate`, no reconciled ETA, no segment for the text preparing pulse; the owner-observed "text no longer pulses in preparing" regression). The frame is now always published, attributed (UI-only) to the first render group's leader, with `status="preparing"` before START_SYNTHESIS (durable-status honesty) and `"running"` after (INV-1 mid-chapter). Render-timing/stats attribution still requires a real marker sid. (3) **§2.5 server-side monotonic floor for running→running progress:** the plugin's completion-path update published progress 0.91 after the orchestrator's 0.99 (visible backward correction right before done); enrich() now clamps a running frame's progress to the previous running frame's floor (requeue/recovery reset paths unchanged). (4) **`indeterminate` is cleared explicitly, not by omission:** frontend overlay merges retain the last present value, so the flag stuck `true` after the load window (observed on the done job record). Terminal frames and the START_SYNTHESIS running frame now carry `indeterminate: false`; builders forward explicit `False`. |
| 1.8.2   | 2026-06-29 | **§4A.3 formula coefficient fix + int→round truncation fix.** The §4A.3 composition formula in `ProgressService.enrich()` had a coefficient-sum bug: `composed_eta = w_seg × seg_eta + (1−w_seg) × (blended_residual_fraction × bounded_eta)` where `blended_residual_fraction = (1−share) + share×(1−c)`. When `share=1` and `c=0.2`, this gives coefficients `0.2 + 0.8×0.8 = 0.84 < 1` — the formula discounts the total ETA for intermediate confidence values, causing the chapter ETA to drop below the active-segment ETA near the end of a chapter (reproduced: p=0.94, bounded_eta=2, seg_eta=3, c=0.2 → displayed 1s instead of 2s). The correct formula is a pure trust-weighted blend with coefficients that always sum to 1.0: `composed_eta = w_seg × seg_eta + (1−w_seg) × bounded_eta`. Also fixed `int(bounded_eta)` truncation to `round(bounded_eta)` at the final sanitization step — `int(1.88)=1` but `round(1.88)=2`. Formula text updated at §4A.3. |
| 1.8.1   | 2026-06-29 | **§4A.3 share uses TRUE remaining work (code realigned to the spec formula).** `ProgressService.enrich()` computed the §4A.3 share as `active_render_group_weight / (total_render_weight − completed_render_weight)` — i.e. the active segment's FULL weight over a denominator that still counts the active segment (because `completed_render_weight` lags until `SEGMENT_SAVED`). At a segment boundary a *finishing* non-last segment (whose `active_segment_eta_seconds → 0`) therefore got a large share and dominated the composition, collapsing the displayed chapter ETA toward ~0/1 even though later segments had not started — the "stuck at 100% before the last segment renders" / "ETA scoped to the first segments" bug. The spec formula (§4A.3) already specified `share = remaining_in_active_segment / remaining_total`; the code now matches it: `remaining_in_active_segment = active_w × (1 − active_segment_progress)`, `remaining_total = remaining_in_active_segment + not_yet_started_weight`. A finishing non-last segment → `share → 0` (chapter ETA holds the whole-remaining §4A.8 value); a segment that IS all remaining work → `share → 1` (still fully dominates, per the owner-acceptance tests). §4A.8 itself was unaffected (the predicted→observed crossfade was verified correct). Made §4A.3's `remaining_total` definition explicit to prevent re-drift. |
| 1.8.0   | 2026-06-29 | **Positive ETA always wins + W-MIX-LA load-aware ETA + group-aware chapter ETA + queue-bar determinate fill during preparing (amends I10 / §2.6 / §2.7).** Four related reconciliations: **(1) Positive ETA always wins in all non-terminal states (I10 rewrite).** A real positive `eta_seconds` renders a determinate countdown in **every** non-terminal state, including `running + indeterminate` (the model-load window). The `LOADING_MODEL` / `running+indeterminate` frame **MAY carry a positive `eta_seconds`** (synthesis remaining + decaying load remainder), so the countdown keeps ticking through the load; it is null only when no model-load history exists (then the busy label shows). The former invariant "A frame MUST NOT carry `indeterminate: true` together with a non-null `eta_seconds`" is **removed** — this combination is now intentional and expected. **Rules (updated):** **queued** — never shows a countdown (unchanged); **preparing with no ETA** — indeterminate / "Preparing…", no number; **preparing with a positive `eta_seconds`** — shows the countdown; **running + indeterminate + positive `eta_seconds`** (NEW) — shows the countdown; **indeterminate with no/zero ETA (any status)** — shows the busy label only, no number. Display gate: `(!busyStatusText || displayedRemaining > 0)`. No fabricated ETAs (no-fabrication principle still holds). **(2) W-MIX-LA load-aware ETA (§2.6 / §2.7 / §4A.8).** The backend incorporates expected model-load time into the chapter/queue ETA at two points: at dispatch start, when `model_warm=false` per the TTS-server `/health` response AND DB `expected_model_load_seconds` history exists, a proactive `preparing` frame (`reason_code="pre_load_eta"`, `status="preparing"`) carries `eta_seconds = synthesis_remaining + load_term` (positive, pre-factored, NOT indeterminate); then when the real load marker fires (`MODEL_LOAD_STARTED`), the load term is reconciled — `eta_seconds = synthesis_remaining + decaying_load_remainder` — and the frame is `running + indeterminate + positive eta_seconds`. The load term clears at `START_SYNTHESIS` so subsequent synthesis frames carry only synthesis-remaining time (no double-count). The load term is **display-only** — it never enters recorded `synthesis_duration_seconds`, `cps`, or `model_load_seconds` stats. **(3) Per-tick chapter ETA stays the §4A.8 observed-rate remaining.** The per-`SEGMENT_PROGRESS`-tick chapter ETA is `observed_remaining_seconds(progress=grouped_progress)` = `elapsed × (1 − p)/p` (whole-chapter, self-correcting — a slow render grows the ETA — with an early blend toward `expected_duration` for `p < 0.15`); it is the "observed" term feeding enrich()'s §4A.8 crossfade. (A briefly-shipped group-aware/calibrated-cps per-tick variant was reverted because the fixed calibrated rate could only shrink and broke the §4A.8 self-correction.) Inter-group overhead is still added at group boundaries by the `SEGMENT_SAVED` re-anchor (`calculate_chapter_remaining_eta`). Amends **I10**; adds `sources` entries for `app/orchestration/scheduler/orchestrator_helpers.py` and `app/orchestration/scheduler/eta.py`. **(4) Queue-bar determinate fill during preparing (§2.6 global-queue-bar fill rule).** The global queue bar (`checkpointMode='queue'`) previously showed an indeterminate pulse during `preparing` even when a positive `eta_seconds` was present, then jumped to ~38% fill when status flipped to `running` (hidden catch-up). Now: as soon as a positive `eta_seconds` is present the queue bar renders a **determinate predictive fill** that begins near 0% at ETA-arrival and advances continuously through `preparing → running` with no jump (same ETA end-time anchor on both sides of the boundary). Segment and chapter bars (`checkpointMode='segment'`/`'default'`) are **unaffected** — they keep the indeterminate-pulse behavior during preparing. Implementation: `preparingIndeterminate = false` when `checkpointMode === 'queue'` + finite positive `etaSeconds`; tick loop activated for same condition. |
| 1.7.1   | 2026-06-28 | **No fabricated numbers shown as real (owner directive).** The §4A.8 *calculated* ETA requires a REAL calibrated `seconds_per_char`; the `DEFAULT_BASELINE_ENGINE_CPS = 16.7` fallback (added in 1.4.1 / 003b) is removed everywhere it produced a user-facing number — `ProgressService.enrich()` cold ETA, `estimate_active_segment_eta_seconds`, `StudioTask.get_expected_duration`, and the `SEGMENT_SAVED` re-anchor. With no calibration history there is now **no calculated ETA**: cold frames carry `eta_seconds: null` until real observed throughput exists (the first `[PROGRESS]` tick), rather than a made-up countdown — a brief no-ETA window on a never-before-run engine that self-corrects on the first update. Also removed two other fabricated values: chapter `grouped_progress` now reports the TRUE synthesis fraction (clamped < 1.0 until terminal reconciliation forces 100%) instead of an arbitrary ×0.90 "stitching reserve" scale; and voice-sample tasks no longer publish a placeholder `finalizing ≈ 0.9` progress. Amends **B10**; reverses the 1.4.1 cold-ETA-from-baseline note (the spec body already specified a *calibrated* rate — this realigns code to that intent). |
| 1.7.0   | 2026-06-28 | **Segment block-fill / render-monitor presentation (§7A).** Documents the additive per-segment block-fill that sits *beneath* the chapter aggregate bar — the "render monitor" (BitTorrent-style) whose full design lived in the render-monitor plan and which is validated by a demo reference mock (`frontend/src/demo/stages/siteMockup/SegmentRenderStrip.tsx`). Binding rules (new invariants **M1–M3**, §8): block widths are char-weighted (a manuscript map, not render-time); the aggregate % MUST be derived from the same char-weighted segment sum (done chars + partial rendering chars ÷ total chars), never an independent counter, so the two layers can't drift (M1, cross-refs **B9**); at most `cap` segments active at once (per-engine cap); in-progress reads as a **teal track with the blue fill advancing over it** (owner, 2026-06-28); failure MUST NOT be conveyed by hue alone — a pattern/icon is required for color-blind accessibility (M2); reduced-motion gates the animation at the **timer level**, not just CSS (M3); dual-layer a11y (decorative `aria-hidden` block field + milestone `aria-live` + a queryable segment table as the real keyboard surface); degrade-by-count thresholds. The interim Phase-1 surface remains the existing per-segment bars lighting up in parallel (W-PAR task 006). |
| 1.6.0   | 2026-06-26 | **Segment-granularity preparing tier + per-group (running) load window (§2.7, W-MIX W4).** During a *running* mixed render a later group's model load is a per-group load window: durable `status` stays `running` (INV-1), the frame carries `reasonCode=LOADING_MODEL` + `indeterminate=true` + cleared ETA, force-emitted. Suspension fires only on the active engine's real load marker — the `SEGMENT_PENDING` announce is ETA-neutral, so warm renders don't flash. Frontend: the active segment renders a `preparing` tier (`data-render-status="preparing"`, precedence over rendering, no render cursor, excluded from the rendering set); the segment bar reads "Preparing… / Loading voice model…", is indeterminate, shows no countdown, and the synthetic 120 s lane is suppressed (reasonCode guard); generic indeterminate bars read "Preparing…". ETA suspends then resumes fresh at engine confirmation. No new wire field — threads `reason_code`/`indeterminate`/`loadingElapsedSeconds`. |
| 1.5.0   | 2026-06-19 | **Segment ETA decay-handoff + per-segment confidence (§4A.10).** Two segment-track fixes in `enrich()`. (1) **Segment ETA decay (B11):** the per-segment ETA (`active_segment_eta_seconds`) was raw `remaining_from_update` — noisy early, making the per-segment bar surge then stall. It now blends a grounded baseline (`seg_chars × seconds_per_char`, where `seg_chars = active_render_group_weight`) with the live observed estimate on the implied-total axis, weighted `w_base = c_base × (1 − p)` per the owner's law; `c_base` is the baseline's historical maturity `min(engine_sample_count / N_MATURE, 1)`, fixed per segment. New pure helper `decay_segment_eta()`; new reader `app.db.performance.engine_sample_count`. Only the emitted segment ETA changes — the §4A.3 chapter composition still reads the raw observed value. (2) **Per-segment confidence (B12):** `segments.progress` frames carried the chapter-level `eta_confidence` (rose monotonically across the whole chapter, never reset). They now carry the per-segment `seg_confidence` (from the segment-keyed ring, surfaced via `active_segment_eta_confidence`), resetting per `segment_id`; a saved segment reports `confidence = 1.0`. Added §4A.10, invariants **B11/B12**. |
| 1.4.5   | 2026-06-19 | **Segment bar honors backend status (fixes slow-start highlight).** The `segments.progress` projector (`frontend/src/utils/segmentsProgressProjector.ts`) previously rewrote the backend segment status `running`→`preparing` whenever `activeSegmentProgress <= 0 && reasonCode !== 'START_SEGMENT'` — an obsolete heuristic from when the backend emitted pre-synthesis `preparing`. That manufactured `preparing` made `resolveEndAtMs` return null (I10), so the segment progress bar + text-highlight could not build a predictive lane and didn't animate until progress first exceeded 0 (the "slow start"). The projector now **honors the backend status**, projecting `preparing` only for an explicit load window (`reasonCode === 'SEGMENT_PENDING'` or `indeterminate`); a true running 0% start (START_SEGMENT / `[PROGRESS] 0%` / the START_SYNTHESIS sync) keeps `running` and animates from the first frame. (The `predictive` prop is a no-op for animation — lane motion is gated by status + ETA, not that flag.) |
| 1.4.4   | 2026-06-19 | **Finite-display invariant (I11).** The bar rendered `NaN%` (raw optional `job.progress` from RailBookBlock → non-NaN-safe `clamp01`) and `NaN:NaN` in the ETA countdown (NaN `eta_seconds` slipped through `resolveEndAtMs` because `typeof NaN === "number"` and `NaN < 0` is false). `clamp01` now collapses non-finite to 0; `getLaneProgress` guards NaN duration; `resolveEndAtMs` finite-guards every numeric branch; `displayedRemaining` is null for a non-finite end time; `RailBookBlock` defaults `progress` to 0. New invariant **I11**. |
| 1.4.3   | 2026-06-19 | **Determinate ETA gated on `running` (I10).** Fixes the captured bug where a chapter render emitted `eta_seconds: 57` during `queued`/`preparing` — before `[START_SYNTHESIS]`, across the ~21s XTTS model cold-load — anchored to queue time, then re-anchored at synthesis start, making the bar "jump"; one preparing frame even carried `indeterminate:true` AND `eta_seconds:57` together. `enrich()` now suppresses both the §4A.8 calculated ETA and any incoming observed ETA for non-`running` statuses (nulling `eta_seconds`/`eta_basis`/`estimated_end_at`/`eta_updated_at`); the cold ETA appears at the first `running` frame (START_SYNTHESIS), correctly anchored. Generalized §2.6 (window boundary corrected from `[START_SEGMENT]` announce to `[START_SYNTHESIS]`/first `[PROGRESS]`; new determinate-ETA-only-at-`running` bullet), added §4A.8 I-blend-gate, invariant **I10**. Frontend `PredictiveProgressBar.resolveEndAtMs` enforces the same gate defensively (no countdown for `queued`/`preparing`). Supersedes the 1.4.1 "cold/sparse frames emit non-null ETA" note, which now applies only at `running`. |
| 1.4.2   | 2026-06-18 | **§4A fully shipped; single-source enrich kernel; LOADING_MODEL UX; two-layer floor clarification.** (1) `ProgressService.enrich()` is the single RLock-guarded contract kernel — both producers (Path A `ProgressService.publish` and Path B `broadcast_job_updated`) call `enrich(sample=True)` before building events; snapshot/hydration calls `enrich(sample=False)` (PI6). `compute_progress_confidence` echo deleted; builders fail-loud on `confidence=None` for progress-bearing frames. (2) §4A.2 numeric confidence (variance × completion × freshness, §4A.5 cold-start maturity factor via `n_samples`) implemented and wired. (3) §4A.3 share-weighted segment→chapter ETA/confidence composition implemented in `enrich()`. (4) §4A.8 crossfade `crossfade_eta()` and §4A.4 ceiling `apply_eta_ceiling()` active in `enrich()`. (5) Added **§2.5** to clarify the two-layer monotonic floor: server `enrich` provides monotonically-clamped values; client `progressMemory` is the *display* floor authority. (6) Added **§2.6** for the LOADING_MODEL indeterminate window (Task 009). See also `design-docs/decisions/ADR-0012`. |
| 1.4.1   | 2026-06-17 | **§4A.8 crossfade wiring in `enrich()` (003b).** `ProgressService.enrich()` now computes `eta_calculated = remaining_chars × seconds_per_char` from `script_text` + `engine_id` in the payload (falling back to `DEFAULT_BASELINE_ENGINE_CPS=16.7`) and crossfades it with the incoming observed `eta_seconds` via `crossfade_eta()`, then applies the §4A.4 mechanical ceiling via `apply_eta_ceiling()`. Cold/sparse frames (no incoming `eta_seconds`) with a `script_text` payload now emit a non-null, bounded `eta_seconds`. ETA is null only when both calculated and observed are unavailable. Terminal clearing and the sample=False invariant are preserved. `eta_basis` is set to `"calculated"` when only the baseline is used, `"remaining_from_update"` when an observed value contributed. |
| 1.4.0   | 2026-06-17 | **ETA confidence redesign (target contract; implementation in progress).** Added §4A: a single backend-authoritative numeric `eta_confidence ∈ [0,1]` (deprecating the coarse `"stable"/"estimating"/"done"` string) with a three-term formula (variance × completion × freshness) that is **monotone-rising in progress**; §4A.3 segment→chapter **share-weighted** ETA/confidence composition (a confident late segment dominates; NOT a product); §4A.4 **convergence-to-zero** invariant (countdown ≤ mechanical remaining bound, forced to 0 at completion); §4A.5 variance MUST NOT punish a converging ETA; §4A.6 field/transport conformance — `eta_confidence` numeric must be consumed (today ignored by `live-jobs.ts`), `active_segment_eta_seconds` must be consumed (today dropped), and the undocumented flat `studio_job_event` transport must be documented in live-events.md. New invariants I7–I9, B4–B6. §2.3 cross-referenced to §4A.3. |
| 1.3.4   | 2026-06-16 | Drift corrections: §6 rewritten — `predictiveProgressBarDebug.ts` exports a pure snapshot builder gated by the caller's `onDebugSnapshot` callback, not logging helpers or a `__DEV__` guard; §3.4/I4 scoped to the `done` (completed) transition only — `doneTransitionPendingRef` is never set for `failed`/`cancelled`, and is cleared on done-transition init, not at DOM dismissal; §3.4/§5 terminal animation and eviction clarified — only `done` runs the 500 ms interpolated completion animation, `failed` snaps to `localProgress:1` and `cancelled` snaps to `localProgress:0` with no hold, `progressMemory` eviction fires immediately on any terminal status |
| 1.3.3   | 2026-06-13 | Staleness fix: chapter-bar surface clarified to "queue drawer and Activity page" (§2.3); §7 note that the segment-handoff fill applies to whichever ScriptView mode is active (book view — primary — or script view), not script view only |
| 1.3.2   | 2026-06-11 | H7 re-labelled defense-in-depth: backend per-job terminal latch (live-events.md 1.4.0) now guarantees no post-terminal non-terminal frames |
| 1.3.1   | 2026-06-11 | H7 strengthened: steady-state failure suppresses late segment inputs (no resurrect after reset) |
| 1.3.0   | 2026-06-11 | H7 added: terminal failure (failed/cancelled) resets handoff queue immediately — no completion animation, no hold |
| 1.2.1   | 2026-06-11 | H4 strengthened: bar mount gate is handoff-aware directly; bridge alone is insufficient |
| 1.2.0   | 2026-06-10 | Remaining-hold rule H6: swaps arriving after early visual completion serve out the rest of the 500 ms hold (§7) |
| 1.1.0   | 2026-06-10 | Segment handoff queue: COMPLETING→HOLD state machine, end-of-chapter animation, 500 ms completion hold (§7) |
| 1.0.0   | 2026-06-10 | Initial canonical spec  |

---

## 1. Purpose

This spec defines:

- How server-side progress values are produced, rounded, and throttled before broadcast.
- The `PredictiveProgressBar` component API: required props, defaults that MUST NOT be relied upon, and lane lifecycle.
- The `useEtaConfidence` hook model: adaptive trust weight, EMA velocity, coefficient of variation, and reset triggers.
- The `done` transition and terminal eviction behavior.
- Conformance invariants that callers and the bar implementation must satisfy.

This spec is the binding reference; code that disagrees with it is a bug in one or the other. Progress broadcast rules are cross-referenced to `design-docs/specs/live-events.md` rather than duplicated here.

> **Visual rendering note (P3):** `StatusOrb` adds icon-insets in the Quiet Studio migration (task 003) — see `design-system.md` §6 for the icon-per-state table and calm-pulse/`.is-running` details. `PredictiveProgressBar` carries `.is-running` calm-pulse on its fill; its P3 terminus icon and uppercase status pill were later removed (design-system.md v1.12.0, owner feedback) as redundant. The progress contract (props, math, lane logic, invariants) is unchanged.

---

## 2. Server-Side Progress Rules

### 2.1 Rounding

Progress values are rounded to **2 decimal places** (`round(v, 2)`) by the backend (`app/orchestration/progress/service.py`) before being stored or broadcast. The frontend MUST NOT re-round values it receives.

### 2.2 Broadcast throttle

A progress broadcast fires **only when progress advances by ≥ 1%** relative to the last broadcast value. Regressive or identical values are dropped silently on the server. This is a server-side guarantee; the frontend MUST NOT assume it will never receive equal consecutive values (network re-delivery, reconnect replays).

### 2.3 Segment vs. chapter progress

**MUST NOT** use a value from `segments.progress` as chapter-level progress. These are different scopes:

| Scope           | Source field        | Used for                           |
|-----------------|---------------------|------------------------------------|
| Segment         | `segments.progress` | Per-chunk synthesis progress only  |
| Chapter / job   | `job.progress`      | Chapter-level bar (queue slide-out and Queue page) |

Callers that render a chapter-level bar MUST source progress from `job.progress` or the equivalent job-level event field. The chapter-level bar surfaces in the **queue slide-out** and the **Queue page**; both render `GlobalQueue`'s `QueueItem` bar and consume the same `job.progress` field and the same per-run display floor (§3.5) (the §7 segment-handoff fill is a separate, ScriptView-scoped display concern).

> **Scope note (1.4.0).** This separation is about **progress**. The **ETA and confidence** are a different concern: a per-segment ETA *does* compose into the displayed chapter ETA via the share-weighted blend in **§4A.3**. Keeping progress scopes separate does NOT mean the chapter ETA ignores the active segment's clock.

### 2.4 Single-source `enrich` kernel (1.4.2)

All §4A math (confidence, ETA crossfade, ceiling, composition) is performed inside `ProgressService.enrich(job_id, payload, *, sample: bool = True)` — the single boot-installed, RLock-guarded kernel. Both live producers (Path A `ProgressService.publish` and Path B `broadcast_job_updated`) call `enrich(sample=True)` before building any event. Snapshot/hydration calls `enrich(sample=False)` (read-only: computes from the current ring state without mutating it). The event builders in `app/api/contracts/events.py` are the single contract authority: `compute_progress_confidence` (the old echo where `confidence ≡ progress`) is deleted, and builders fail loudly when a progress-bearing frame arrives with `confidence=None`.

### 2.5 Two-layer monotonic floor (D5 — client display authority)

The monotonic floor is enforced at **two distinct layers** that serve different purposes:

- **Server layer (`enrich`):** `ProgressService.enrich()` applies a monotonic clamp so that values written to `state.json` and emitted in frames never regress within a job's lifetime. This prevents the backend from broadcasting backward motion.
- **Client display layer (`progressMemory`):** `PredictiveProgressBar` maintains a `progressMemory` map keyed by `persistenceKey`. The per-key highest value recorded is the **display floor** — the bar never visually moves below this value, regardless of what the server sends. This catches reconnect replays, delayed broadcasts, and smoothing overshoots that occur after the server value was already correctly applied.

These two floors are complementary, not contradictory. The server floor prevents invalid state from being broadcast; the client floor prevents already-displayed progress from visually regressing. The client floor is the **display authority** — it is not a signal that the server floor is absent or insufficient.

### 2.6 LOADING_MODEL indeterminate state (Task 009)

During the model-load window — from `preparing` status dispatch until engine confirmation that synthesis has actually started (the first `[START_SYNTHESIS]` or first `[PROGRESS]` marker, i.e. the status transition to `running` — NOT the earlier `[START_SEGMENT]` *announce*, which can precede a multi-second model cold-load) — the backend emits an indeterminate progress frame:

```jsonc
{
  "status": "preparing",
  "progress": 0.0,
  "reasonCode": "LOADING_MODEL",
  "indeterminate": true,
  "loadingElapsedSeconds": <seconds_since_engine_activity_started_at>  // optional
}
```

Rules:

- `indeterminate: true` signals that no determinate progress is available; the frontend MUST render a **pulsing indeterminate bar** and display "loading voice model…" (or equivalent).
- `loadingElapsedSeconds` is an optional float (seconds since `engine_activity_started_at`); it MAY be used for a wall-clock elapsed display but MUST NOT be used to fabricate a determinate ETA.
- `indeterminate` absent or `false` means a determinate frame; the bar reverts to its normal progress-driven rendering.
- **`eta_seconds` on a `LOADING_MODEL` frame (W-MIX-LA load-aware ETA):** a `LOADING_MODEL` frame MAY carry a **positive `eta_seconds`** when the backend has `expected_model_load_seconds` history for the engine. The value is a reconciled sum: `synthesis_remaining + decaying_load_remainder` — counting down through the load so the UI shows a continuous ETA rather than going blank. When no model-load history exists, `eta_seconds` is `null` (and `clear_eta=True`) and the busy label shows instead. The combination `indeterminate: true` + positive `eta_seconds` is **intentional and expected** on these frames (see I10).
- **ETA rules by status (I10 — parallel-render model, 1.8.0 amended):**
  - **`queued`:** always `eta_seconds: null`. No synthesis clock exists; the frontend MUST NOT show a countdown.
  - **`preparing` with no ETA:** indeterminate bar, "Preparing…" label, no countdown. The no-fabrication principle holds.
  - **`preparing` with a positive `eta_seconds`** (e.g. `reason_code="pre_load_eta"`, W-MIX-LA): the backend emits a pre-factored `eta_seconds = synthesis_remaining + load_term` when the engine is cold and DB load-history exists. The frontend MUST display the countdown immediately — it MUST NOT suppress it.
  - **`running` + `indeterminate` (per-group load window, §2.7) + positive `eta_seconds`** (W-MIX-LA): `eta_seconds = synthesis_remaining + decaying_load_remainder`. The countdown wins over the busy label — a real positive ETA renders its number in ALL non-terminal states.
  - **`running` + `indeterminate` + no ETA** (no load history): `eta_seconds: null` / `clear_eta: True`. The frontend shows the "Preparing…" / "Loading voice model…" label with no countdown.
  - **`running` (normal synthesis):** `eta_seconds` is set by `enrich()` per §4A.8; the frontend shows the determinate countdown as before.
  - **General rule:** a positive `displayedRemaining` MUST show its countdown number regardless of whether the bar is also indeterminate; the busy status label is only shown when there is no positive ETA.
  - The §4A.8 calculated→observed crossfade begins at the first `running` frame after the load window ends (I-blend-gate unchanged). During the `running+indeterminate` window the ETA is the load-aware reconciled value, NOT the §4A.8 crossfade; the crossfade resumes at `START_SYNTHESIS`.
- **Global queue bar fill rule (I10 extension — bar fill, not just number):** for the global queue bar (`checkpointMode='queue'`), a positive `eta_seconds` during `preparing` MUST render a **determinate predictive fill** — NOT the indeterminate pulse. The fill starts near 0 at ETA-arrival and progresses continuously through the `preparing → running` transition with no jump (the ETA end-time anchor is the same on both sides of the boundary). Implementation: `preparingIndeterminate` is computed as `false` when `checkpointMode === 'queue'` AND a finite positive `etaSeconds` is present; the tick loop is also activated for this case so the lane advances in real time. Segment/chapter bars (`checkpointMode='segment'` or `'default'`) are **unaffected** — they keep the existing indeterminate-pulse behavior during `preparing` regardless of ETA. No-fabrication principle holds: only real backend ETAs drive the fill (zero or null → pulse unchanged).
- `expected_model_load_seconds` (a manifest field that would allow a determinate model-load countdown) is **DEFERRED** — do not implement or document it as available. The DB performance record (from prior renders) is the source, not a manifest declaration.
- The initial cold-load frame (before the bridge runs, ~line 460 `orchestrator_helpers.py`) is `status="preparing"`, `indeterminate=True`, `clear_eta=True` — genuinely null, no history looked up yet. The load-aware ETA frames come after the bridge registers the log listener.
- The `LOADING_MODEL` / `running+indeterminate` frame is emitted by `orchestrator_helpers.py` via `ProgressService.publish`. The proactive `pre_load_eta` / `preparing` frame is emitted just before dispatch begins (`_dispatch_segment`, single-dispatch path).
- **Fan-out parents (1.10.0):** a chapter fan-out parent (`is_chapter_fanout`) never routes through `_dispatch_segment`, so `_dispatch` itself publishes the chapter-level dispatch ETA (`_publish_chapter_dispatch_eta`) just before `ChapterSynthesisTask.run()` fans out: a durable `preparing` frame with `reason_code="pre_load_eta"` and `eta_seconds = calculate_chapter_startup_eta(total_group_chars, calibrated_cps, group_count, calibrated_overhead) + cold_load_term`. The load term follows the same cold-check + DB-history rule as above (0 when warm — a warm dispatch ETA carries no preparing time). Unlike the single-dispatch path, the frame is emitted even when the engine is warm (synthesis-only ETA), because nothing else ever writes a dispatch-time ETA on the parent job — children's own `pre_load_eta` frames are ephemeral (segments.progress scope only) and never reach the parent's durable `eta_seconds`. No calibration history → no frame (no fabricated countdown). **Cold with no load time on record (1.17.8):** when the server reports the engine cold and `expected_model_load_seconds` has no history, no dispatch frame is published and the parent's frames carry no `eta_seconds` for that run (1.17.11); a countdown that leaves out a load of unknown length would run out during the load. Progress still moves with each finished line. **Delegation-only chapters (Mixed, 1.16.0):** Mixed has no speed of its own, so the frame's ETA is the sum over engines with lines left of each engine's own `calculate_chapter_startup_eta` plus its cold-load term, from that engine's calibration (`queue-jobs.md` §8.4); any such engine with no history means no frame. The running decay of that ETA is weighted by each line's expected seconds at its engine's speed.
- On the next frame that arrives after model load completes (the `[START_SYNTHESIS]` / first `[PROGRESS]` → `running` transition), `indeterminate` is absent/false and the bar reverts to determinate rendering automatically. The load term is cleared from `load_state` at `START_SYNTHESIS` so subsequent frames carry synthesis-only time.
- §2.6 covers the **initial** cold-load before the first segment (durable `status="preparing"`, the normal `queued → preparing → running` forward path). A model load that occurs **mid-render** for a *later* group of an already-`running` job is the per-group load window in §2.7 — durable status stays `running` there (INV-1), never regressing to `preparing`.

### 2.7 Per-group preparing tier & segment presentation (W-MIX W3/W4)

For a mixed (or multi-group) render that is already `running`, an individual render group can still hit a model-load window when its engine cold-loads (e.g. a later XTTS group). This is a **per-group phase**, not a durable status change.

**Backend emission (W3):**
- The load window is detected from the **active render-group engine's own load marker** (per-active-engine marker resolution, `live-events.md` §"Per-segment ETA clock semantics"). The mixed handler's generic `[ENGINE_ACTIVITY_STARTED]` placeholder resolves to the *job* engine, not the active group engine, and does **not** trigger suspension.
- On the `[ENGINE_ACTIVITY_STARTED]` marker (generic, before model-load confirmation), the orchestrator emits a `LOADING_MODEL` frame with durable `status="running"`, `reasonCode="LOADING_MODEL"`, `indeterminate: true`, `eta_seconds: null` (clear_eta=True — no load history available at this point), and **force-emitted** so the UI flips immediately. Authoritative `progress`/`grouped_progress` is unchanged.
- On the `[MODEL_LOAD_STARTED]` marker (real load confirmed), the orchestrator emits a second `LOADING_MODEL` frame: **if `expected_model_load_seconds` DB history exists**, `eta_seconds = synthesis_remaining + decaying_load_remainder` (positive, W-MIX-LA load-aware ETA, §2.6); **if no history**, `eta_seconds: null` + `clear_eta=True`. The `indeterminate: true` flag is set in both cases. This is the frame that may carry a positive ETA through the load window (I10 general rule: positive ETA wins over busy label in all non-terminal states).
- The `[START_SEGMENT]` **announce** (`SEGMENT_PENDING`) is **ETA-neutral** — it carries `eta_seconds: null` *without* an explicit clear (the prior chapter ETA is preserved, not wiped) and without `indeterminate`/force. Because announce fires for every segment of every render, suspending there would make warm single-engine renders flicker at each segment boundary. Suspension is therefore gated on the real load marker only.
- At engine confirmation (`[START_SYNTHESIS]`), the load term is cleared from `load_state` so subsequent frames carry synthesis-only time. ETA pacing resumes from a **fresh** value via the §4A.8 crossfade (re-anchored from 0, per I-blend-gate), not the stale pre-load ETA.

**Frontend presentation (W4):**
- **Segment span tier.** An active segment whose job phase is preparing (`reason_code ∈ {SEGMENT_PENDING, LOADING_MODEL}` or `indeterminate`) renders a first-class `preparing` tier: `data-render-status="preparing"` (precedence above `rendering`), distinct styling, and **no render cursor** (`SegmentProgressText` is suppressed). The segment is **excluded from the rendering set** (`useStudioChapter.chapterRenderPreparingSegmentIds`, subtracted from `chapterRenderRenderingSegmentIds`).
- **Bar label.** The per-segment load-window bar shows **"Preparing… / Loading voice model…"** (via a scoped `busyLabel`) when no positive ETA is present. If a positive `eta_seconds` arrives on the `MODEL_LOAD_STARTED` frame (W-MIX-LA load-aware ETA, §2.6), the **countdown wins over the label** — the display gate `(!busyStatusText || displayedRemaining > 0)` fires and the number is shown even though `indeterminate: true` is also set (I10 general rule). The shared busy-text helper (`getBusyStatusText`) returns a generic **"Preparing…"** for all *other* indeterminate bars (assembly / export / warm queue rows) — the model-specific wording must not leak onto non-load bars.
- **No synthetic 120 s lane.** `buildSegmentProgressBarProps` receives `reasonCode`; the `SEGMENT_PENDING` guard suppresses the default 120 s ETA seed so the bar is genuinely indeterminate, not a fake countdown.
- **Phase read from signals only (INV-1/INV-5).** The UI distinguishes preparing from rendering purely via `reason_code`/`indeterminate`; it never requires a `running → preparing` durable-status regression. Signals are threaded end-to-end (extract → overlay whitelist → hydration merge → hook → view); no new event field is introduced.
- **Chapter `StatusOrb` (1.11.0).** The chapter-status orb (`frontend/src/components/ui/StatusOrb.tsx`) mirrors this tier: a live job whose signal is preparing (same predicate — `reason_code ∈ {SEGMENT_PENDING, LOADING_MODEL}` or `indeterminate`) renders a **distinct dimmed, spinner-less** orb (static center dot + calm dimmed ring pulse via `.orb-is-preparing` / `orb-preparing-pulse` — orb-scoped, not the bare `.is-preparing` ScriptView uses on body text), precedence **above** the running spinner branch. The orb also surfaces the real completed-vs-total **segment arc** (`doneSegments/totalSegments`) during `running` and `preparing`, not only idle states — a discrete manuscript count, never a fabricated advance during the indeterminate window. Derived from fields already on the received `Job`; no new signal, no call-site threading.
- **Reduced motion.** The preparing pulse is a pure opacity breathe (no movement). It is an essential state cue (WCAG 2.3.3), so it **survives** `prefers-reduced-motion` as a calm slowed breathe rather than freezing — the segment-span pulse (`.script-line.is-preparing` / `.script-render-group.is-preparing`) and the `StatusOrb` pulse (orb-scoped `.orb-is-preparing`) are both re-enabled in the `base.css` reduced-motion block for this reason.

Reduced-motion, INV-1 (monotonic durable status), and INV-5 (preserve existing signals) all hold. Cross-references: `live-events.md` §"Model-load preparing window", `queue-jobs.md` §3.8 (per-group phase vs durable status).

---

## 3. `PredictiveProgressBar` Component

### 3.1 Lane concept

Progress is displayed on a **lane** — a logical unit of work (one rendered segment, one chapter batch). A lane has:

- A `persistenceKey` — unique key; when it changes the bar treats this as a new lane and resets ETA state. The per-key highest displayed value is tracked in the module-level `progressMemory` map and acts as the lane's floor.
- A `startedAt` timestamp — used as an anchor for velocity computation.

### 3.2 Backward-motion / floor props

| Prop                    | Type      | Default                  | Description                                                                 |
|-------------------------|-----------|--------------------------|-----------------------------------------------------------------------------|
| `allowBackwardProgress` | `boolean` | `!authoritativeFloor`    | Whether the bar may animate backward.                                       |
| `authoritativeFloor`    | `boolean` | `false`                  | **Deprecated** — legacy on/off floor toggle. Prefer `allowBackwardProgress`. |

Both props are optional (`?`). `allowBackwardProgress` defaults to `!authoritativeFloor`. Note `authoritativeFloor` is a **boolean toggle**, not a numeric floor value — the actual numeric floor for a lane is the highest value recorded in `progressMemory` for its `persistenceKey`.

**SHOULD** pass `allowBackwardProgress` explicitly on every `PredictiveProgressBar` usage (all production call sites do) rather than relying on the derived default. `authoritativeFloor` is retained only for backward compatibility.

### 3.3 Lane migration (smooth boundary transition)

When the rendered lane changes, the bar runs a `LaneMigration` that interpolates the rendered `startAtMs` / `endAtMs` / `startProgress` from the previous lane to the new lane over a short duration (see `getRenderedStartAtMs` / `getRenderedEndAtMs` / `getRenderedStartProgress`). This prevents a jarring jump at lane boundaries. Note the `useEtaConfidence` hook itself **fully resets** its EMA/samples/trust on a lane change (it does not carry the previous lane's EMA forward) — continuity is achieved at the rendering layer, not in the confidence model.

### 3.4 Terminal lane and `done` transition

When a lane reaches the `done` (completed) status and the previous `presentationState` was an active state (`running`, `processing`, or `finalizing`):

1. `doneTransitionPendingRef` is set to `true` on the render where `presentationState` first becomes `'done'`.
2. The bar holds at its current progress value and plays a 500 ms interpolated completion animation (`COMPLETION_HOLD_MS = 500`).
3. `doneTransitionPendingRef` is cleared when the done-transition object is initialized in the subsequent effect (not at DOM dismissal).

`doneTransitionPendingRef` is **never** set for `failed` or `cancelled` — those statuses render `localProgress: 1` (failed) or `localProgress: 0` (cancelled) with no hold animation and no pending flag.

**MUST NOT** abruptly remove the bar on `done` status without waiting for the completion animation.

### 3.4a The last moment: "Finishing..."

One condition for every surface: the bar displays 100%, its countdown is 0:00, and the job is running (`running`, `processing` or `finalizing`, queue not paused). The row then shows "Finishing..." in place of the estimate, keeping the percent and fill, whether or not the server still counts lines to render. Once shown it stays through a later frame with no estimate. A failed line may read "Finishing..." briefly before the error.

"100%" never sits beside "0:00": a paused or cancelling job in that state shows its percent alone. Under 100% the row is unchanged, even at 0:00, and nothing says "Finishing...".

`QueueItem` records which jobs read this way (`finishingStore.ts`, counted per row, since a job can be on two surfaces). `QueueStats` shows "Finishing..." only when one job is left and it is recorded. A total that has run out otherwise shows nothing.

### 3.5 Floor semantics (`progressMemory`)

When backward motion is disallowed (`allowBackwardProgress` falsy), the bar will not display a value below the lane's floor — the highest value previously recorded for the `persistenceKey` in `progressMemory`. This prevents visible regression when:
- A server broadcast is delayed.
- A reconnect replay delivers an older progress value.
- The predictive model overshoots and then corrects.

The floor is maintained automatically per `persistenceKey`; callers do not pass a numeric floor value.

The floor outlives the bar (1.15.0). It lives in `progressMemory.ts`, keyed by `${persistenceKey}:${startedAt}`, and is evicted only when the run reaches a terminal status or when the 100-entry cap drops the least recently written run. A bar that unmounts mid-render (a queue surface closed, a page left) leaves its floor in place, so the next bar for the same run starts there instead of at the raw backend value. The queue slide-out mounts a fresh `PredictiveProgressBar` each time it opens, so this is what keeps its bar where the Queue page's bar was.

---

### 3.6 Paused queue (the progress clock)

All prediction reads `progressClock.ts`: wall time minus time spent paused. With no pause it is the wall clock. `PredictiveProgressBar`, `useAnimatedSegmentProgress` and the queue total countdown (`QueueStats`) use it, and server anchors (`updatedAt`, `startedAt`, `estimatedEndAt`) are mapped onto it. `estimatedEndAt` is shifted by the offset in force at `updatedAt`. The clock is told the pause state by the Pause button (`useGlobalQueue`), the `queue_paused` event and `/api/home`, which is refetched after a websocket reconnect. A `/api/home` response older than the newest request is ignored. If the server is still starting or the request fails, it is retried every second until it answers ready.

- While paused, bar, countdown and highlight hold. On resume they continue from the same values.
- A server update during a pause (the line in flight finishing) shows at once, never lower than what is on screen.
- The done transition runs on wall time, so a job that ends during a pause still completes.
- A page loaded into a pause cannot know when it began: older timestamps read as the load moment, so the countdown shows the remaining time from the last frame.

---

## 4. `useEtaConfidence` Hook

The hook maintains an adaptive model that gates whether an ETA label is shown and how quickly the displayed ETA changes.

### 4.1 Trust weight `w`

`w` is a scalar in `[0, 1]` that expresses how much the model trusts its smoothed ETA. It is **not** an evidence counter — it is computed each update as:

```
base = max(1 - K * cv, BASE_FLOOR)        // stability-derived base trust
ramp = smoothstepRamp(progress)           // progress-driven ramp (RAMP_START→RAMP_END)
w    = clamp01(base + (1 - base) * ramp)
```

- `base` starts at `ETA_CONFIDENCE.BASE_FLOOR` (the floor that keeps the backend ETA from being fully ignored).
- `ramp` is `smoothstepRamp(progress)` — a smooth cubic of the **progress value**, 0 below `RAMP_START`, 1 above `RAMP_END`. (Not a function of an evidence/event count.)
- `w` is consumed to widen the slope cap and to set the EMA alpha; there is no separate hard "display threshold" constant.

### 4.2 EMA velocity / ETA smoothing

The smoothed end-time is an exponential moving average whose alpha is derived from `w`:

```
alpha = ALPHA_MIN + (ALPHA_MAX - ALPHA_MIN) * w
ema   = emaStep(ema, etaEndRaw, alpha)
```

A low `w` yields alpha near `ALPHA_MIN` (heavy smoothing); a high `w` yields alpha near `ALPHA_MAX` (near-raw tracking). There is no single fixed `EMA_ALPHA` constant.

### 4.3 Coefficient of variation (`cv`)

`cv` is computed by `computeCv(samples, nowMs)` over a ring buffer of `N` end-time samples.

High `cv` (unstable ETA) lowers `base` (`base = max(1 - K * cv, BASE_FLOOR)`), which lowers `w` and so increases smoothing. `cv` feeds a continuous scaling via `K` and `BASE_FLOOR`; there is **no** discrete `CV_THRESHOLD` that hard-hides the ETA.

### 4.4 `clampSlope`

`clampSlope` prevents the displayed ETA from changing too rapidly between renders. The slope cap is interpolated from `w`: `slopeCap = SLOPE_CAP_LOW + (SLOPE_CAP_HIGH - SLOPE_CAP_LOW) * w` — a low-trust (coasting) lane gets a tight cap, a high-trust lane is allowed looser ETA movement.

### 4.5 Stall detection

If no update arrives for longer than `STALL_MS` (10 s) while running, `getStallDecayedW()` decays the trust weight `w` toward 0 (decay factor `max(0, 1 - (stalledMs - STALL_MS) / (STALL_MS * 3))`). This suppresses confidence in the stale ETA, signaling a potential stall without requiring an explicit stall event from the backend.

### 4.6 Reset triggers

The hook resets its full state (ETA sample ring buffer, EMA, base trust, `lastUpdateMs`) when any of the following hold:

| Trigger           | Effect                                    |
|-------------------|-------------------------------------------|
| New `persistenceKey` | Full reset; new lane                   |
| New `startedAt`      | Full reset; task restarted             |
| Status is `done`, `failed`, `cancelled`, **or `queued`** | Full reset |

### 4.7 Constants (`ETA_CONFIDENCE`)

| Constant         | Value   | Role                                                          |
|------------------|---------|---------------------------------------------------------------|
| `ALPHA_MIN`      | `0.15`  | Minimum EMA alpha (heavy smoothing when trust is low)         |
| `ALPHA_MAX`      | `0.85`  | Maximum EMA alpha (near-raw tracking when trust is high)      |
| `RAMP_START`     | `0.55`  | Progress at which the progress-based trust ramp begins        |
| `RAMP_END`       | `0.90`  | Progress at which the ramp reaches 1                          |
| `K`              | `2.0`   | CV scaling factor for base trust (`1 - K*cv`)                 |
| `BASE_FLOOR`     | `0.2`   | Minimum base trust (never fully ignore the backend ETA)       |
| `N`              | `6`     | End-time samples in the CV ring buffer                        |
| `SLOPE_CAP_LOW`  | `1.5`   | Slope cap at `w=0` (coasting, tight)                          |
| `SLOPE_CAP_HIGH` | `4.0`   | Slope cap at `w=1` (trusted ETA, loose)                       |
| `STALL_MS`       | `10000` | No-update stall duration before decaying `w` toward 0         |

These constants are defined in `ETA_CONFIDENCE` in `predictiveProgressBarHelpers.ts` and MUST NOT be duplicated elsewhere.

---

## 4A. Numeric ETA Confidence, Composition & Convergence (v1.4.0 — authoritative)

> **Status:** This section is the binding contract. The §4A kernel (`enrich`) is shipped;
> §4A.2/§4A.3/§4A.4/§4A.5/§4A.8 are active in production. Of §4A.6: the backend emits numeric
> confidence, the string echo is deleted, and item 4 is met by sending progress only through
> the `studio_event` envelope (`studio_job_event` is not a wire frame, see `live-events.md`).
> **Not wired yet:** `PredictiveProgressBar` has no confidence prop and `useEtaConfidence` does
> not seed its `base` term from the backend number (§4A.1, I9), and the envelope builders do not
> carry `eta_basis` or `estimated_end_at` (item 3). §4A.7 empirical evidence is retained for history.
>
> **Why this exists.** Three unrelated "confidence" quantities had accreted: a backend
> status-derived string `eta_confidence` (emitted, gated on, but **never read** by the
> client), an internal frontend trust weight `w` (never displayed), and a separately
> computed displayed percentage. They never composed. A render once "finished" while the
> UI showed ~30 s remaining, because a late, accurate 4 s / high-confidence segment ETA was
> diluted by smoothing and a low chapter weight, and nothing forced the countdown to 0 at
> completion. §4A defines the single model that fixes this.

### 4A.1 One confidence — numeric, backend-authoritative

There is exactly **one** confidence quantity: **`eta_confidence ∈ [0, 1]`**, a float computed
by the backend and emitted on every progress frame at **both** the job/chapter scope and the
active-segment scope. The UI **MUST** display this value directly and **MUST NOT** compute a
second, independent confidence number for display.

The coarse string form (`"stable" | "estimating" | "done"`) is **deprecated** as of 1.4.0 and
replaced by the float. It MAY be retained only as a derived presentational *label* (e.g.
bucketing the float), never as the source of truth.

The frontend trust weight `w` (§4.1) is retained **only** as the internal smoothing/slope
control. Its `base` term **MUST** be seeded from the backend `eta_confidence` so the displayed
confidence and the smoothing trust can never diverge. `w` is never the displayed confidence.

### 4A.2 Confidence formula (monotone-rising toward completion)

`eta_confidence` is composed from three terms, each in `[0, 1]`:

```
c_var   = clamp01(1 - K_VAR * cv)                      # stability: low ETA variance → high
c_done  = smoothstep(progress, P_LO, P_HI)             # completion: 0→1 as progress P_LO→P_HI
c_fresh = exp(-max(0, age_ms - STALL_MS) / TAU_MS)     # freshness: decays when samples go stale
eta_confidence = clamp(BASE_FLOOR, 1, c_fresh * (c_var + (1 - c_var) * c_done))
```

- **I-conf-monotone:** with a steady sample stream (`c_fresh = 1`), `eta_confidence` is
  **monotone non-decreasing in `progress`** — the `c_done` term lifts a noisy-but-progressing
  estimate toward 1 as the work completes. This is the owner-specified "confidence rises toward
  the end" rule. A test MUST assert this.
- Recommended constants (calibrate against render telemetry, do not hardcode in multiple places):
  `K_VAR = 2.0`, `P_LO = 0.55`, `P_HI = 0.95`, `STALL_MS = 10000`, `TAU_MS = 8000`,
  `BASE_FLOOR = 0.2`. These SHOULD live beside `ETA_CONFIDENCE`.

### 4A.3 Segment → chapter composition (a confident late segment dominates)

When an active segment reports its own `active_segment_eta_seconds` and segment-scope
`eta_confidence`, the **displayed chapter ETA and confidence** are composed by a
**share-weighted blend**, NOT a product:

```
share        = remaining_in_active_segment / remaining_total      # → 1 near end of chapter
w_seg        = seg_confidence * share
eta_display  = w_seg * seg_eta + (1 - w_seg) * chapter_eta_observed   # coefficients always sum to 1
conf_display = max(chapter_confidence, seg_confidence * share)
```

`chapter_eta_observed` is the chapter-level `bounded_eta` (the whole-chapter §4A.8 observed ETA), **not** a residual fraction of it. Using a residual (`non_active_fraction × bounded_eta`) causes coefficient undercount at intermediate `seg_confidence` values: the effective coefficients become `c + (1−c)×(1−c) = 1 − c(1−c) < 1`, discounting the total ETA and producing a chapter ETA lower than `bounded_eta`. The trust-weighted form `w_seg × seg_eta + (1−w_seg) × bounded_eta` always sums to 1.0.

- **Definition of the share terms (load-bearing — 1.8.1):**
  `remaining_in_active_segment = active_render_group_weight × (1 − active_segment_progress)`
  and `remaining_total = remaining_in_active_segment + not_yet_started_weight`, where
  `not_yet_started_weight = max(total_render_weight − completed_render_weight − active_render_group_weight, 0)`.
  It is **wrong** to use `active_render_group_weight / (total − completed)`: `completed_render_weight`
  lags until `SEGMENT_SAVED`, so a *finishing* segment is still counted at full weight, and its
  share is computed against its own not-yet-credited weight. That made a finishing **non-last**
  segment (whose `seg_eta → 0`) dominate the blend and collapse the chapter ETA toward 0 at every
  segment boundary — the "stuck at 100% before the last segment renders" bug. With the correct
  terms, a finishing non-last segment has `remaining_in_active_segment → 0` ⇒ `share → 0` (it does
  not dominate; the chapter ETA holds the whole-remaining estimate), while a segment that IS all
  the remaining work (`not_yet_started_weight = 0`) keeps `share → 1` and still fully dominates.
- **I-compose:** a high-confidence segment ETA that covers the dominant remaining share
  (`share → 1`) **MUST** pull the displayed chapter ETA toward the segment estimate and lift
  `conf_display` toward the segment confidence. It **MUST NOT** be diluted to
  `seg_confidence * chapter_confidence`.
- This is precisely why the observed "91% × 37% ≈ 34%" is the wrong operation: multiplication
  double-penalizes, so a correct final-segment estimate can never take over. Share-weighting
  lets the last segment win as it should.

### 4A.4 Convergence-to-zero invariant

Independent of EMA / `clampSlope` smoothing, the displayed remaining time MUST be bounded by the
mechanical remaining-work estimate and MUST reach 0 at completion:

```
eta_ceiling = (1 - progress) / max(velocity, EPS)         # mechanical bound from observed rate
eta_shown   = min(eta_smoothed, CEIL_SLACK * eta_ceiling)  # CEIL_SLACK ≈ 1.3 for slack
eta_shown   = 0   when progress ≥ 0.999  OR  status ∈ {done, failed, cancelled}
```

- **I7 (convergence):** the displayed countdown **MUST NOT** exceed `CEIL_SLACK * eta_ceiling`
  and **MUST** be 0 at completion/terminal — regardless of how sticky the smoothed estimate is.
  This is the rule whose absence let the bar "finish" at 30 s. A revert-checkable test MUST
  cover: progress→1 with a stale large `eta_smoothed` ⇒ `eta_shown` → 0.

### 4A.5 Trust MUST NOT punish a converging ETA

The variance term (`cv`) **MUST NOT** treat a **monotonically improving** ETA — a late estimate
dropping sharply toward 0 as the render completes — as instability. Today a 4 s sample landing
after a run of ~30 s samples produces a high `cv`, which *lowers* trust exactly when it should
rise. The model MUST compute `cv` so that an expected, completion-driven downward convergence
does not depress `eta_confidence` (e.g. recency-weight the samples, or measure variance of
*throughput/velocity* rather than of raw remaining-seconds). A late accurate ETA MUST raise, not
lower, trust.

### 4A.6 Field & transport conformance (known drift — implementation MUST fix)

1. **`eta_confidence` numeric, emitted AND consumed.** The backend emits a status-derived string
   that no frontend runtime path reads (`live-jobs.ts` copies ~20 fields, not this one). Replace
   with the float per §4A.1–4A.2 and consume it for display.
2. **`active_segment_eta_seconds` MUST be consumed** as the segment ETA. Today it is computed and
   sent but the UI reads the generic envelope `etaSeconds`, dropping the per-segment clock; the
   composition in §4A.3 depends on consuming the dedicated field.
3. **Both transports MUST carry the full ETA field set.** Progress reaches the client on two
   wires: the documented `studio_event` envelope (camelCase) **and** a flat `studio_job_event`
   frame (snake_case) — the latter currently carries `eta_basis`, `estimated_end_at`, and the
   active-segment fields that the envelope omits. Both MUST carry `eta_seconds`/`etaSeconds`,
   `eta_basis`, `estimated_end_at`, `eta_confidence`, `eta_updated_at`, and the active-segment
   counterparts, so the merged result is not transport-order-dependent.
4. **Document the flat transport.** The flat `studio_job_event` frame is undocumented in
   `live-events.md`, which asserts every backend frame uses the `studio_event` envelope. This is
   the largest spec gap; `live-events.md` MUST document the flat frame (or the backend MUST route
   progress through the envelope) and reconcile the camelCase/snake_case split for these fields.

### 4A.7 Empirical evidence (debug capture 2026-06-17, job-845cf017, chapter 1)

A captured render confirms the diagnosis and pins two backend defects the build MUST fix:

- **`etaSeconds` is `null` on nearly every progress frame.** `chapter_progress` frames from
  `orchestrator_publish._publish` carry `confidence` but `etaSeconds: null`; only frames from a
  **second publisher**, `app.studio_plugin_sdk.context.update_job_fields`, carry a real
  `etaSeconds`. The accurate late estimate DID arrive — exactly one frame:
  `{progress: 0.91, groupedProgress: 0.9, etaSeconds: 4, confidence: 0.91}` — but it was the lone
  real ETA among many null-ETA frames, so the bar coasted on its own velocity estimate (~30 s)
  and one 4 s/0.91 frame could not overcome the smoothing (no convergence rule fired). **Fix:**
  emit `etaSeconds` + numeric `eta_confidence` on **every** chapter_progress frame from a
  **single authoritative publisher**; the two-publisher split with disjoint field sets makes the
  merged client state frame-order-dependent (§4A.6.3) and starves the predictive bar of ETAs.
- **`groupedProgress` caps at 0.9 even at completion.** `queue.txt` shows `progress: 1` with
  `grouped_progress: 0.9` at `done` (the "stitching room" scaling). The displayed chapter
  progress MUST reach 1.0 at completion — the 0.9 cap MUST NOT leave the bar visually short
  (ties to I7 convergence).
- **Dual confidence fields confirmed disjoint:** numeric `confidence` (observed `0.44`, `0.9`,
  `0.91`, `1` on the envelope, populated) vs string `eta_confidence` (`null` on the snapshot,
  dead). Per §4A.1 these MUST collapse to one numeric field.

The full `recentAuditFrames` timeline (queue.txt) makes two **primary backend defects** undeniable —
these dominate the frontend smoothing and MUST be fixed first:

- **`confidence` is just `progress` echoed.** Every running frame: `progress 0.44 → confidence 0.44`,
  `0.9 → 0.9`, `0.91 → 0.91`, `1 → 1` (and `confidence 1` while `progress 0`). The emitted
  `confidence` carries **zero** variance/freshness/ETA-stability information — it is the progress
  value under another name. **Fix:** `confidence`/`eta_confidence` MUST be the §4A.2 metric
  (variance × completion × freshness), distinct from `progress`. A test MUST assert `confidence`
  diverges from `progress` under unstable ETAs. *(New invariant B7.)*
- **Chapter progress is render-group-quantized and freezes mid-group.** Observed: `progress`
  held at `0.44` for ~18 s (group 1 of 2 done; group 2 rendering) while `etaSeconds` *grew*
  28→47 (elapsed rises, progress frozen ⇒ remaining-from-rate inflates), then snapped
  `0.44→0.9→1` in ~1 s. The within-group segment progress never lifted chapter progress, so the
  bar stalls then jumps and the ETA climbs instead of falling. **Fix:** chapter `progress`/
  `grouped_progress` MUST advance *continuously within* a render group from the active segment's
  progress (`completed_weight + active_seg_progress × active_weight`), not only at group
  boundaries — i.e. the per-segment `[PROGRESS]` markers MUST feed `active_seg_progress` for the
  active group. *(New invariant B8.)*
- **ETA must not inflate during a progress stall.** While progress is flat, `etaSeconds` grew
  monotonically (28→47). Combined with B8, a stalled-progress ETA MUST be bounded by the
  mechanical ceiling (§4A.4) and the confidence MUST drop (freshness/variance), rather than the
  ETA silently climbing.

### 4A.8 ETA source blend — calculated (start) → observed (end)

The displayed ETA is a **progress-driven crossfade** of two sources, because each is reliable at a
different phase of the render:

- **Calculated ETA** — `remaining_chars × seconds_per_char`, where `seconds_per_char` is a **real
  calibrated** rate from the engine's recorded history. Reliable at the **start**, before any
  observed throughput exists. **No fabricated fallback rate (1.7.1):** if the engine has no
  calibration history, `seconds_per_char` is null and there is NO calculated ETA — the bar shows no
  countdown at progress ≈ 0 until observed throughput appears, rather than inventing one from a
  hardcoded default. A made-up number is never shown as a real ETA.
- **Observed ETA** — `remaining_work / observed_velocity` (velocity measured from actual render
  throughput). Reliable toward the **end**, once enough real data has accumulated.

```
ramp        = smoothstep(progress, P_LO, P_HI)         # 0 at start → 1 toward completion
eta_display = (1 - ramp) * eta_calculated + ramp * eta_observed
```

- **I-blend:** at `progress = 0` the **calculated** ETA dominates; as `progress → 1` the
  **observed** ETA dominates. Both inputs MUST be bounded by the §4A.4 mechanical ceiling and the
  blended result MUST converge to 0 at completion. *(New invariant B10.)*
- **I-blend-gate (1.4.3; note amended 1.8.0):** the §4A.8 calculated→observed crossfade is **gated on synthesis having started** (the `[START_SYNTHESIS]` marker). At `queued`, no ETA is emitted. At `preparing`, the §4A.8 crossfade does not run — but the backend MAY emit a load-aware `eta_seconds` via the separate W-MIX-LA mechanism (proactive `pre_load_eta` frame, §2.6), which is NOT the §4A.8 crossfade. During the `running+indeterminate` load window (§2.7), the ETA is the W-MIX-LA reconciled load-aware value (again, not the §4A.8 crossfade). The §4A.8 crossfade resumes at the first `[START_SYNTHESIS]` frame after the load window, when `load_state["term"]` is cleared from the internal state. "`progress = 0` calculated dominates" applies to the first post-load *running* frame, not to pre-synthesis or load-window frames.
- **W-MIX-LA load-aware ETA (1.8.0):** the chapter/queue ETA incorporates expected model-load time at two points. (1) *Proactive frame* (`reason_code="pre_load_eta"`, `status="preparing"`): emitted at dispatch start when the TTS-server `/health` response shows `model_warm=false` AND `expected_model_load_seconds` DB history exists. `eta_seconds = round(synthesis_expected + load_term)`. (2) *Reconciled frame* (MODEL_LOAD_STARTED handler, `status="running"`, `indeterminate=True`): when the real load marker fires, `eta_seconds = synthesis_remaining + decaying_load_remainder` (load term is reduced by elapsed-since-check, capped at 0, no double-count). If no history exists at either point, `eta_seconds` is null at that frame. The load term clears from `load_state` at `START_SYNTHESIS` so subsequent frames carry only synthesis-remaining time. **Display-only principle (W2):** the load term MUST never enter the recorded `synthesis_duration_seconds`, `cps`, or `model_load_seconds` performance stats — it is used for display ETA only.
- **Per-tick `SEGMENT_PROGRESS` chapter ETA is the observed-rate remaining (§4A.8):** on every `[PROGRESS]` tick the backend emits `eta_seconds = observed_remaining_seconds(started_at=chapter render start, progress=grouped_progress)` = `elapsed × (1 − p)/p`, with an early blend toward `expected_duration` for `p < 0.15`. This is whole-chapter (grouped progress + chapter-level elapsed) and **self-correcting** — a render slower than calibration grows the ETA instead of flooring — and it is the "observed" term that enrich()'s §4A.8 crossfade weights against the calculated rate as progress rises. (The `SEGMENT_SAVED` re-anchor separately uses `calculate_chapter_remaining_eta` to add inter-group overhead at group boundaries.)
- This complements §4A.2: the ramp shifts which ETA *source* is trusted, while `eta_confidence`
  expresses how much to trust the displayed result; both rise/shift with progress.

### 4A.9 Character-count weighting (real work, not segment count)

All progress/ETA weighting MUST be by **character count**, never segment count:

```
total_chars       = Σ chars(segment) over the chapter      # e.g. 1685
weight(segment)   = chars(segment)                          # e.g. 340  (NOT 1/N)
progress          = completed_chars / total_chars
active_contribution = active_seg_progress × chars(active_segment)   # within-group credit (B8)
eta_calculated    = (total_chars - completed_chars) × seconds_per_char
```

- **I-charweight:** a segment's contribution to chapter progress and to the ETA MUST be proportional
  to its character count (`340 / 1685`), not `1 / segment_count`. The grouped-progress weight table
  (`id_to_weight`/`total_weight`) MUST be the per-segment character counts summed; within a render
  group, each segment's chars MUST be credited as it completes (ties to B8). *(New invariant B9.)*
- Today the group weight already uses `len(text)` per group entry; this invariant extends it to
  **per-segment** credit within a group and to the calculated-ETA's `seconds_per_char` basis.

### 4A.10 Segment ETA decay-handoff (confidence-gated baseline → observed)

§4A.8 stabilises the **chapter** ETA. The **per-segment** ETA (`active_segment_eta_seconds`, the
value that drives the per-segment render bar) was raw `remaining_from_update` extrapolation — noisy
at the start of each segment (a tiny first-interval velocity sample), which makes the bar surge then
stall. The segment ETA MUST be stabilised by a confidence-gated decay handoff in `enrich()`,
analogous to §4A.8 but operating on the **implied total-duration axis** and weighted by the
baseline's **own historical confidence**:

```
T_obs   = seg_eta_observed / max(1 - p, EPS)  # implied total from the live estimate (T_obs = T_base when no observed value)
T_base  = seg_chars × seconds_per_char        # grounded baseline total (seg_chars = active_render_group_weight)
w_base  = c_base × (1 - p)                     # baseline influence: its confidence, decaying with progress
eta     = ( w_base · T_base + (1 - w_base) · T_obs ) × (1 - p)
```

- **c_base** is the baseline's historical maturity — `min(n_samples / N_MATURE, 1)` over the
  engine's recorded render samples (`engine_sample_count`). A freshly-verified engine has ~1 sample
  (`c_base ≈ 0.2`) so the baseline is given little influence and the live estimate leads;
  `c_base` rises toward 1 as real renders accumulate, so a well-sampled engine gets a strong early
  baseline anchor that damps the surge. **c_base is FIXED at segment start** (cached per
  `segment_id` on the live `sample=True` path) — the `(1 - p)` term carries all intended
  time-variation. The snapshot/hydration path (`sample=False`) computes `c_base` read-only and
  does not write the cache, so a hydration call never fixes the value mid-segment.
- **seconds_per_char** is a measured speed only: the stored engine speed, else the calibrated speed of
  the engine's recorded samples. It is looked up once per segment and fixed like `c_base`; with neither
  there is no baseline.
- **I-segeta:** the emitted segment ETA MUST equal the formula above when a baseline is available
  (`seg_chars > 0` and a positive `seconds_per_char`); when no baseline is available the raw observed
  value is kept. Edge behaviour: `c_base = 0` → pure observed; `c_base = 1, p = 0` → pure baseline
  anchor; `p → 1` → pure observed; terminal/`p ≥ 0.999` → 0. *(New invariant B11.)*
- **I-segconf:** a `segments.progress` frame's `confidence` MUST be the **per-segment** confidence
  (a `seg_confidence` from the segment-keyed ring, resetting per `segment_id`), never the chapter-level
  `eta_confidence` (which legitimately accumulates across the whole chapter). A finished segment
  (`SEGMENT_SAVED`) reports `confidence = 1.0`. *(New invariant B12.)*
- This blend only adjusts the **emitted segment ETA**; the §4A.3 chapter composition continues to
  read the raw observed segment ETA, so the chapter ETA path is unchanged.

### 4A.11 Bracketed throughput ETA under parallelism (W-PAR task 007, wired in task 013)

> **Status:** `app.orchestration.progress.eta.BracketedEtaTracker` implements this model and is
> unit-tested (`tests/orchestration/test_eta_bracket_and_engine_cap.py`). As of W-PAR task 013 it
> is wired: `ProgressService` keeps one tracker per job, fed real segment completions at the
> SEGMENT_SAVED transition in `publish()` (see `tests/orchestration/test_bracketed_eta_wiring.py`),
> and its `bracket()` output rides the `chapters.progress` frame as `eta_low_seconds`/
> `eta_high_seconds`/`eta_display` (`live-events.md` 1.9.7). The fields are entirely absent from
> the wire until this job's first real segment completion (no tracker yet); after that they follow
> the no-fabrication guard below exactly. The render-monitor bracket-display UI itself is separate,
> not-yet-built follow-up work.

§4A's single-value `eta_seconds` assumes one segment renders at a time (single-stream CPS). Under
real parallelism (`cap > 1`, W-PAR toggle, `queue-jobs.md §7.3b`) a slow XTTS segment and a fast
Voxtral segment can overlap — single-stream CPS double-counts throughput and produces an optimistic,
misleading ETA. The bracket model instead reports a range:

```
pool_cps        = Σ chars_completed / Σ wall_seconds   over the last K=10 completions, per pool
effective_cps   = min(pool_cps × pool_cap)             across pools with ≥1 completion (bottleneck)
eta_low         = remaining_chars / (effective_cps × global_cap)   # optimistic: full concurrency
eta_high        = remaining_chars / effective_cps                  # pessimistic: single-worker-equivalent
eta_display     = "estimating…"          when fewer than 3 completions observed (no-fabrication guard)
                = "~{eta_high} s"        when eta_low == eta_high (cap=1, or a single remaining pool)
                = "~{eta_low}–{eta_high} s"  otherwise
```

- **No-fabrication guard:** `eta_display` is `"estimating…"` (no numeric ETA at all) until at least
  3 segment completions have been observed in the current render — consistent with the project's
  "never fabricate a number" progress principle.
- **Cap=1 parity (INV-1):** with a single pool at `cap=1`, `eta_low == eta_high` and the bracket
  collapses to a single `"~N s"` value, numerically identical to the pre-W-PAR `estimate_eta_seconds`
  single-stream CPS output for the same throughput — pinned by a dedicated parity test.
- **Display format:** `"~40–70 s"` (en dash, no space around it) for a real bracket; `"~40 s"`
  (no dash) when the bracket collapses to one value.

---

## 5. Terminal Eviction

`progressMemory` (the in-memory store of lane progress history on the frontend) is capped. Terminal jobs (`completed`, `failed`, `cancelled`, or `queued` — any status matched by `isTerminalStatus`) are evicted from `progressMemory` **immediately** when the terminal status is observed (via the `useEffect` that watches `presentationState`). Eviction does not wait for the done-transition animation to finish.

For `completed` lanes, the completion animation still runs because `doneTransitionRef` was already initialized on the prior render before the eviction effect fires; the animation completes its 500 ms hold and then the bar is dismissed. For `failed`/`cancelled` lanes there is no hold, so the eviction and the snap to terminal render happen in the same cycle.

**MUST** evict terminal entries to prevent unbounded memory growth across long sessions.

---

## 6. Debug Utilities

`predictiveProgressBarDebug.ts` exports a single pure function, `buildPredictiveProgressDebugSnapshot`, which assembles a `PredictiveProgressDebugSnapshot` object from the bar's internal state fields. It has no side effects (no `console.*`, no logging, no `__DEV__` guard).

The snapshot builder is invoked only when the caller passes the optional `onDebugSnapshot` callback prop to `PredictiveProgressBar`. Production renders that omit `onDebugSnapshot` never call this function.

**MUST NOT** call `buildPredictiveProgressDebugSnapshot` for any purpose other than forwarding to `onDebugSnapshot`; it MUST remain side-effect-free.

---

## 7. Segment Handoff Queue (`useSegmentHandoffQueue`)

`frontend/src/hooks/useSegmentHandoffQueue.ts` owns the display-layer queueing between consecutive segments in the Chapter Editor. One page-level instance drives BOTH the header segment bar and the ScriptView text fill/highlight.

> **Note (ScriptView mode scope).** The segment-handoff text fill applies to whichever
> ScriptView mode is currently active — **book view** (the PRIMARY Studio mode) or
> **script view** (secondary) — not script view only. Both modes are rendered by the one
> ScriptView and fed by the same single page-level handoff instance; the handoff decides
> WHICH segment owns the fill regardless of which mode displays it. Older phrasing in this
> section that says "script-view text fill" should be read as "the active ScriptView mode's
> text fill". The mechanism below is unchanged.

State machine:

- **IDLE** — displayed identity tracks the job's `active_segment_id` directly.
- **COMPLETING** — entered when the incoming segment identity changes while the displayed bar has not visually reached 100%. The displayed frame is immediately driven to `progress: 1.0, etaSeconds: null` so the bar/text animate forward; the incoming segment is queued as pending (latest-wins).
- **HOLD** — when the visual bar reports ≥ 0.999 (`notifyDisplayProgress`), the completed frame is held for `COMPLETION_HOLD_MS` (500 ms) so the completion visually registers, then the pending segment is flushed (mounted at 0, caught up one tick later).

Rules:

- **H1** — The end-of-chapter transition (real segment → no active segment, job terminal) MUST take the same COMPLETING→HOLD path as a mid-chapter handoff; it MUST NOT reset immediately. The pending frame is the sentinel (`'none'`), and the flush clears the display instead of mounting a next segment.
- **H2** — The 500 ms completion hold applies to every flush, mid-chapter and end-of-chapter.
- **H3** — A 3 s safety timer force-flushes if visual completion is never reported; the flush MUST clear any safety timer re-armed during the hold so a stray fire cannot mark visual-complete and make the next handoff skip its animation.
- **H4** — During COMPLETING/HOLD the page MUST keep the rendering-segment set and the header bar mounted even if the job is terminal, because the bar's display feedback is what drives visual completion. The bar's mount gate is handoff-aware directly (`liveSegmentProgressJob || hasPending || displayedSegmentId !== 'none'`); when mounted purely via the handoff (no live job), the bar renders with state `running` so the predictive lane keeps animating and firing `onDisplayProgress`. It MUST NOT rely solely on the terminal-job bridge, whose candidate selection can drop the job at end-of-chapter.
- **H5** — The script text fill MUST follow *animated* display progress, never raw stepped event data. Single-active-segment path: the one bar's interpolated progress is fed back via `onSegmentDisplayProgress`, and the handoff decides only WHICH segment owns the fill; the fill resets to 0 keyed on the *displayed* segment identity. **Concurrent map path (1.10.0):** when `active_segments_map` drives the fill, the single-bar feedback loop cannot serve N segments — each `rendering`-phase entry instead gets its own independent interpolation lane from `useAnimatedSegmentProgress` (reusing `resolveEndAtMs`/`getLaneProgress` and the bar's 250 ms `tickMs` cadence), keyed by its own segment id. The backend value is the authoritative per-segment floor; the entry's `eta_seconds` MUST be the same §4A.10 estimate as the segment's own `segments.progress` frame, never the raw observed extrapolation while that frame has an estimate, and a tick the emit gate drops leaves the entry as it was; an entry with no positive `eta_seconds` holds rather than fabricating motion; a frame for one segment id MUST NOT disturb a sibling segment's in-flight animation.
- **H6** — When the visual bar completes *before* the next swap arrives (segment data hits 1.0 while the job is still finishing; the next segment or sentinel lands later), the swap MUST serve out the *remaining* hold time: the hook records when visual completion occurred, and a swap arriving within `COMPLETION_HOLD_MS` is queued as pending and flushed when the remainder elapses. A swap arriving after the window mounts immediately.
- **H7** — When the observed job status transitions to a terminal FAILURE state (`'failed'` or `'cancelled'`), the handoff MUST reset immediately: clear pending, set `displayedSegmentId` to `'none'`, cancel all hold/safety timers, and record a `terminal_failure_reset` ring event (with `jobId` and `priorDisplayedSegmentId`). No completion animation and no 500 ms hold — a failed render MUST NOT be presented as completing. The reset fires on the non-terminal → failed/cancelled edge; additionally, while the status REMAINS failed/cancelled, late segment inputs (e.g. a trailing `segments.progress` overlay re-delivering the last active segment after the failure frame) MUST be suppressed — they must not re-mount the cleared display (`terminal_failure_suppress` ring event). Normal mounting resumes when the status leaves the failure set. A terminal SUCCESS (`'done'`) is NOT a failure state and MUST keep the existing COMPLETING→HOLD path (H1/H2). *Defense-in-depth:* the backend now guarantees no non-terminal frame follows a job's terminal frame (live-events.md §"Terminal ordering guarantee" — per-job terminal latch), so the late-input suppression here is no longer load-bearing; it stays as the client-side safety net.

---

## 7A. Segment Block-Fill / Render Monitor Presentation

A chapter that renders its segments in parallel (W-PAR) earns an **additive** per-batch visualization: a row of blocks, one per render **batch** (never one per sentence/span — see the owner ruling below), sized to the manuscript and filling in as audio data arrives — the "render monitor" (BitTorrent-style). It sits **beneath** the chapter aggregate `PredictiveProgressBar`; it does **not** replace it. This section is the binding *presentation contract* the production component must satisfy.

**Granularity (owner ruling, 2026-08-26 — `glossary.md` 1.1.0, invariant M6).** The render batch — several consecutive same-speaker spans merged into one synthesis call — is the finest granularity this UI may ever show, in both the block field and the accessible table. A per-sentence row or block ("sentences should not have any part of this") is a defect, not a finer level of detail; it also exposes an internal DB row count nobody outside the codebase should ever see. `frontend/src/hooks/useSegmentInventory.ts` is the one place this aggregation happens — `SegmentRenderMonitor`, `SegmentBlockRow`, and `SegmentPeekStrip` all stay generic over whatever `segments` array they are handed, so a caller that fed them per-span data would reintroduce the defect without this file changing at all.

**Status.** `SegmentRenderMonitor` is wired into `frontend/src/components/queue/QueueItem.tsx` behind `useDevMode()`; this section is its binding contract. The interim Phase-1 surface is the existing per-segment bars lighting up in parallel (W-PAR task 006).

### Block encoding

- **Width = character count** (a manuscript map), clamped to a minimum (~6 px in production; the demo uses 3 px to keep slivers visible in its narrow panel). Blocks abut as one continuous strip (the container rounds + clips the outer ends; no per-block gaps). Width encodes *how much manuscript*, **not** render time — engines differ in chars/second, so this MUST be made clear (label/tooltip on first expand).
- **State:**
  - **queued** — recessive flat fill (`--surface-alt`), no animation.
  - **preparing** (model-load / `LOADING_MODEL` window, §2.6–2.7) — indeterminate sweep, no determinate inner fill.
  - **rendering** — a **teal track** with the **blue (`--accent`) fill advancing left-to-right** over it as the segment's `progress` rises, plus a subtle pulse so parallel workers read as alive. The teal/blue two-tone makes "working" instantly distinct from queued (grey) and done (solid blue). *(Owner decision, 2026-06-28.)*
  - **done** (validated artifact) — solid `--accent`, static.
  - **failed / retrying** — MUST be distinguishable **without relying on hue** (M2): a pattern (crosshatch) or icon overlay, because red/green is inaccessible to color-blind users. A danger-hued border MAY be a *secondary* cue but MUST NOT be the only one. *(The current demo mock uses a red inset border only — acceptable for the mock; production MUST add the pattern/icon.)*
- **Engine is NOT a colour axis** — engine identity lives in the per-segment detail/popover, never as a second hue on the block.
- **Concurrency** — at most `cap` blocks are in an active (preparing/rendering) state at once, where `cap` is the per-engine concurrency cap (W-PAR 001). The active blocks are the visible "parallel mini-queues".

### Aggregate consistency (the load-bearing rule)

The chapter % shown on the aggregate bar above the strip MUST be **derived from the same char-weighted segment set** that the blocks render from — `progress = (Σ done.chars + Σ rendering.chars × fill) / Σ total.chars` — and MUST NOT be an independently-maintained counter. This guarantees the two layers can never drift (e.g. the aggregate honestly *stalls* while segments sit in `preparing`, and *dips* when a segment fails and retries from zero). Cross-references the char-weighted progress rule **B9**.

### Accessibility (dual-layer)

The block field is a **decoration layer** (`aria-hidden`, or `role="img"` with one summary label such as "Rendering 6 of 50 segments, 4 in parallel"). Accessibility is delivered through a parallel surface: a milestone-only `aria-live` region (chapter start/complete + threshold counts — **never** per-segment chatter) and an always-present, keyboard-reachable **segment table** (index, state, engine, ETA) that is the real keyboard surface. The block field decorates; the table informs.

### Motion & scale

- **Reduced motion** — `prefers-reduced-motion: reduce` MUST gate the animation at the **timer level** (don't start the simulation/subscription interval), not merely via CSS, so there is no DOM churn for assistive tech. A static representative frame is still shown (reduced motion ≠ no information).
- **Degrade by segment count** — `< 10`: omit the field (the aggregate bar suffices); `10 – ~60`: full block field; `> ~60` (exact threshold TBD, see plan): degrade to bar + count or virtualize; `> ~500`: a canvas escape hatch (the accessible table then becomes the sole keyboard surface). The real feature MUST NOT silently render hundreds of sub-pixel slivers as if legible.

---

## 8. Conformance Invariants

The following invariants are binding on all callers and on the bar implementation itself.

### Callers

- **C1** — SHOULD pass `allowBackwardProgress` explicitly on every render rather than relying on the `!authoritativeFloor` derived default.
- **C2** — MUST pass a stable `persistenceKey` per lane so the `progressMemory` floor is tracked correctly. (There is no numeric `authoritativeFloor` prop to pass; the floor is derived from `progressMemory`.)
- **C3** — MUST NOT feed `segments.progress` into a chapter-level `PredictiveProgressBar`.
- **C4** — MUST NOT remove `PredictiveProgressBar` from the DOM on `done` (completed) status without waiting for the completion animation. `failed` and `cancelled` have no hold, so immediate removal is acceptable for those statuses.
- **C5 (1.4.0)** — MUST surface the backend numeric `eta_confidence` as the displayed confidence and MUST consume `active_segment_eta_seconds` for segment ETA; MUST NOT invent a separate displayed confidence number (§4A.1, §4A.6).

### Bar implementation

- **I1** — When backward motion is disallowed, the displayed value MUST never fall below the lane's `progressMemory` floor.
- **I2** — A low trust weight `w` MUST increase ETA smoothing (alpha trends toward `ALPHA_MIN`) and tighten the slope cap toward `SLOPE_CAP_LOW`; the model MUST NOT present a high-confidence ETA when `w` is low.
- **I3** — A high coefficient of variation `cv` MUST reduce base trust via `base = max(1 - K*cv, BASE_FLOOR)` (continuous), thereby damping the displayed ETA. (There is no discrete `CV_THRESHOLD` cutoff.)
- **I4** — `doneTransitionPendingRef` MUST be set on the first render where `presentationState` becomes `'done'` from an active state, and MUST be cleared when the done-transition object is initialized in the subsequent effect. It MUST NOT be set for `failed` or `cancelled`.
- **I5** — On a lane boundary the `LaneMigration` MUST interpolate the rendered start/end/startProgress between lanes for a smooth transition. (The confidence hook resets its EMA on lane change — it does not carry velocity forward.)
- **I6** — On stall (no update for > `STALL_MS`), `getStallDecayedW()` MUST decay the trust weight `w` toward 0; the bar MUST NOT present a high-confidence ETA at a stale value indefinitely.
- **I7 (1.4.0)** — **Convergence:** the displayed remaining time MUST NOT exceed `CEIL_SLACK * (1-progress)/velocity` and MUST be 0 at completion/terminal, independent of EMA/slope smoothing (§4A.4).
- **I8 (1.4.0)** — **Composition:** a high-confidence active-segment ETA covering the dominant remaining share MUST pull the displayed chapter ETA toward it and lift displayed confidence toward the segment's (share-weighted, never a product) (§4A.3).
- **I9 (1.4.0)** — **Display = backend confidence:** the bar MUST display the backend numeric `eta_confidence` and MUST NOT invent a second confidence number; the internal `w` is seeded from it (§4A.1). A converging (monotonically dropping) ETA MUST NOT lower confidence (§4A.5).
- **I11 (1.4.4)** — **Finite display:** the rendered percentage AND the ETA countdown MUST be finite. A non-finite progress (undefined/NaN — e.g. a raw optional `job.progress`) collapses to 0 via `clamp01` (the shared percentage sink); a non-finite `eta_seconds` (NaN passes `typeof === "number"` and `NaN < 0 === false`, so every numeric branch of `resolveEndAtMs` MUST use `Number.isFinite`) suppresses the countdown (`displayedRemaining = null`) rather than rendering `"NaN%"` / `"NaN:NaN"`.
- **I10 (amended 1.8.0; originally 1.4.3)** — **ETA display by status (parallel-render model):** see §2.6 for the full rules. Summary: **queued** frames MUST carry `eta_seconds: null`; the frontend MUST NOT show a countdown for `queued`. **preparing** frames MAY carry a positive `eta_seconds` (e.g. `reason_code="pre_load_eta"`, W-MIX-LA pre-factored ETA); the frontend MUST display the countdown when present and MUST NOT suppress it. **`running + indeterminate`** (per-group load window, §2.7) frames MAY carry a positive `eta_seconds` (W-MIX-LA reconciled load-aware ETA: synthesis remaining + decaying load remainder) OR `eta_seconds: null` when no load history exists. **The `indeterminate: true` + positive `eta_seconds` combination is ALLOWED and expected** — it is NOT a contract violation. When a positive ETA is present the countdown wins over the busy label; when `eta_seconds` is null the busy label shows. **Normal `running`** frames carry `eta_seconds` per §4A.8. **General rule:** a positive `displayedRemaining` MUST show its countdown number in any non-terminal state, regardless of whether `indeterminate: true` is also set; the busy status label is only shown when there is no positive ETA. The §4A.8 calculated→observed crossfade begins at the first `running` frame after the load window ends (I-blend-gate unchanged); during the load window the ETA is the reconciled load-aware value, not the §4A.8 crossfade. Frontend enforcement: `resolveEndAtMs` suppresses the ETA for `queued` and for `preparing`/`running+indeterminate` with no positive `eta_seconds`; `QueueItem.shouldRetainActiveParams` passes `eta_seconds` through when a positive ETA is present; the display gate `(!busyStatusText || displayedRemaining > 0)` honors a positive `displayedRemaining` over `busyStatusText` in **any non-terminal state** (not only `preparing`).

### Backend (cross-reference `live-events.md`)

- **B1** — Progress values broadcast to the frontend MUST be rounded to 2 decimal places.
- **B2** — A broadcast MUST fire only when progress advances ≥ 1% since the last broadcast.
- **B3** — `segments.progress` and `job.progress` are distinct fields and MUST NOT be aliased to each other.
- **B4 (1.4.0)** — `eta_confidence` MUST be a numeric `[0,1]` float computed per §4A.2 (variance × completion × freshness), emitted at job AND active-segment scope. The coarse string form is deprecated.
- **B5 (1.4.0)** — Every progress transport (the `studio_event` envelope AND the flat `studio_job_event` frame) MUST carry the full ETA field set — `eta_seconds`/`etaSeconds`, `eta_basis`, `estimated_end_at`, `eta_confidence`, `eta_updated_at`, and `active_segment_eta_seconds` + segment-scope `eta_confidence` — so the merged client state is not transport-order-dependent. The flat frame MUST be documented in `live-events.md`.
- **B6 (1.4.0)** — `eta_confidence` MUST be monotone non-decreasing in `progress` for a steady sample stream (§4A.2 I-conf-monotone).
- **B7 (1.4.0)** — The emitted `confidence`/`eta_confidence` MUST be the §4A.2 metric and MUST NOT be the `progress` value echoed. Today `confidence == progress` on every frame (§4A.7); a test MUST assert they diverge under an unstable/stalled ETA.
- **B8 (1.4.0)** — Chapter `progress`/`grouped_progress` MUST advance **continuously within** a render group from the active segment's progress, not only at group boundaries. The per-segment `[PROGRESS]` markers MUST feed `active_seg_progress` so the bar does not freeze mid-group and the ETA does not inflate during the stall (§4A.7).
- **B9 (1.4.0)** — Progress/ETA weighting MUST be by **character count** (`weight(segment) = chars(segment)`, `progress = completed_chars/total_chars`), never segment count; within-group credit is per-segment chars (§4A.9).
- **B10 (1.4.0; amended 1.7.1)** — The displayed ETA MUST crossfade from the **calculated** ETA (`remaining_chars × seconds_per_char`, dominant at start) to the **observed** ETA (dominant toward completion) via a progress ramp, both bounded by the §4A.4 ceiling and converging to 0 (§4A.8). The **calculated** ETA exists ONLY when a real calibrated `seconds_per_char` is available — there is no fabricated baseline rate (1.7.1). With no calibration the crossfade has only the observed source, and `eta_seconds` is null until observed throughput exists. An ETA MUST NEVER be derived from a hardcoded default rate.
- **B11 (1.5.0)** — The emitted per-segment ETA (`active_segment_eta_seconds`) MUST be the §4A.10 confidence-gated decay blend of the grounded baseline (`seg_chars × seconds_per_char`) and the live observed estimate, weighted `w_base = c_base × (1 − p)` on the implied-total axis, when a baseline is available; otherwise the raw observed value is kept. `c_base` is the engine's historical maturity, fixed per `segment_id`. The blend MUST NOT alter the §4A.3 chapter composition input (§4A.10).
- **B12 (1.5.0)** — A `segments.progress` frame's `confidence` MUST be the per-segment `seg_confidence` (segment-keyed ring, resetting per `segment_id`), never the chapter-level `eta_confidence`; a finished segment (`SEGMENT_SAVED`) reports `1.0` (§4A.10).

### Render monitor (§7A)

- **M1 (1.7.0)** — **Aggregate derived from segments:** the chapter % shown above a segment block-fill MUST be the char-weighted sum over the same segment set (`(Σ done.chars + Σ rendering.chars × fill) / Σ total.chars`), never an independent counter, so the strip and the bar cannot diverge (§7A; cross-ref **B9**).
- **M2 (1.7.0)** — **Failure not by hue alone:** a failed/retrying block MUST be distinguishable via a non-hue channel (pattern or icon); a danger colour MAY be a secondary cue only (§7A, accessibility).
- **M3 (1.7.0)** — **Reduced-motion gates the timer:** under `prefers-reduced-motion: reduce` the animation driver (interval/subscription) MUST NOT run; a static representative frame is rendered instead. CSS-only suppression is insufficient (§7A).
- **M6 (1.12.0)** — **Batch is the finest visible granularity:** every row/block the render monitor shows (block field, peek strip, accessible table, popover, retry action) MUST represent one render batch, never one sentence/span; a batch's phase/progress MUST be aggregated char-weighted across its member spans (§7A, cross-ref M1); a batch-level retry MUST re-generate every member span of that batch, not only its leader (§7A, owner ruling 2026-08-26).

---

## 9. Cross-References

| Topic                              | Canonical spec                        |
|------------------------------------|---------------------------------------|
| WebSocket envelope shape           | `design-docs/specs/live-events.md`           |
| Job status lifecycle               | `design-docs/specs/queue-jobs.md`            |
| Progress broadcast topic/fields    | `design-docs/specs/live-events.md` §progress |
| ETA field ownership in job store   | `design-docs/specs/queue-jobs.md` §ETA       |

> **Cross-spec note.** Progress, ETA and confidence reach the client only through the
> `studio_event` envelope. The flat `studio_job_event` dict is internal to
> `ProgressService.publish` and is not broadcast (`live-events.md`). `queue-jobs.md` MUST also
> bump `eta_confidence` from a string to the numeric `[0,1]` float.
