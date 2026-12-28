---
title: Upgrading from 1.x
summary: Studio moves a 1.x workspace into the 2.0 layout by itself the first time it starts. Your books, chapters, audio and voices come along.
---

> At a glance
> - Books in the old flat folders move into the new layout at startup.
> - Nothing is removed from the old place until the new copy is in place.
> - Your speed calibration and render history are kept.

## Books and audio

**Books stored in the old flat folders move into per-chapter folders when Studio starts.** Studio begins serving once the move finishes, and the log says how many books need it. A chapter's audio record is updated when its file moves, so it still shows as rendered.

## Safety

- A file leaves the old place only once the new copy is in place.
- Anything that couldn't be moved stays where it was and is named in the log.
- A book whose settings file can't be read is skipped and left as it was.

## Settings and history

**Your speed calibration is kept**, and render history is imported once. Jobs queued while that happens are kept.

## Engines

**XTTS comes with Studio.** Voxtral and ElevenLabs are separate installs from the Engines page. Voices assigned to them, and the keys you saved, are kept; until you install the engine, those voices say it isn't installed. Engines installed with pip are no longer found; reinstall them from the Engines page.

> Tip
> Make a backup of any book you care about before upgrading. See [Backups](user-guide/backups-tab).
