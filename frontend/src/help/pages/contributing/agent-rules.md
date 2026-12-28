---
title: Engineering Rules
summary: The repo writes its conventions down, so every contributor (human or otherwise) works to the same rules.
---

> At a glance
> - Specs in `design-docs/specs/` are the source of truth.
> - Clear module boundaries.
> - Work isn't done until it's verified.

## Where they live

**The rules are in `design-docs/engineering-rules/`**; its `README.md` points each kind of task to the right rule set (backend boundaries, paths, progress, frontend and more). The specs are in `design-docs/specs/`.

## A few that matter most

- Engine logic stays behind the engine registry and VoiceBridge; nothing else branches on engine ids.
- Importing a module has no side effects.
- Paths from outside are untrusted and go through the secure-join helpers.
- Completion comes from validated artifacts, never from a file existing.
- Every contract and manifest carries a version that's checked at load.
