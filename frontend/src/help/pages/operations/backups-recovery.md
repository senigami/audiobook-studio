---
title: Backups & Recovery
summary: Two things protect your work: backups you save, and the checks Studio runs every time it starts.
---

> At a glance
> - Book backups, with or without audio.
> - Rebuilding book records from disk.
> - Startup reconciliation and render recovery.

## Backups

**Save a ZIP snapshot of a book.** See [Backups](user-guide/backups-tab) for the in-app steps. Restoring a backup is refused while one of its chapters is rendering, and each chapter is either fully restored or left as it was.

## Recovery

**Studio reconciles its records on startup** and resumes interrupted renders, so a crash doesn't lose validated work. `scripts/recover_projects_from_disk.py` can rebuild book records from the files. See [Artifacts, Reuse & Recovery](concepts/artifacts-recovery).
