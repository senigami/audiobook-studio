---
title: TTS Server & Watchdog
summary: Engines run in a separate, supervised process. If it falls over, the watchdog picks it up.
---

> At a glance
> - A long-lived process hosts every engine.
> - A watchdog starts it, checks it and restarts it.
> - A circuit breaker stops a crash loop.
> - Stopping Studio stops the server and its workers.

## The server

**The TTS Server hosts the engines and manages GPU memory.** It says when it's ready, and Studio talks to it over HTTP through the VoiceBridge.

## The watchdog

**Studio starts the server and keeps an eye on it.** It checks health, restarts the server when it stops answering, and uses a circuit breaker so a broken engine doesn't restart forever. *Restart engine server* on the Engines page brings it back on demand, and closing Studio stops it and every worker it started.
