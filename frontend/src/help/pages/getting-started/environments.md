---
title: The Two Environments
summary: Studio uses two Python environments, so the app and the engine's heavy packages never fight.
---

> At a glance
> - `./venv`: the web app and the TTS Server.
> - `~/xtts-env`: XTTS and its machine-learning packages.
> - Keeping them apart avoids version clashes.

## Why two?

**The app and XTTS need very different packages.** XTTS brings large machine-learning libraries that can clash with the app's lighter ones. Separate environments keep both stable.

## What lives where

- **`./venv`:** the FastAPI app, the orchestrator, the TTS Server and tooling.
- **`~/xtts-env`:** XTTS and its model packages. Set `XTTS_ENV_DIR` (or `TTS_ENV_DIR`) to put it elsewhere.

See [TTS Server & Watchdog](architecture/tts-server).

> Tip
> If XTTS's packages get into a bad state, you can rebuild `~/xtts-env` without touching the app. See [The XTTS Environment](operations/xtts-env).
