---
title: Using the Template
summary: Don't start from a blank page. Copy the template and fill in the gaps.
---

> At a glance
> - Copy the engine template.
> - Edit the manifest and settings schema.
> - Implement the five methods and run the contract test.

## Steps

1. Copy the template (`docs/plugin-sdk/plugin-template/`, or `design-docs/specs/engine-bundle-template/`) into a `tts_<id>` folder.
2. Edit `manifest.json`: id, entry class, versions, capabilities, behavior.
3. Describe options in `settings_schema.json` and dependencies in `requirements.txt`.
4. Implement `info`, `check_env`, `check_request`, `synthesize` and `settings_schema`.
5. Run the contract test, then put the folder in its own repo to share it.

See [Engine Contract & Hooks](plugin-sdk/engine-contract) and [Testing Your Plugin](plugin-sdk/testing).
