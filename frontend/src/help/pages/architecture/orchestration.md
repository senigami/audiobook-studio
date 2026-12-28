---
title: Task Orchestration
summary: The orchestrator owns background work: it submits, schedules, cancels and recovers tasks.
---

> At a glance
> - Tasks with explicit types.
> - Submit, cancel and recover.
> - Scheduling that respects engine resources and limits.
> - A handler registry maps job kinds to handlers.

## Tasks and jobs

**Work is modeled as typed tasks.** The orchestrator turns them into queued jobs and runs them under policies that respect each engine's resources, its concurrent-render limit and the API priority setting.

## Cancel and recovery

**Cancel is scoped to one attempt**, so a retry isn't stopped by an old cancel, and cancelling a render also stops its retry. After a restart, the orchestrator compares what's done with what's expected and resumes, keeping finished lines. See [Progress Services](architecture/progress) and [Artifacts, Reuse & Recovery](concepts/artifacts-recovery).
