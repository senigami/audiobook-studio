# ADR-0016: Studio Owns Which Bundled Engines Turn On at First Start

**Date:** 2026-12-25
**Status:** Accepted
**Deciders:** Studio owner (chose "Auto-verify and enable" for #635); the list's home is a builder call

## Context

After a fresh install or a v1 upgrade, XTTS starts unverified and off, so nothing renders until the user turns it on from the Engines page. The owner chose to verify XTTS in the background at first start and turn it on when the check passes. Something has to say which engines get that treatment, without the queue, routes or UI branching on an engine id.

Two places could hold it:

1. A capability flag in the plugin manifest (for example `auto_enable`).
2. A Studio-owned list next to `BUILT_IN_ENGINE_IDS` in `app/engines/engine_ids.py`, read only by the first-start module behind `VoiceBridge`.

## Decision

Option 2. `FIRST_START_ENGINE_IDS = frozenset({"xtts"})` in `engine_ids.py`, read by `app/engines/first_start.py`, which talks to the TTS Server only through `VoiceBridge` (`describe_registry`, `verify_engine`, `update_engine_settings`). `app/core/boot.py` starts it on a daemon thread after the TTS Server starts.

## Why

- `engine_ids.py` already rules that Studio, not a manifest, decides which engines are bundled. A manifest flag would let any imported plugin opt itself in to running its self-test at every boot.
- The list sits in the one engine-id module every layer already shares, so the engine id never appears in queue, route or UI code.

## Consequences

- Adding another bundled engine to first start is a one-line Studio change, reviewed like any code change.
- The state is the versioned `engine_first_start` setting (spec: engines-and-plugins.md 1.16.0, "First start: bundled engines").
