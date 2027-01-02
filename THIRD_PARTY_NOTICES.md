# Third-party notices

Audiobook Studio's own code is licensed under the Apache License 2.0 (see `LICENSE.txt` and `NOTICE.txt`). The name and logos are covered by `TRADEMARKS.md`. Everything below is by other people and keeps its own terms.

The Apache License 2.0 covers everything in this repository except: the logo files listed in `TRADEMARKS.md`; the voice files that come with the Studio Voice Licence (`licenses/STUDIO-VOICE-LICENSE.md`); and the third-party components, voices and assets listed here.

## Web interface bundle

The packages bundled into the web interface carry their own copyright notices and licenses. A full list with the license text of every bundled package is written to `frontend/dist/THIRD-PARTY-LICENSES.txt` each time the interface is built, and a copy for the interactive demo is committed at `docs/demo/THIRD-PARTY-LICENSES.txt`. The demo is built in tour-only mode, which leaves out the internal stage that uses React Router, so React Router is not in the demo's list.

Production dependencies by license, as recorded in `frontend/package-lock.json`. No family is outside MIT, ISC, BSD, Apache-2.0, 0BSD and OFL-1.1, so none needs review.

- 0BSD: tslib 2.8.1
- BSD-3-Clause: wavesurfer.js 7.12.8
- ISC: lucide-react 0.563.0
- MIT: @babel/runtime 7.29.7, cookie 1.1.1, framer-motion 12.29.2, html-parse-stringify 3.0.1, i18next 26.3.4, motion-dom 12.29.2, motion-utils 12.29.2, react 19.2.4, react-dom 19.2.4, react-i18next 17.0.8, react-router 7.18.8, react-router-dom 7.18.8, scheduler 0.27.0, set-cookie-parser 2.7.3, use-sync-external-store 1.6.0, void-elements 3.1.0
- OFL-1.1: the font packages listed in the next section

The generated list also covers the font packages that end up in the bundle.

## Fonts

The fonts are licensed under the SIL Open Font License 1.1 (`licenses/OFL-1.1.txt`). Built font files are committed under `docs/demo/assets/` (81 files). Copyright lines are as found in each package's `LICENSE` file.

- @fontsource/atkinson-hyperlegible 5.2.8: Copyright 2020 Braille Institute of America, Inc.
- @fontsource/geist-mono 5.2.8: Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)
- @fontsource/source-serif-4 5.2.9: Google Inc.
- @fontsource/space-grotesk 5.2.10: Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk)
- @fontsource-variable/fraunces 5.2.9: Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces)
- @fontsource-variable/geist 5.2.9: Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font)
- @fontsource-variable/inter 5.2.8: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)
- @fontsource-variable/lexend 5.2.11: Copyright 2019 The Lexend Project Authors (https://github.com/googlefonts/lexend)
- @fontsource-variable/newsreader 5.2.10: Copyright 2020 The Newsreader Project Authors (http://github.com/productiontype/Newsreader)
- @fontsource-variable/roboto-serif 5.2.9: Copyright 2020 The Roboto Serif Project Authors (https://github.com/googlefonts/RobotoSerif)
- @fontsource-variable/source-serif-4 5.2.9: Google Inc.

## Installed at setup, not distributed with this repository

Python packages from `requirements.txt` and, for the XTTS engine, from `tts_engines/tts_xtts/requirements.txt`. These are downloaded by the setup scripts, not shipped here. Versions and licenses are taken from installed package metadata. Where a package had no usable license field, the license comes from its classifier or the first words of its license text.

| Package | Version | License |
|---|---|---|
| fastapi | 0.168.4 | MIT |
| uvicorn | 0.58.0 | BSD-3-Clause |
| websockets | 17.4 | BSD-3-Clause |
| jinja2 | 3.1.6 | BSD-3-Clause |
| python-multipart | 0.0.37 | Apache-2.0 |
| httpx | 0.29.0 | BSD-3-Clause |
| pytest | 9.0.2 | MIT |
| watchdog | 7.1.1 | Apache-2.0 |
| ruff | 0.15.1 | MIT |
| pytest-cov | 7.0.0 | MIT |
| psutil | 7.2.2 | BSD-3-Clause |
| jsonschema | 4.26.0 | MIT |
| pillow | 13.0.0 | MIT-CMU |
| huggingface_hub | 2.8.0 (app), 0.36.2 (XTTS engine) | Apache-2.0 |
| starlette | 1.11.2 | BSD-3-Clause |
| pydantic | 2.14.4 | MIT |
| coqui-tts | 0.27.5 | MPL-2.0 |
| torch | 2.11.0 | BSD-3-Clause |
| torchaudio | 2.11.0 | BSD-3-Clause |
| torchvision | 0.26.0 | BSD-3-Clause |
| torchcodec | 0.11.0 | BSD-3-Clause |
| transformers | 4.57.6 | Apache 2.0 |
| coqpit-config | 0.2.4 | MIT |
| requests | 2.34.2 | Apache-2.0 |
| six | 1.17.0 | MIT |

`ffmpeg` is used if it is installed on your system. It is not distributed with this project. Its license depends on how your copy was built.

## AI models and services

- XTTS-v2 model (downloaded on first use of the XTTS engine): Coqui Public Model License 1.0.0. It allows non-commercial use only, of the model and of its outputs. The text is in `tts_engines/tts_xtts/LICENSE`. Audio made with this model cannot be used commercially, whatever the voice license says. The XTTS plugin's `manifest.json` says `CPML-1.0`; that is the model's license (the plugin's own code is not yet labelled separately).
- Voxtral plugin (installed from `https://github.com/senigami/studio-tts-voxtral`, not shipped in this repository): the wrapper code is MIT, "Copyright (c) 2026 Audiobook Studio contributors". The manifest lists Mistral AI as author and MIT as license: the MIT label describes the wrapper only, and Mistral AI did not write it. The Voxtral open-weights model has its own license; read its model card. The hosted API the plugin calls is governed by Mistral AI's own terms. The plugin's test voice clip is covered in its own `NOTICE.md`.
- ElevenLabs plugin (installed from `https://github.com/senigami/studio-tts-elevenlabs`, not shipped in this repository): the wrapper code is MIT, "Copyright (c) 2026 Audiobook Studio contributors". ElevenLabs did not write it. The hosted API the plugin calls, and the voices it returns, are governed by ElevenLabs' own terms; check your plan's rules on commercial use and on the premade voices. No audio from ElevenLabs is shipped in either repository.
- `tts_mixed` has no license file of its own and delegates to other engines; it falls under the repository license.

## Studio Voice Licence: what it covers

- **No voice file in this repository today.** The licence applies only to a `latent.pth` that travels with a copy of `STUDIO-VOICE-LICENSE.md` (`licenses/studio-narrator/README.md`). It is kept for a future recording.
- **The Studio Narrator voice that ships is CC0 1.0.** The sample and latent in `demo/demo.zip` are the files from the 1.8.5 release. Credit is appreciated, not required.
- **The engine's terms still apply.** Audio made with a voice also follows the license of the engine and model that made it, and the stricter one wins (section 6 of the licence). With the XTTS-v2 model that means non-commercial use only.
- **XTTS accepts the model license for you.** The XTTS plugin sets `COQUI_TOS_AGREED=1` before it loads the model (`tts_engines/tts_xtts/plugin/core/xtts_inference.py`), so Coqui's own prompt to accept the Coqui Public Model License does not appear. Using the XTTS engine means accepting that license.
- **The credit line** is the one in section 4 of the licence. Quote it from there.

## Voices and demo content

| Path | What it is | License |
|---|---|---|
| `demo/demo.zip` (voices/Studio Narrator) | Studio Narrator sample and latent, recorded by Steven L. Dunn | CC0 1.0. Not covered by the Studio Voice Licence |
| `demo/demo.zip` (voices/Male - Young, Old Man - Angry, Woman) | Three sample voices with latents | No license is granted for them here. Do not use them commercially |
| `demo/demo.zip` (projects) | The demo book: text, cover and rendered chapter audio | Not covered by the Apache License 2.0 grant |
| `frontend/src/demo/sampleServer/audio/*.mp3`, built into `docs/demo/assets/*.mp3` | The online demo's own lines, spoken with XTTS-v2 by the Studio Narrator, Woman and Old Man - Angry voices above (`scripts/record_demo_audio.py`) | Not covered by the Apache License 2.0 grant. Non-commercial use only, under the Coqui Public Model License |
| `tts_engines/tts_xtts/assets/latent.pth` | Speaker latent used as the XTTS plugin's test sample | Not covered by the Apache License 2.0 grant |
| `docs/assets/Overview.mp3`, `docs/assets/studio-xtts.mp3`, `docs/assets/studio-voxtral.mp3` | Audio samples on the project site | Not covered by the Apache License 2.0 grant |
| `assets/` (logo, logo-fancy, logo-fancy2, logo-bw, app-icon, audiobook-studio) | Logos and app icon | Reserved by `TRADEMARKS.md` |

## Service logos

These marks are trademarks of their owners. Studio shows each one only to name the service an engine connects to. This project is separate from those companies, and they have not reviewed it.

| Path | What it is | Source |
|---|---|---|
| `app/engines/registry_logos/elevenlabs.svg` | ElevenLabs symbol. Trademark of ElevenLabs | `https://elevenlabs.io/icon.svg`, under the brand guidelines at `https://elevenlabs.io/brand` |
| `app/engines/registry_logos/mistral.svg` | Mistral AI icon. Trademark of Mistral AI | `https://mistral.ai/favicon.svg`, under the brand guidelines at `https://mistral.ai/brand` |

Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech are named in text only: their owners' terms ask for permission before a logo is shown.
