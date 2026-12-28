---
title: First Run
summary: Starting Studio is one command. The first launch does a little extra work, then the app is ready in your browser.
---

> At a glance
> - Start it with the launcher; open `http://127.0.0.1:8123`.
> - XTTS downloads its model the first time it's used.
> - An empty library shows a short checklist.

## Start Studio

**Run the launcher and wait for it to come up.** It starts the app, which starts the managed TTS Server. While it starts, the page shows the outline of the library with placeholder rows. Then open `http://127.0.0.1:8123`.

## The first time

- **Model download:** XTTS fetches its model the first time it's needed. It can take a while, and the terminal shows progress.
- **Folders:** Studio creates its projects, voices and working folders.
- **Plugins:** installed engines are found and registered with the TTS Server.

## The first-run checklist

An empty library shows three steps: pick a voice, add a manuscript, and render your first chapter. Or take the [5-Minute Workflow Tour](getting-started/quick-tour).
