---
title: Launcher Options
summary: The launchers cover everyday running, plus a few special cases.
---

> At a glance
> - `run.sh` and `run.ps1` options.
> - Port, host and reload.
> - Setup without starting.

## Options

- `--setup-only`: install and build without starting. Stops with an error if setup fails, except that an XTTS failure only warns.
- `--reload` / `--no-reload`: turn auto-reload on (also `AUDIOBOOK_STUDIO_RELOAD=1`) or leave it off (the default).
- `--port <n>`: the port (default 8123).
- `--host <address>`: the address to listen on. The default is every interface; use `127.0.0.1` to keep Studio to this computer.
- `--help`: list them.

On Windows: `-SetupOnly`, `-Reload`, `-NoReload`, `-Port`, `-BindHost`. See [Launcher Scripts](getting-started/launchers).
