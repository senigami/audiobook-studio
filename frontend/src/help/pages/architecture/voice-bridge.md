---
title: VoiceBridge
summary: Every render goes through one place, the VoiceBridge. That keeps engine details out of the rest of the app.
---

> At a glance
> - Resolves the voice and checks the engine is ready.
> - Talks to the TTS Server over HTTP.
> - Queue code, routes and UI never branch on engine ids.

## Routing

**The bridge resolves the voice, checks the engine is ready, builds the request and normalizes the result.** Nothing else calls an engine directly.

## Remote client

**A client in the bridge speaks to the TTS Server over HTTP.** Studio caches engine information from the server instead of importing engine code. See [Plugin Architecture](plugin-sdk/overview).
