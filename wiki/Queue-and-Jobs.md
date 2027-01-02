# Queue and Jobs

Rendering happens in the background, so you can keep editing chapter twelve while chapter eleven finds its voice.

## Where to watch

- **Queue slide-out:** click **Queue** in the sidebar (it shows how many jobs are active) from any page, even inside a book or a chapter. The queue slides in from the right over the page you are on, with every job, its progress bar, its segments, Pause or Resume, and the cancel buttons, so you can stop a render without leaving the book. Press Escape or the close button to go back. On a phone, open the menu and tap **Queue**.
- **Queue page:** **Show all** at the top of the slide-out, or `/queue`. A full page with the queue, job history and production stats. (This was the Activity page; old Activity links open it.)

## What a row can say

- **Queued:** waiting its turn.
- **Waiting to start:** held until the queue resumes or the voice server is ready. No estimate or progress yet.
- **Running:** being rendered, with a progress bar and time estimate.
- **Done:** finished, with a green label.
- **Failed:** stopped with an error, with a red label and the reason.
- **Cancelled:** a grey label and where it stopped, such as "Stopped at 12 of 40 segments". For a rebuild, which renders every line again, the count is only the lines it rendered again before you stopped it.

## Controls

- **Reorder:** drag rows in Up Next, or focus a row and press Option+Up or Option+Down. The new order decides what renders next.
- **Pause and resume:** pausing keeps every waiting chapter. Resume starts them again. If the queue was paused when Studio closed, chapters stay parked until you resume.
- **Cancel a running render:** Studio asks first (**Stop Rendering** or **Keep Rendering**), then stops it right away. There is no Undo. Lines already rendered are kept. The chapter's **Stop All** and **...** > **Stop rendering** work the same way.
- **Remove a waiting row:** a row that hasn't started hides at once with an **Undo** for 10 seconds.
- **Needs attention:** the full page lists every chapter that still has a failed render or line. A row opens the chapter.
- **Clear Completed** and **Clear All Jobs** tidy the history.
- **Retry:** a failed row can retry all of its segments at once.

## Rendering in parallel

Studio can render several segments of a chapter at once, which finishes the chapter sooner. How many is the **Parallel rendering** setting (Settings > General), and each engine can set its own limit with **Concurrent renders** on the Engines page. Until you choose a number, Studio picks one that fits your computer's memory. See [[Settings]] for how the numbers work.

The queue row looks the same either way: one progress bar and one estimate for the chapter. Lines are still joined in the right order when they finish out of order.

With **Developer mode** on, a running chapter with ten or more batches of lines also shows a strip of blocks under its progress bar, one per batch of lines, filling in as each one finishes. A failed batch is marked with a hatch pattern and can be retried on its own.

## Time estimates

Studio measures how fast each engine reads (characters per second) and uses it for:

- the time left on a running job, and a total for the whole queue
- the predicted length of a chapter's audio
- render details on finished rows (time taken, length, characters, segments) when the engine reports enough to work them out

Progress bars keep moving smoothly between updates and ease toward each new estimate instead of jumping. The clock starts when the engine actually starts speaking, not while it loads its model, so a slow first load doesn't ruin the estimate. A finished job's bar reaches 100% before the row leaves the active list. When a running job's bar reaches 100% and its time would read 0:00, the row reads **Finishing...** instead. The queue total says the same once it is the only job left.

## Job types

- **Synthesis** (`synthesis`): renders segments with one engine (XTTS, or a cloud engine).
- **Mixed Generation** (`mixed`): renders a chapter whose voices use more than one engine.
- **Bake:** not a separate job. A synthesis job with the bake flag joins the chapter's segments into one WAV when it finishes.
- **Assembly** (`assembly`): builds the final `.m4b`.
- **Voice Build** (`voice_build`): turns XTTS samples into a speaker profile.
- **Voice Test** (`voice_test`): renders a test clip of a voice.

## Restarts and recovery

- A chapter that was rendering when Studio closed picks up again after a restart and keeps the lines already done.
- To choose for yourself, turn on **Ask before resuming jobs** in [[Settings]]. After a restart Studio then lists the jobs that were cut off, with how far each had got, and asks whether to **Resume** or **Discard** them. Finished audio is kept either way. If you close Studio without answering, it asks again the next time it starts. A job whose chapter you have deleted is left out.
- Re-rendering a chapter keeps the old audio until the new render is ready. If the new one fails or you cancel it, the old audio is still there.
- Cancelling a render also stops any retry of the same line.
- A chapter that fails or is cancelled while waiting doesn't hold up the one behind it.

## Output checks

An engine can check its own audio before a job finishes. If it rejects the result (for example, XTTS audio far too short for the text, which usually means it was cut off), the file is thrown away and the job fails with the engine's reason. It isn't retried on its own; fix the cause and requeue.

## Studio and API jobs together

When your own renders and outside API requests both want an engine, the `api_priority_mode` setting (in `state.json`; there's no control for it in the app) decides the order: `studio_first` (the default) puts your renders first, `equal` is first come, first served, and `api_first` puts API requests first. The order is strict. See [[Settings]] for the API itself.

## For developers: live events

Studio sends live updates over a websocket, split into named topics so each piece of state has one owner. The full contract is in `design-docs/specs/live-events.md`.

| Topic | What it carries |
|---|---|
| `jobs.lifecycle` | Job states: `queued`, `preparing`, `running`, `finalizing`, `done`, `failed`, `cancelled`. A job held while the queue is paused (`waiting_for_resources`) appears on `queue.items`; the backend also sends it here, though the type doesn't list it yet. |
| `queue.items` | Queue rows: creation, status, refresh and pause state. The only authority for rows. |
| `chapters.lifecycle` | Chapter create, update and delete. |
| `chapters.progress` | Chapter render progress. |
| `segments.lifecycle` | Segment create, update and delete. |
| `segments.progress` | Segment progress, started and saved. |
| `voice.test` | Voice test progress. |
| `tts.logs` | Engine logs. Queue rows never take their state from these. |
| `system.events` | Server health and plugin state. |
| `projects.lifecycle` | Project refresh events. |
| `plugins.<id>.<area>` | Events a plugin defines with `build_plugin_event`. |

A render that shows in the queue follows this order: the row appears as `queued` on `queue.items`, then `JOB_PREPARING` and `START_SYNTHESIS` on `jobs.lifecycle`, progress on its own topic, a final state on `jobs.lifecycle`, and a final `queue_item_status` on `queue.items`. Voice tests use the same order but send progress on `voice.test`, with a `jobId` that ties the frame to its row.

---

[[Home]] | [[Troubleshooting and FAQ]] | [[File Formats and Audio Guidance]]
