# Voxtral (Mistral AI) — Audiobook Studio TTS plugin

Voxtral is the official cloud text-to-speech engine plugin for
[Audiobook Studio](https://github.com/StevenDunn/audiobook-factory) 2.0. It
synthesizes via Mistral AI's Voxtral API and demonstrates the recommended
plugin layout for an engine that calls a remote service while exposing the
same Studio-facing interface contract as a local engine.

## Install

Install it from inside Studio: open the **Engines page**, find Voxtral in the
Plugin Registry and press **Install**. Studio fetches the exact release the
registry pins, shows what it will install, and asks you to confirm.

You can also install by hand:

- **GitHub:** paste `https://github.com/senigami/studio-tts-voxtral.git` into
  the Engines page's "Install from GitHub" box (a community-style install,
  without the registry's version pin).
- **ZIP:** download this repo as a ZIP and use the Engines page's ZIP upload.

The engine stays in `needs_setup` until you add a **Mistral API key** on the
Engines page. Mistral's speech API is pay-as-you-go; see
<https://mistral.ai/pricing>.

## Resource profile

- **GPU:** none — synthesis happens in Mistral's cloud.
- **Network:** required at synthesis time.
- **Account:** a Mistral API key (usage billed under your Mistral account).
- **Languages:** en, fr, es, de, it, pt.

## Licences

The code is MIT (see `LICENSE`). The bundled voice sample `assets/sample.mp3` is
not MIT and may be used only to verify this engine; see `NOTICE.md`.

## License

The plugin code is licensed under the **MIT License** (see `LICENSE`). The
engine requires a Mistral API key to synthesize; your use of the Voxtral API
is governed by Mistral AI's own terms of service, separate from this plugin's
license.

## Import contract

This plugin imports only the `studio_plugin_sdk` package, the standard library,
`httpx` and its own modules. It never imports Studio's `app.*` internals, in
any folder and at any scope. Everything it needs from the host (settings, the
job and segment records, the lexicon, audio conversion, the synthesis bridge)
comes through the plugin context, `studio_plugin_sdk.get_plugin_ctx("voxtral")`.
It needs SDK 1.4 or newer, which the manifest declares as `sdk_version`.
A test (`tests/test_voxtral_liftability.py`) fails if any file in this repo
imports the host.

## Public contract

- `manifest.json` declares Studio-facing entrypoints, behavior, and the
  `distribution` block pointing back at this repo.
- `settings_schema.json` declares user-editable settings and read-only
  computed values for the Settings UI.
- `interface.py` is the public Python surface Studio loads.

Everything under `plugin/` is internal implementation detail.

## Standalone usage

The engine can run as a standalone CLI without the Studio app:

```bash
pip install -r requirements.txt
export MISTRAL_API_KEY="your-key"
python cli.py --text "Hello" --out output.wav --voice-id "mistral-tts-latest"
```

## CLI Builder Harness

This plugin includes a [CLI Builder Harness](./preview/index.html) to help you
compose `cli.py` commands and visualize the JSON state contract without a
running server.

## Studio Dev Mode

For an accurate UI preview, use the Studio-hosted Dev Mode. It renders the
real Studio UI components using fixtures defined in
[dev/scenarios.json](./dev/scenarios.json). Enable Dev Mode in Studio settings
or run with `VITE_DEV_MODE=true`, then open the Plugin Developer tab.

## Internal layout

- `plugin/server/` implements the TTS Server `StudioTTSEngine` contract.
- `plugin/studio/` contains the Studio-side adapter and job handlers; they
  reach the host only through the plugin context.
- `plugin/core/` contains Voxtral API and audio conversion helpers.
- `tests/` travels with the plugin (see below).

Mutable runtime data is stored by Studio in `plugin_data/voxtral/`, not in
this plugin source folder.

## Running the tests

The tests need no running Studio, only the SDK. In a Studio checkout run
`pytest tts_engines/tts_voxtral/tests` from the checkout root. From a clone of
this repo, point `STUDIO_SDK_PATH` at a directory that contains the
`studio_plugin_sdk` package (a Studio checkout works), or install the SDK:

```bash
pip install pytest httpx
STUDIO_SDK_PATH=/path/to/audiobook-factory pytest tests
```
