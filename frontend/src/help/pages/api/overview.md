---
title: Gateway Overview & Enabling
summary: The gateway turns Studio into a local text-to-speech backend your own tools can call over HTTP, through the engines you've installed.
screen: /integrations
---

> At a glance
> - A local HTTP API under `/api/v1/tts`.
> - Off until you turn it on in Settings, Outside apps.
> - OpenAPI docs at `/api/v1/tts/docs`, behind the same key.

## What it is

**It exposes rendering over HTTP**, so scripts and apps can make speech through Studio's engines. API jobs share the queue with Studio's own work.

## Turning it on

**Open Settings, Outside apps and turn on *Allow outside apps*.** That makes an access key. The key is masked until you press Show; *Reset key* makes a new one and stops the old one. Only the computer running Studio can show or change it.

The interactive docs are at `/api/v1/tts/docs` and the schema at `/api/v1/tts/openapi`. Both need the key, like every other route.

> Note
> The endpoint pages are precise enough to hand to your own assistant to build an integration.
