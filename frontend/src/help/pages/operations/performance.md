---
title: Performance & GPU Tuning
summary: A few levers make local rendering faster and steadier.
---

> At a glance
> - GPU and memory.
> - Parallel segment rendering.
> - Speed estimates that tune themselves.

## GPU and memory

**An NVIDIA GPU with CUDA makes XTTS much faster** (on a Mac, Apple Silicon). Each XTTS worker needs a good chunk of memory, which is what limits parallel rendering.

## Parallel rendering

**Parallel Segment Rendering** in Settings, and **Concurrent Renders** per engine, set how many segments render at once. Studio shows a comfortable number and a most, based on free memory, and won't save a number above the most. *Use automatic* lets Studio choose.

## Estimates

**Studio measures each engine's speed** to keep time estimates honest, and you can reset that calibration on the Engines page. Declare an honest resource profile in a plugin's manifest so scheduling can plan around it.
