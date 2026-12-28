---
title: Standalone Engine Repos
summary: An engine can live in its own repository and install into Studio from there. The official cloud engines do.
---

> At a glance
> - Voxtral and ElevenLabs live in their own repos.
> - Official installs are pinned to a checked commit.
> - The same folder works in Studio and in its own tests.

## Official engines

**Voxtral and ElevenLabs live in their own `senigami/studio-tts-*` repositories.** Studio's official registry names each one and pins the exact commit the project has checked, and CI checks those pins.

## Your own

**Put your engine folder in its own repo** and anyone can install it from the Engines page by pasting the link. It installs as a community plugin, at the latest code.

> Note
> Step by step, including the manifest, `built_in` and how a registry pin works: `docs/plugin-sdk/publishing-a-plugin.md`.
