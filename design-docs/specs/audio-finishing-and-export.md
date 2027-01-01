# Audio Finishing and Export Contract

```
spec_version: 1.1.0
status: active
sources:
  - app/engines/export_presets.py
  - app/engines/audio_finishing.py
  - app/domain/projects/finishing.py
  - app/orchestration/tasks/assembly.py
  - app/api/routers/projects_assembly.py
  - frontend/src/pages/Book/components/AssemblyOutputOptions.tsx
```

> **TL;DR:** A book keeps its own finishing and export settings. Every setting defaults to off or
> to the M4B audiobook, so a book with no settings assembles exactly as it did before. Nothing here
> ever rewrites a rendered chapter WAV.

## Changelog

| Version | Date | Change |
|---------|------|--------|
| 1.1.0 | 2027-01-01 | Silence trim at assembly, with a per-book strength (off, light, medium, strong). Off by default. |
| 1.0.0 | 2027-01-01 | Initial spec: per-book finishing settings and named export presets (M4B, ACX, Podcast, Custom). |

## 1. Per-book finishing settings

- Stored as JSON in `finishing.json` in the book's folder (`projects/<id>/`), written whole under a
  temporary name and renamed. No database column and no schema migration. The JSON carries
  `version` (`FINISHING_SETTINGS_VERSION`, now 1). A missing file, unreadable JSON, a value that fails
  validation, or another version all read as the defaults; a warning is logged and nothing is
  rewritten until the next save.
- `GET /api/projects/{id}/finishing` answers `{settings, presets}`. `PUT` takes a JSON body with
  any subset of the settings, merges it over the stored ones, validates the result and answers
  `{status, settings}`; a bad value answers 400 and saves nothing.
- `POST /api/projects/{id}/assemble` reads the stored settings. It takes no finishing fields of
  its own, so what the picker showed is what the assembly uses.

## 2. Export presets

| Id | Output | Encoding |
|----|--------|----------|
| `m4b` (default) | one `.m4b` with chapter markers | AAC, mono, `AUDIOBOOK_BITRATE` |
| `acx` | `.zip` with one MP3 per chapter, named `NNN Title.mp3` | MP3 192 kbps constant, 44.1 kHz, mono |
| `podcast` | one `.mp3` | MP3 128 kbps, 44.1 kHz, mono |
| `custom` | `m4b`, `mp3` or `mp3_chapters` | bitrate 32 to 320 kbps; for MP3 also sample rate (22050, 24000, 44100, 48000) and channels (1 or 2) |

- The list lives in `app/engines/export_presets.py` (`EXPORT_PRESETS_VERSION`). The frontend shows
  the presets the server lists; it holds no copy of their encodings.
- The assemble route resolves the preset and puts it on `AssemblyTask.export_preset`. The default
  preset is passed as `None`, and the task then calls `assemble_audiobook` with the arguments it
  always did. The preset is part of `describe()` and `from_task_context()`.
- A custom M4B bitrate caches its pre-encoded chapters as `<stem>.b<kbps>.m4a`, apart from the
  default cache.
- MP3 outputs are built in a `.assembly_tmp_*` folder inside the book's `m4b/` folder and written
  as `<name>.part`, renamed into place only when whole. Cancel, failure and a restart remove both
  (`cleanup_interrupted_assembly`).
- The book's output folder lists, serves and deletes `.m4b`, `.mp3` and `.zip`
  (`AUDIOBOOK_OUTPUT_EXTENSIONS`). A zip is not probed for length.

## 3. Silence trim

- Setting `silence_trim`: `off` (default), `light`, `medium` or `strong`, per book.
- Applied at assembly only, to each chapter on its way in (`finish_chapters` in
  `app/engines/audio_finishing.py`). ffmpeg `silenceremove` cuts a gap longer than the strength's
  limit down to that limit and leaves shorter gaps alone:

  | Strength | Longest gap left | Counts as silence below |
  |----------|------------------|-------------------------|
  | light | 1.2 s | -50 dB |
  | medium | 0.8 s | -45 dB |
  | strong | 0.5 s | -40 dB |

- The trimmed copy is written to the run's `.assembly_tmp_*` folder and removed when the run ends.
  The rendered chapter WAV is only read. Setting the strength back to `off` assembles the
  untouched audio again.
- `AssemblyTask.silence_trim` is part of `describe()` and `from_task_context()`. With `off` the
  task takes the same path as before this setting existed.
- A finished chapter is remade on every run, so its pre-encoded M4B copy is not kept
  (`remove_finished_chapter_caches`). An assembly with trim on re-encodes every chapter.
- Chapter playback, chapter MP3 export and the video sample are not trimmed.

## 4. UI

The assembly picker on Publish shows an **Export preset** inset list (title plus detail rows, one
picked) between the chapter list and the buttons. Picking **Custom** shows its format, bitrate,
sample rate and channels. A change is saved at once; a failed save puts the old choice back and
says so. A **Finishing** list below it holds **Trim silence** (a title plus detail row with a
trailing menu). When the settings cannot be read the options are hidden and assembly still works.
