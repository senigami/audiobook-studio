---
title: Studio 2.0 at a Glance
summary: Studio 2.0 is built around a few big pieces: a supervised **TTS Server** that hosts the voice engines, an **orchestrator** that runs the queue, and engines and voices you can install and share.
---

> At a glance
> - A **managed TTS Server** runs engines in their own process.
> - A **task orchestrator** schedules, cancels and recovers work.
> - An **engine registry** and **VoiceBridge** keep voices separate from engines.
> - Engines install from the Engines page; voices share through Hugging Face.

## A managed TTS Server

**Engines don't run inside the app.** A separate TTS Server process hosts them and manages GPU memory. Studio watches it and restarts it if it stops answering, so an engine can crash without taking your book or your queue with it.

## A task orchestrator

**Work is scheduled, not improvised.** The orchestrator queues jobs, tracks progress in one place, and picks up after a restart. Whether a line is done is decided by validated audio, not by whether a file happens to exist.

## Engine registry and VoiceBridge

**One route leads to every engine.** The registry knows which engines are installed and what they can do; the VoiceBridge is the only path from a request to an engine. A voice's identity is kept apart from any engine's files, so voices are portable.

## Installable engines and shareable voices

**XTTS comes with Studio.** Six cloud engines, including ElevenLabs and Voxtral, install from the Engines page, and a community engine installs from a GitHub link or a zip. Voices export as bundles, and the Voices page can find and import voices on Hugging Face.

## The chapter workspace

**Each chapter has four modes:** Write, Cast, Revise and Listen, plus a Stage view that reads like a play script. See [Chapter Workspace](user-guide/chapter-editor).
