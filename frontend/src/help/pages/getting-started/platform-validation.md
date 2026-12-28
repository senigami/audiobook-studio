---
title: Platform Support & Validation
summary: Studio runs on macOS, Windows and Linux. Here are the platform notes and a five-minute check that everything works.
---

> At a glance
> - macOS, Windows and Linux, from source or with Pinokio.
> - XTTS needs Apple Silicon on a Mac, or an NVIDIA GPU for speed on a PC.
> - A short smoke test to confirm a healthy install.

## Platforms

- **macOS:** Apple Silicon runs everything. An Intel Mac runs Studio and cloud engines, but not XTTS.
- **Windows:** use `run.ps1`. An NVIDIA GPU makes XTTS practical.
- **Linux:** use `run.sh`. An NVIDIA GPU makes XTTS practical.

## Smoke test

1. Studio loads at `http://127.0.0.1:8123`.
2. The Engines page shows XTTS as ready (or your cloud engine as verified).
3. Open the demo book, or make one, and render a short line.
4. Restart Studio and check your work is still there.

> Heads up
> if the first model download seems stuck, check your network and free disk space. The model is large, and the first download takes time.
