---
title: Plugin Architecture
summary: Every engine is a plugin. Plugins run inside the managed TTS Server behind one small contract, so Studio never needs to know an engine's insides.
---

> At a glance
> - An engine is a folder under `tts_engines/`.
> - It runs in the **TTS Server**, apart from the app.
> - What it can do is **declared** in its manifest.
> - The built-in engine uses the same path as everyone else's.

## Folders and discovery

**An engine is a self-contained folder** named `tts_<engine_id>`. The TTS Server scans `tts_engines/` at startup, validates each manifest, and registers what passes. Plugins install as folders only; pip entry points aren't read.

## Who owns what

**Studio owns storage and scheduling; the plugin owns making speech.** A plugin doesn't import Studio's code or write outside its own folder, its plugin-data folder, and the output path it's given. It reaches Studio through a context object instead. See [Plugin Context Contract](plugin-sdk/plugin-context).

## Declared, not special-cased

**What an engine can do comes from its manifest:** chunk limits, progress patterns, features, resources and settings. Adding an engine never means adding engine-specific branches to Studio. See [manifest.json Reference](plugin-sdk/manifest) and [Engine Contract & Hooks](plugin-sdk/engine-contract).
