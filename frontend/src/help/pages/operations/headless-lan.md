---
title: Headless & LAN Exposure
summary: You can run Studio on one machine and use it from another. It lets other devices look by default; changing things takes a switch only the host can flip.
---

> At a glance
> - Listens on your network by default.
> - Changes from other devices need LAN Access.
> - Only known host names are answered.

## Reaching it

**The launcher listens on every interface by default**, so other devices can open `http://<this-computer>:8123`. Start it with `--host 127.0.0.1` to keep it to this computer.

## Looking versus changing

**Other devices can browse without help.** Creating, editing, deleting or rendering from another device needs **LAN Access** on (Settings > General), and it can only be turned on from the computer running Studio.

## Host names

**Studio answers to `localhost`, `.localhost` names, IP addresses and this computer's own names.** For anything else (a router DNS name, say), add it to `allowed_hosts` in the settings or set `AUDIOBOOK_STUDIO_ALLOWED_HOSTS`. A refused name gets a page explaining which setting to change.

## The gateway

**The API always needs its key and is rate-limited.** Put a reverse proxy with TLS in front for anything beyond your own network. See [Authentication & Rate Limiting](api/auth).
