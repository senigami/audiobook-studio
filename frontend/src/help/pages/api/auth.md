---
title: Authentication & Rate Limiting
summary: Every gateway route needs the key, and every caller is rate-limited.
---

> At a glance
> - Bearer key on every request.
> - A per-address rate limit (429 when exceeded).
> - No keyless mode.

## The key

**Send `Authorization: Bearer <key>` on every call.** There's no keyless mode.

```
curl -H "Authorization: Bearer $STUDIO_API_KEY" \
     http://127.0.0.1:8123/api/v1/tts/engines
```

## Rate limit

**Each caller address gets 30 requests a minute.** More than that and the gateway answers 429.

## From other machines

**Other machines can reach the gateway only with LAN Access on** (Settings > General), and they still need the key. Consider a reverse proxy with TLS for anything beyond your own network. See [Headless & LAN Exposure](operations/headless-lan).
