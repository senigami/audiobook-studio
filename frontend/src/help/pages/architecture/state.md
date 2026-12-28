---
title: State: state.json + SQLite
summary: Studio keeps fast-changing state in a JSON file and lasting data in SQLite. Validated audio on disk outranks both.
---

> At a glance
> - `state.json`: live jobs and settings.
> - SQLite: books, chapters, segments, queue history.
> - Validated artifacts are the final word.

## Live and lasting

**`state.json` holds live state** (jobs in flight, settings). **SQLite holds lasting data** (books, chapters, segments, queue history). `state.json` is never trusted as the truth after a restart.

## The source of truth

**A file on disk counts only when a database row validates it.** A file nobody references is an orphan, and reconciliation cleans it up. See [Storage Layout](operations/storage-layout).
