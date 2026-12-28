---
title: Maintenance Scripts
summary: A few scripts help with stats, recovery and development.
---

> At a glance
> - Backfill stats.
> - Recover books from disk.
> - Hooks, dev helper and checks.

## Data

- **`backfill_stats.py`:** recompute stats and durations.
- **`recover_projects_from_disk.py`:** rebuild book records from the files on disk.
- **`repair_voice_engine_drift.py`:** fix voices whose engine setting drifted.

## Development

- **`install_hooks.sh`** and **`dev.sh`** for local development.
- **`validate_plugin_manifests.py`** checks plugin manifests the same way the loader does.

See [Testing & Verification](contributing/testing-verification).
