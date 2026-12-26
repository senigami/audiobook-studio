# Studio as a Local TTS Gateway

Your scripts, Home Assistant or a local assistant can ask Studio for speech over HTTP, using the engines you have installed. Requests share the queue with Studio's own work.

## Turning it on

The gateway is off until you turn it on:

1. Open **Settings > Outside apps** in the sidebar.
2. Turn on **Allow outside apps**. Studio makes an access key.
3. Press **Show** or **Copy key** to get the key. **Reset key** makes a new one and stops the old one.

Only the computer running Studio can turn the gateway on, or show or change its key. The **Status** row on the same page shows what the server answers a caller with no key.

Interactive docs (they need the key too):

- Swagger UI: `http://localhost:8123/api/v1/tts/docs`
- OpenAPI JSON: `http://localhost:8123/api/v1/tts/openapi`

## Security

- **A key on every request.** Send `Authorization: Bearer <your-key>`. There is no keyless mode: with the gateway off, or with no key set, every call gets 403.
- **Rate limit.** Each caller address gets 30 requests a minute; more returns 429.
- **Other machines.** Studio listens on your network by default, so other devices can call the gateway with the key. Start Studio with `--host 127.0.0.1` (`-BindHost 127.0.0.1` on Windows) to keep it to this computer, and put a reverse proxy with TLS in front of it for anything beyond your own network.

## Usage

### List engines

```bash
curl http://localhost:8123/api/v1/tts/engines \
  -H "Authorization: Bearer your-api-key"
```

### Synthesize

`POST /api/v1/tts/synthesize` takes:

| Field | Meaning |
| --- | --- |
| `engine_id` | Required. Which engine, such as `xtts`. |
| `text` | Required. Up to 100,000 characters. |
| `voice_ref` | A voice profile name (or reference audio path). |
| `language` | Defaults to `en`. |
| `output_format` | `wav` (default), `mp3`, `ogg` or `flac`. |
| `settings` | Engine-specific overrides. |

Text under 500 characters comes back as the audio file. If the queue is paused you get 503; if the render takes too long, 504.

```bash
curl -X POST http://localhost:8123/api/v1/tts/synthesize \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"engine_id": "xtts", "text": "Hello from Audiobook Studio.", "voice_ref": "Gravel Road"}' \
  --output hello.wav
```

`POST /api/v1/tts/preview` takes the same body for a quick inline preview (text under 500 characters).

### Long text: poll, then download

At 500 characters or more you get `{"job_id": ..., "status": "queued", "poll_url": ...}`. Poll until `status` is `done`, then fetch the audio.

```python
import time
import requests

API = "http://localhost:8123/api/v1/tts"
HEADERS = {"Authorization": "Bearer your-api-key"}

job = requests.post(f"{API}/synthesize", headers=HEADERS, json={
    "engine_id": "xtts",
    "voice_ref": "Gravel Road",
    "text": "A long passage that needs background rendering...",
}).json()

while True:
    status = requests.get(f"{API}/jobs/{job['job_id']}", headers=HEADERS).json()
    if status["status"] == "done":
        audio = requests.get(f"{API}/jobs/{job['job_id']}/audio", headers=HEADERS)
        with open("result.wav", "wb") as f:
            f.write(audio.content)
        break
    if status["status"] in ("failed", "cancelled"):
        print(status.get("message"))
        break
    time.sleep(1)
```

The job status also carries `progress` and, once done, `download_url`.

## Priority

Gateway jobs and Studio's own renders share one queue. The `api_priority_mode` setting (stored in `state.json`; there's no control for it in the app) chooses who goes first:

- `studio_first` (default): your own renders go first.
- `equal`: first come, first served.
- `api_first`: gateway jobs go first.

The order is strict: under `studio_first`, a gateway job waits until no Studio job is waiting.
