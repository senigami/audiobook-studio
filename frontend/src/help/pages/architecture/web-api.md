---
title: Web & API Layer
summary: The web layer is a FastAPI app: routers behind the UI, a websocket for live updates, and the gateway API alongside.
---

> At a glance
> - Domain routers behind the UI.
> - A websocket for live updates, split into topics.
> - The gateway under `/api/v1/tts`.
> - Requests from other sites are refused.

## App and routers

**FastAPI hosts routers for each area** (projects, chapters, voices, queue, engines and more) plus the external gateway. See [Internal HTTP API Reference](architecture/internal-api) and [TTS Gateway API](api/overview).

## Live updates

**A websocket broadcasts progress and state** on named topics, so each piece of state has one owner and the UI never polls for it. The contract is in `design-docs/specs/live-events.md`.

## Who may call

**Studio refuses a change a browser says came from another site**, and requests addressed to a host name that isn't this computer. Changes from other devices also need LAN Access.
