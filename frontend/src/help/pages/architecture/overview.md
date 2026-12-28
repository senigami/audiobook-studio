---
title: Architecture Overview
summary: A map of the parts of Studio 2.0, who owns what, and how a request travels.
---

> At a glance
> - The orchestrator owns jobs; the watchdog owns the TTS Server; the VoiceBridge owns engine routing.
> - A request goes app → VoiceBridge → TTS Server → engine.
> - Importing a module has no side effects.

## Who owns what

- **Orchestrator:** schedules, cancels and recovers work.
- **Watchdog:** starts, checks and restarts the TTS Server.
- **VoiceBridge:** the only route from a request to an engine.

## A request's journey

**App → VoiceBridge → TTS Server → engine**, with validated audio and progress coming back. See [VoiceBridge](architecture/voice-bridge) and [TTS Server & Watchdog](architecture/tts-server).

## No import-time side effects

**Importing a module never starts threads, loads models or touches state.** Startup happens in one place. See [Boot Sequence](architecture/boot).
