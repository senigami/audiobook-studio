---
title: Boot Sequence
summary: Startup is deliberate, repeatable, and the only place side effects live.
---

> At a glance
> - `boot_studio()` and `boot_tts_server()` in `app/core/boot.py`.
> - Migrations, then recovery, then the watchdog.
> - Safe to run more than once.

## Explicit startup

**The boot functions own every startup side effect.** Schema migrations and the 1.x layout move run first, then task recovery, then the watchdog brings up the TTS Server. Importing a module never triggers any of it.

## Repeatable

**Boot can run more than once safely** and never runs as part of handling a request, which keeps requests fast and predictable.
