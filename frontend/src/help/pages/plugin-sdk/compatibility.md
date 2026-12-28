---
title: Compatibility & Versioning
summary: Studio checks a plugin's versions and method signatures when it loads, so an incompatible plugin fails early with a clear reason instead of halfway through a chapter.
---

> At a glance
> - `min_studio` against this Studio's version.
> - `sdk_version`: same major, minor no newer than installed.
> - Contract versions must match.
> - Required method signatures are checked.

## What's checked

- **`min_studio`:** a plugin that needs a newer Studio is refused; the engine card names both versions.
- **`sdk_version`:** the major must match the installed SDK; the minor must be the same or older.
- **Contract versions** (`studio_tts_manifest`, `contract_version`, `settings_schema_version`, `event_envelope_version`) must be a version Studio knows.
- **Methods:** the five required methods (and any optional ones the plugin overrides) must have the expected signatures.

## When

**At load, and before install.** A zip or GitHub install is checked the same way before anything is unpacked into place.
