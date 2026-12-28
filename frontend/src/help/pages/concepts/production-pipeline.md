---
title: The Production Pipeline
summary: Turning a chapter into audio happens in clear steps. Each one has a job, and each reports its progress to one place.
---

> At a glance
> - **Split → Queue → Render → Bake → Assemble.**
> - Unchanged lines keep their audio.
> - Progress is reported, not guessed.

## The steps

1. **Split:** the chapter is split into segments under the engine's limit.
2. **Queue:** the orchestrator schedules the work.
3. **Render:** each segment goes to its voice's engine. Segments already rendered and unchanged are kept.
4. **Bake:** the segments are checked and joined into one chapter WAV.
5. **Assemble:** the chapters are encoded and joined into one M4B.

## Where progress comes from

**One progress service, not a guess per screen.** Each step reports in, and every screen shows the same numbers and time estimate. See [Progress Services](architecture/progress).
