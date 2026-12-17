# ElevenLabs: Audiobook Studio TTS plugin

A cloud text-to-speech engine plugin for
[Audiobook Studio](https://github.com/senigami/audiobook-factory) 2.0. It
speaks with ElevenLabs' hosted voices and offers the account's voices as a
picker in Voice Lab.

## Install

Install it from inside Studio: open the **Engines page**, find ElevenLabs in
the Plugin Registry and press **Install**. Studio fetches the exact release the
registry pins, shows what it will install, and asks you to confirm.

You can also install by hand:

- **GitHub:** paste `https://github.com/senigami/studio-tts-elevenlabs.git`
  into the Engines page's "Install from GitHub" box (a community-style
  install, without the registry's version pin).
- **ZIP:** download this repo as a ZIP and use the Engines page's ZIP upload.

The engine stays in `needs_setup` until you add an **ElevenLabs API key** in
Studio, on the Engines page. Create one at
<https://elevenlabs.io/app/developers/api-keys>. Verify needs only the key: it
checks the key and reports how many characters you have left.

## Resource profile

- **GPU:** none. Synthesis happens in ElevenLabs' cloud.
- **Network:** required at synthesis time.
- **Account:** an ElevenLabs API key. The free plan includes about 10,000
  characters a month; usage is billed under your ElevenLabs account.
- **Audio:** ElevenLabs returns MP3 (`mp3_44100_128`, allowed on the free
  plan). The plugin converts it to WAV with `ffmpeg`, which must be on `PATH`.

## Voices

Pick a voice for each Studio voice profile in Voice Lab (Script panel). The
picker lists your account's voices with a preview button; you can also paste a
voice id. The id is saved as the profile's voice asset id.

## License

The plugin code is licensed under the **MIT License** (see `LICENSE`). Your use
of the ElevenLabs API is governed by ElevenLabs' own terms, separate from this
plugin's license.

## Import contract

This plugin imports only the `studio_plugin_sdk` package, the standard library
and `httpx`. It never imports Studio's `app.*` internals, in any folder, and a
test (`tests/test_elevenlabs_liftability.py`) fails if any file does.

## Running the tests

The tests need no running Studio and no network (HTTP is faked at the httpx
transport), only the SDK and `ffmpeg`. In a Studio checkout run
`pytest tts_engines/tts_elevenlabs/tests` from the checkout root. From a clone
of this repo, point `STUDIO_SDK_PATH` at a directory that contains the
`studio_plugin_sdk` package (a Studio checkout works), or install the SDK:

```bash
pip install pytest httpx
STUDIO_SDK_PATH=/path/to/audiobook-factory pytest tests
```
