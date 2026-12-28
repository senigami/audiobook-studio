---
title: Plugin Context Contract
summary: A plugin gets what it needs from Studio through a context object, never by importing Studio's internals.
---

> At a glance
> - Plugin code imports `studio_plugin_sdk`, not `app`.
> - The context offers progress, voice, settings and bridge helpers.
> - Storage stays Studio's job.

## Why

**An engine that doesn't import Studio can live in its own repo** and be tested on its own. Shipped plugins have no `app.*` imports, and a check in CI keeps it that way.

## What the context offers

- Progress and queue updates (job progress, segment started and saved).
- Voice lookups (a profile's samples, folder and settings).
- Chapter segments and chunk groups.
- A read of the plugin's own settings, the book's lexicon, and the plugin's own data folder.
- A way to render through the VoiceBridge.
- A cancel check.

The SDK also ships a **fake context**, so handlers can be tested without Studio. See [Testing Your Plugin](plugin-sdk/testing).
