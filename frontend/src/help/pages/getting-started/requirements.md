---
title: Requirements
summary: A few basics before you install. The local engine likes a GPU, but you can start without one.
---

> At a glance
> - Runs on **macOS, Linux and Windows**.
> - **Python 3.11+**, Node 20.19+ or 22.12+, and FFmpeg.
> - An NVIDIA GPU makes local rendering much faster.
> - Room on disk for models and audio.

## Operating system

**Studio runs on macOS, Linux and Windows.** On a Mac, the local XTTS engine needs Apple Silicon. An Intel Mac runs Studio and the cloud engines, but not XTTS, and the Engines page says so.

## Software

- **Python 3.11 or newer:** for the app and the engine environment.
- **Node 20.19 or newer (22.12 or newer if you use 22):** to build the frontend.
- **FFmpeg:** for assembly and format conversion.

> Note
> Pinokio installs most of this for you.

## Hardware

**An NVIDIA GPU with CUDA makes XTTS much faster**, but you can try Studio without one. A PC without an NVIDIA card gets a note on the Engines page suggesting a cloud engine. See [Performance & GPU Tuning](operations/performance).

## Disk space

Leave room for the engine model (downloaded the first time it's used) and for your books and audio.
