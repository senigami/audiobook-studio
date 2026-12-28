---
title: Behavior Metadata
summary: Instead of Studio special-casing each engine, engines describe their behavior as data. Studio reads it and adapts.
---

> At a glance
> - Chunk limit and split target.
> - Progress parsed from a declared pattern.
> - Features, text cleanup and per-voice settings.
> - Settings forms drawn from JSON Schema.

## Text chunks

**`text_chunk_limit` and `text_split_target`** tell Studio how long a segment may be for this engine. XTTS declares 500 and 450.

## Progress

**A `progress_pattern` turns engine output into progress.** Timing markers tell Studio when the model starts loading and when speech actually starts, so estimates don't count load time.

## Features and cleanup

**`features` lists what the engine supports** (segment rendering, voice cloning, stock voices and so on), and `sanitize_categories` picks which text cleanups apply.

## Settings

**The settings form is drawn from `settings_schema.json`**. A property marked `secret` is masked everywhere Studio shows it. The schema can add help links with `x-ui.links`. See [manifest.json Reference](plugin-sdk/manifest).
