---
title: Environment Variables
summary: A handful of environment variables move Studio's folders or change its behavior.
---

> At a glance
> - Storage roots.
> - Plugin locations.
> - The XTTS environment, hosts and priority.

| Variable | Purpose |
|---|---|
| `AUDIOBOOK_BASE_DIR` | The app's own folder. |
| `AUDIOBOOK_STUDIO_DATA_DIR` | One folder for your whole library: books, voices, engine settings, logs and the database files. Unset, the library sits in the app's folder. The Pinokio launcher sets it so Reset keeps your work. |
| `PROJECTS_DIR` / `VOICES_DIR` | Where books and voices live. |
| `PLUGINS_DIR` / `PLUGIN_DATA_DIR` | Where engines and their data live. |
| `XTTS_ENV_DIR` / `TTS_ENV_DIR` | Where the XTTS environment lives. |
| `AUDIOBOOK_STUDIO_ALLOWED_HOSTS` | Extra host names Studio answers to (comma-separated). |
| `AUDIOBOOK_STUDIO_HOST` / `AUDIOBOOK_STUDIO_PORT` | The launcher's default address and port. |
| `AUDIOBOOK_STUDIO_RELOAD` | Turn on auto-reload. |
| `AUDIOBOOK_STUDIO_DEMO_ZIP` | A different demo library zip. |
| `AUDIOBOOK_STUDIO_INSTALL_DEMO` | Set to `0` to skip the demo library offer. |

> Note
> `app/core/config.py` has the full list.
