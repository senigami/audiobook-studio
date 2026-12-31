---
title: Priority Policies
summary: When your renders and API callers both want an engine, a priority setting decides who goes first.
---

> At a glance
> - `api_priority_mode` in Studio's settings sets the mode.
> - `studio_first` (default), `equal`, `api_first`.
> - The order is strict.

## The modes

| Mode | Behavior |
|---|---|
| `studio_first` | Your own renders go first (the default). |
| `equal` | First come, first served. |
| `api_first` | API jobs go first, for backend-style use. |

## Setting it

**The mode is `api_priority_mode` in Studio's settings**, stored in `state.json`. There's no control for it in the app. The order is strict: under `studio_first`, a gateway job waits until no Studio job is waiting.
