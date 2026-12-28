---
title: Paths & Security
summary: Any path that comes from a request, the database, an upload or a name you typed is treated as hostile until proven otherwise.
---

> At a glance
> - `safe_join`, `secure_join_flat`, `find_secure_file`.
> - Traversal is rejected, never quietly fixed.
> - Kept in line with CodeQL.

## Containment

**Never join outside input into a path directly.** The secure-join helpers keep every resolved path inside its intended folder and reject anything that tries to climb out.

## Why it matters

**Paths are an attack surface.** Handling them the same way everywhere, and keeping CodeQL clean, closes off a whole class of bugs. Error messages never include file paths either.
