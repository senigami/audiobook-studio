---
title: manifest.json Reference
summary: The manifest is the engine's contract with Studio. It is read and validated before any of the plugin's code runs.
---

> At a glance
> - Identity: `engine_id`, `display_name`, `version`, `entry_class`.
> - Version gates: `min_studio`, `sdk_version` and the contract versions.
> - Capabilities, languages and resources.
> - A `behavior` block that drives Studio's handling.

## Core fields

| Field | Purpose |
|---|---|
| `engine_id` | Stable id; the folder is `tts_<engine_id>`. |
| `display_name` | The name shown in Studio. |
| `version` | The plugin's own version. |
| `entry_class` | Where the engine class lives, such as `interface:MyEngine`. |
| `min_studio` | The oldest Studio it runs on. A newer requirement is refused with a clear message. |
| `studio_tts_manifest`, `contract_version`, `sdk_version`, `settings_schema_version`, `event_envelope_version` | The versions of each contract it was written against, checked at load. |
| `capabilities` | Must include `synthesis`; may add `preview`, `voice_cloning`. |
| `languages` | Languages it speaks. |
| `resource` | `gpu`, `vram_mb`, `cpu_heavy`, for scheduling. |
| `local`, `cloud`, `network` | Whether it runs locally and whether it calls out. |

## Behavior block

**`behavior` holds what Studio would otherwise special-case:** `text_chunk_limit` and `text_split_target`, a `progress_pattern`, `features` (such as `stock_voices`), `sanitize_categories` and more. See [Behavior Metadata](plugin-sdk/behavior-metadata).

## Optional blocks

**`distribution`** names the plugin's repository. **`dependency_check`** set to `external` tells Studio the engine manages its own environment, as XTTS does.
