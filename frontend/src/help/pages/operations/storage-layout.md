---
title: Storage Layout
summary: Everything Studio writes has a place. Here's the map.
---

> At a glance
> - One folder per book, one per chapter.
> - Voices, plugins and plugin data have their own roots.
> - Temporary files and trash are kept apart.

## A book

```
projects/<id>/
  chapters/<chapter-id>/   # text and audio for one chapter
  m4b/                     # assembled audiobooks
  cover/   backups/   trash/
```

## Shared folders

```
voices/        # voices, variants, samples
tts_engines/   # installed engine plugins
plugin_data/   # engine settings and data Studio keeps for plugins
transient/     # short-lived files (cleaned after a week)
trash/  logs/
```

See [State: state.json + SQLite](architecture/state).
