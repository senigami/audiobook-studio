---
title: Artifacts, Reuse & Recovery
summary: Studio decides what's finished by checking validated audio records, not by whether a file is sitting on disk. That's what makes reuse and recovery dependable.
---

> At a glance
> - Done means a **validated artifact**, not a file.
> - Unchanged audio is **reused**.
> - Work **recovers** after a restart.
> - A re-render keeps the old audio until the new one is ready.

## Validated, not just present

**A stray file doesn't mean a line is done.** Studio records each finished piece of audio with its details and checks it. A half-written or out-of-date file is never mistaken for finished work.

## Reuse

**If a line hasn't changed, its audio is reused.** Editing one line doesn't re-render the chapter. After you edit a rendered chapter, a preview shows which lines need a new render before anything happens.

## Recovery

**Studio checks its work when it starts.** A chapter that was rendering when Studio closed picks up again and keeps the lines already done. Re-rendering a chapter keeps the old audio until the new audio is ready, so a failed or cancelled render loses nothing. See [Backups & Recovery](operations/backups-recovery).
