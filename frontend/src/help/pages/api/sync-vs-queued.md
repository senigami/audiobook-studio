---
title: Inline vs Queued + Polling
summary: Length decides: short text comes straight back as audio, long text becomes a job you poll.
---

> At a glance
> - Under 500 characters: audio in the response.
> - 500 or more: a job id and a poll URL.
> - Poll until done, then download.

## Inline

**Under 500 characters, the response is the audio file.** If the queue is paused, an inline request gets 503 with a note to resume; if it takes too long, 504.

## Queued

**At 500 characters or more, you get a job.** Poll it until `status` is `done`, then download from `download_url`.

```
POST /api/v1/tts/synthesize    -> {"job_id": "api_ab12cd34", "status": "queued", "poll_url": "/api/v1/tts/jobs/api_ab12cd34"}
GET  /api/v1/tts/jobs/{id}      -> {"job_id": "...", "status": "running", "progress": 0.4, ...}
GET  /api/v1/tts/jobs/{id}      -> {"status": "done", "download_url": "/api/v1/tts/jobs/{id}/audio", ...}
GET  /api/v1/tts/jobs/{id}/audio -> the audio file
```
