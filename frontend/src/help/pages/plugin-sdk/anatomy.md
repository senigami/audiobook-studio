---
title: Anatomy of a Plugin
summary: A plugin is a small folder (often its own repo) with a predictable layout.
---

> At a glance
> - `manifest.json` and the engine class.
> - `settings_schema.json` for the settings form.
> - `requirements.txt` for dependencies.
> - `tests/` travels with the plugin.

## Layout

```
tts_<engine_id>/
  manifest.json        # identity, versions, capabilities, behavior
  interface.py         # the StudioTTSEngine implementation
  settings_schema.json # JSON Schema for the settings form
  requirements.txt     # runtime dependencies
  README.md            # what it is and how to set it up
  tests/               # plugin tests and fixtures
```

## Why self-contained

**Everything an engine needs lives in its folder**, so it can live in its own GitHub repo and install from there. Voxtral and ElevenLabs work this way. See [Using the Template](plugin-sdk/template) to start one.

> Note
> Model weights aren't committed. They download the first time they're needed, which keeps the repo small.
