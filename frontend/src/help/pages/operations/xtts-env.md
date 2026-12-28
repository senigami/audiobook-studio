---
title: The XTTS Environment
summary: XTTS lives in its own Python environment. Now and then you'll update or rebuild it.
---

> At a glance
> - `~/xtts-env` by default.
> - The launcher keeps it current.
> - Rebuild it if its packages go bad.

## What lives there

**XTTS and its heavy packages**, kept apart from the app. See [The Two Environments](getting-started/environments).

## Updating and rebuilding

**The launcher updates it each time it runs**, with package versions capped at the ones tested together. `scripts/update_xtts.sh` does the same on its own. If it gets into a bad state, delete the folder and run the launcher to rebuild it without touching the app.
