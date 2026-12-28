---
title: Examples
summary: Calls you can copy, paste, or hand to your own assistant to wire up.
---

> At a glance
> - List engines.
> - Render a short line.
> - Queue, poll and download a long one.

## List engines

```
curl -H "Authorization: Bearer $KEY" \
     http://127.0.0.1:8123/api/v1/tts/engines
```

## A short line

```
curl -X POST http://127.0.0.1:8123/api/v1/tts/synthesize \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"engine_id": "xtts", "text": "Chapter one.", "voice_ref": "Gravel Road"}' \
  -o chapter-one.wav
```

## A long passage

```
# 500+ characters returns {"job_id": "api_ab12cd34", "status": "queued", "poll_url": "/api/v1/tts/jobs/api_ab12cd34"}
curl -H "Authorization: Bearer $KEY" http://127.0.0.1:8123/api/v1/tts/jobs/api_ab12cd34
curl -H "Authorization: Bearer $KEY" -o passage.wav \
     http://127.0.0.1:8123/api/v1/tts/jobs/api_ab12cd34/audio
```
