---
title: Queue & Activity
summary: The queue is mission control for background work: what's running, what's next, and how long it'll take.
screen: /queue
---

![Pause, cancel and reorder](scene:queue-control)

> At a glance
> - The queue panel from any page, and the full Queue page.
> - Live progress and time estimates.
> - Reorder, pause, cancel, remove with Undo.
> - Recovers after a restart.

## Where to look

**Queue in the sidebar opens a panel** over any page: what's processing now, what's up next, and recent history. Option+Q (Alt+Q on Windows) does the same. *Show all* in the panel opens the full Queue page.

## What rows say

- **Queued** and **Waiting to start** (held until the queue resumes or the voice server is ready).
- **Running**, with progress and a time estimate.
- **Needs attention** on the full page lists chapters with a failed render or line; a row opens the chapter.
- **Done** in green, **Failed** in red with the reason, **Cancelled** in grey with where it stopped ("Stopped at 12 of 40 segments").

## Controls

- Drag rows to reorder, or focus one and press Option+Up or Option+Down.
- Pause keeps every waiting chapter; Resume starts them again.
- Cancel a job, or remove a row (with Undo).
- Retry failed lines from the running job, or from the chapter afterwards.
- Clear completed jobs or the whole history.

## Progress

**Progress comes from one service**, so every screen agrees. Bars move smoothly between updates, and the clock starts when the engine starts speaking, not while it loads. See [Progress Services](architecture/progress).

## After a restart

**A chapter that was rendering picks up again** and keeps the lines already done. If the queue was paused, chapters stay parked until you resume.
