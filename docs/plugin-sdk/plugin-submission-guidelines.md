# Plugin Submission Guidelines

Thanks for building a plugin for Audiobook Studio. New engines are welcome, local or cloud.

This page covers how to submit one, what review looks for, and the security bar, for plugins headed for the official registry or a recommended list.

## Submission process

1.  **Preparation**: Ensure your plugin follows the [Plugin Guide](plugin-guide.md) and passes the [Submission Checklist](plugin-guide.md#submission-checklist).
2.  **Packaging**:
    *   **Folder plugin**: a `tts_<engine_id>` folder with a `manifest.json`, installed by zip or GitHub import. Pip entry-point plugins are not supported.
3.  **Fork and PR**:
    *   Fork the repository.
    *   Plugins live in their own repositories. The official registry (`app/engines/official_registry.json`) only lists repositories owned by the project's GitHub account, each pinned to a commit, so open an issue to propose your engine first. See [Publishing a TTS plugin](publishing-a-plugin.md#the-official-list).
    *   Submit a Pull Request (PR) with a clear description of the engine's capabilities and dependencies.

---

## Review process

Maintainers will review your plugin against three primary categories: **Safety**, **Stability**, and **Compatibility**.

### 1. Safety and Security Audit
Because plugins run as raw Python code, we perform a strict manual audit of the source code:
*   **Imports**: No imports from `app.*` or other internal Studio modules.
*   **File Access**: No reads or writes outside the plugin's own folder or the requested `output_path`.
*   **Network**: No unauthorized outbound network calls (e.g., telemetry or auto-updates) unless explicitly documented and user-disclosable.
*   **Dependencies**: Review of `requirements.txt`. We avoid plugins that require conflicting versions of core dependencies (e.g., `torch`, `fastapi`).
*   **Versioned manifest**: `manifest.json` must declare `studio_tts_manifest` ("1.0"), `contract_version`, `sdk_version`, `settings_schema_version`, and `event_envelope_version`. These are validated at load time; a plugin with missing or mismatched version fields is rejected before it ever reaches the safety/stability review. See [`design-docs/specs/plugin-contract.md`](https://github.com/senigami/audiobook-studio/blob/studio-2.0/design-docs/specs/plugin-contract.md) for the current required values.

### 2. Stability and Performance
*   **Environment Check**: Does `check_env()` provide a clear and helpful error message if dependencies (like FFmpeg or GPU drivers) are missing?
*   **Resource Management**: Does the plugin correctly release VRAM/RAM in `shutdown()`? Does it avoid blocking the main thread during heavy computation?
*   **Verification**: The plugin must pass a **Verification Synthesis** pass in a standard environment.
*   **Test suite**: The plugin should ship its own `tests/` directory exercising `check_env()`, `settings_schema()`, and a basic `synthesize()`/`preview()` pass. This is collected automatically by the root pytest run, and can be run in isolation with `./venv/bin/python -m pytest tts_engines/tts_<name>/tests`.

### 3. User Experience
*   **Settings Schema**: Is the `settings_schema()` intuitive? Does it use appropriate field types (e.g., ranges for sliders, enums for dropdowns)?
*   **Documentation**: Does the plugin include a `README.md` with setup instructions and model licensing information?

---

## Acceptance criteria

To be accepted into the official registry, a plugin should:
1.  **Pass all security audits**.
2.  **Be self-contained**: It should not require manual system-level configuration beyond standard `pip install` (or a guided `check_env()` setup).
3.  **Provide a "Good" default**: The default settings should produce high-quality audio out of the box.
4.  **Have a clear license**: The plugin code must be compatible with the project's licence (Apache License 2.0), and the underlying TTS model must have a clear usage policy.

## Maintenance expectation

By submitting a plugin to the official registry, you agree to:
*   **Fix breaking changes**: Keep the plugin updated as the Studio SDK evolves.
*   **Respond to issues**: Help users who report engine-specific bugs.

*Note: Maintainers reserve the right to move under-maintained or broken plugins to a "Legacy" category or remove them if they pose security risks.*
