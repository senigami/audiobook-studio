---
title: Endpoints Reference
summary: The gateway is small. These are the routes.
---

> At a glance
> - List engines.
> - Synthesize and preview.
> - Poll a job and fetch its audio.

## Routes

| Method and path | Purpose |
|---|---|
| `GET /api/v1/tts/engines` | List installed engines. |
| `GET /api/v1/tts/engines/{id}` | Details for one engine. |
| `POST /api/v1/tts/synthesize` | Render text (inline or queued). |
| `POST /api/v1/tts/preview` | A quick preview; always inline, under 500 characters. |
| `GET /api/v1/tts/jobs/{id}` | A queued job's status and progress. |
| `GET /api/v1/tts/jobs/{id}/audio` | Download a finished job's audio. |

## Synthesize body

| Field | Meaning |
|---|---|
| `engine_id` | Required. Which engine, such as `xtts`. |
| `text` | Required. Up to 100,000 characters. |
| `voice_ref` | A voice profile name (or reference audio). |
| `language` | Defaults to `en`. |
| `output_format` | `wav` (default), `mp3`, `ogg` or `flac`. |
| `settings` | Engine-specific overrides. |

See [Inline vs Queued + Polling](api/sync-vs-queued) and [Examples](api/examples).
