---
title: Launcher Scripts
summary: One command gets Studio running. The first time, it sets everything up; after that, it just starts the app.
---

> At a glance
> - `run.sh` (macOS, Linux) and `run.ps1` (Windows).
> - Sets up the app venv, the XTTS environment and the frontend.
> - Options for setup only, auto-reload, port and host.

## What it does

- Creates or updates the app's `venv`.
- Creates or updates the XTTS environment (`~/xtts-env` by default).
- Installs and builds the frontend when needed.
- Offers the demo library on a fresh install.
- Starts Studio on port 8123.

If the XTTS setup fails, the launcher prints a warning and starts Studio anyway. An existing XTTS install keeps working on the packages it has, and the update is tried again next launch.

## Options

- `--setup-only`: install and build without starting (stops with an error if setup fails; an XTTS failure only warns).
- `--reload`: auto-reload for development (off by default; also `AUDIOBOOK_STUDIO_RELOAD=1`).
- `--port <n>`: use another port (default 8123).
- `--host <address>`: the address to listen on.

`run.ps1` takes the same options as `-SetupOnly`, `-Reload`, `-NoReload`, `-Port` and `-BindHost`. See [Launcher Options](operations/launcher-options).

> Note
> The app and XTTS use separate environments on purpose. See [The Two Environments](getting-started/environments).
