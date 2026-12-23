# Third-party notices

Audiobook Studio's own code is licensed under the Apache License 2.0 (see `LICENSE.txt` and `NOTICE.txt`). The name and logos are covered by `TRADEMARKS.md`. Everything below is by other people, or has an origin that is not yet confirmed, and keeps its own terms.

Status words used in this file: VERIFIED (checked against the file or package itself), INFERRED (reasoned from something that was checked), UNVERIFIED (not checked; do not rely on it).

The Apache License 2.0 covers everything in this repository except: the logo files listed in `TRADEMARKS.md`; the voice files that come with the Studio Voice Licence (`licenses/STUDIO-VOICE-LICENSE.md`); and the third-party components, voices and assets listed here.

## Web interface bundle

The packages bundled into the web interface carry their own copyright notices and licenses. A full list with the license text of every bundled package is written to `frontend/dist/THIRD-PARTY-LICENSES.txt` each time the interface is built, and a copy for the interactive demo is committed at `docs/demo/THIRD-PARTY-LICENSES.txt`. The committed copy was regenerated on 2026-12-23 from a fresh tour-only build (`npm run build:demo`, which passes `scripts/check_demo_build.py`) and lists 14 packages (VERIFIED). React Router is not among them: only an internal demo stage uses it, and the tour-only build leaves that stage out. That the committed demo bundle, built earlier, holds the same packages is INFERRED.

Production dependencies by license (VERIFIED as the lockfile claims it; INFERRED that the fields match the packages). No family is outside MIT, ISC, BSD, Apache-2.0, 0BSD and OFL-1.1, so none needs review.

- 0BSD: tslib 2.8.1
- BSD-3-Clause: wavesurfer.js 7.12.8
- ISC: lucide-react 0.563.0
- MIT: @babel/runtime 7.29.7, cookie 1.1.1, framer-motion 12.29.2, html-parse-stringify 3.0.1, i18next 26.3.4, motion-dom 12.29.2, motion-utils 12.29.2, react 19.2.4, react-dom 19.2.4, react-i18next 17.0.8, react-router 7.18.3, react-router-dom 7.18.3, scheduler 0.27.0, set-cookie-parser 2.7.2, use-sync-external-store 1.6.0, void-elements 3.1.0
- OFL-1.1: the font packages listed in the next section

The generated list also covers the font packages that end up in the bundle.

## Fonts

The fonts are licensed under the SIL Open Font License 1.1 (`licenses/OFL-1.1.txt`). Built font files are committed under `docs/demo/assets/` (81 files, VERIFIED). Copyright lines are as found in each package's `LICENSE` file (VERIFIED).

- @fontsource/atkinson-hyperlegible 5.2.8: Copyright 2020 Braille Institute of America, Inc.
- @fontsource/geist-mono 5.2.8: Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)
- @fontsource/source-serif-4 5.2.9: Google Inc. (the first line of the file is only this; the full copyright wording is UNVERIFIED)
- @fontsource/space-grotesk 5.2.10: Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk)
- @fontsource-variable/fraunces 5.2.9: Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces)
- @fontsource-variable/geist 5.2.9: Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font)
- @fontsource-variable/inter 5.2.8: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)
- @fontsource-variable/lexend 5.2.11: Copyright 2019 The Lexend Project Authors (https://github.com/googlefonts/lexend)
- @fontsource-variable/newsreader 5.2.10: Copyright 2020 The Newsreader Project Authors (http://github.com/productiontype/Newsreader)
- @fontsource-variable/roboto-serif 5.2.9: Copyright 2020 The Roboto Serif Project Authors (https://github.com/googlefonts/RobotoSerif)
- @fontsource-variable/source-serif-4 5.2.9: Google Inc. (same caveat as above)

## Installed at setup, not distributed with this repository

Python packages from `requirements.txt` and, for the XTTS engine, from `tts_engines/tts_xtts/requirements.txt`. These are downloaded by the setup scripts, not shipped here. Versions and license fields are VERIFIED from installed package metadata; entries marked INFERRED had no usable license field and were read from the classifier or the first words of the text.

| Package | Version | License | Status |
|---|---|---|---|
| fastapi | 0.128.3 | MIT | VERIFIED |
| uvicorn | 0.40.0 | BSD-3-Clause | VERIFIED |
| websockets | 16.0 | BSD-3-Clause | VERIFIED |
| jinja2 | 3.1.6 | BSD (classifier only) | INFERRED BSD-3-Clause |
| python-multipart | 0.0.26 | Apache-2.0 | VERIFIED |
| httpx | 0.28.1 | BSD-3-Clause | VERIFIED |
| pytest | 9.0.2 | MIT | VERIFIED |
| watchdog | 6.0.0 | Apache-2.0 | VERIFIED |
| ruff | 0.15.1 | MIT (classifier only) | INFERRED |
| pytest-cov | 7.0.0 | MIT | VERIFIED |
| psutil | 7.2.2 | BSD-3-Clause | VERIFIED |
| jsonschema | 4.26.0 | MIT | VERIFIED |
| pillow | 12.1.1 | MIT-CMU | VERIFIED |
| huggingface_hub | 0.36.2 | "Apache" | INFERRED Apache-2.0 |
| starlette | 0.52.1 | BSD-3-Clause | VERIFIED |
| pydantic | 2.12.5 | MIT | VERIFIED |
| coqui-tts | 0.27.5 | MPL-2.0 | VERIFIED |
| torch | 2.11.0 | BSD-3-Clause | VERIFIED |
| torchaudio | 2.11.0 | BSD (classifier only) | INFERRED BSD-3-Clause |
| torchvision | 0.26.0 | BSD | INFERRED BSD-3-Clause |
| torchcodec | 0.11.0 | BSD 3-Clause text pasted in the field | INFERRED BSD-3-Clause |
| transformers | 4.57.6 | Apache 2.0 | VERIFIED |
| coqpit-config | 0.2.4 | MIT | VERIFIED |
| requests | 2.33.0 | Apache-2.0 | VERIFIED |

`ffmpeg` is used if it is installed on your system. It is not distributed with this project. Its license depends on how your copy was built (UNVERIFIED here).

## AI models and services

- XTTS-v2 model (downloaded on first use of the XTTS engine): Coqui Public Model License 1.0.0. It allows non-commercial use only, of the model and of its outputs. The text is in `tts_engines/tts_xtts/LICENSE`. Audio made with this model cannot be used commercially, whatever the voice license says. The XTTS plugin's `manifest.json` says `CPML-1.0`; that is the model's license (the plugin's own code is not yet labelled separately).
- Voxtral plugin (installed from `https://github.com/senigami/studio-tts-voxtral`, not shipped in this repository): the wrapper code is MIT, "Copyright (c) 2026 Audiobook Studio contributors". The manifest lists Mistral AI as author and MIT as license: the MIT label describes the wrapper only, and Mistral AI did not write it. The Voxtral open-weights model has its own license, which was not checked here (UNVERIFIED: read the model card before relying on any statement about it). The hosted API the plugin calls is governed by Mistral AI's own terms (UNVERIFIED: not read). The plugin's test voice clip is covered in its own `NOTICE.md`.
- ElevenLabs plugin (installed from `https://github.com/senigami/studio-tts-elevenlabs`, not shipped in this repository): the wrapper code is MIT, "Copyright (c) 2026 Audiobook Studio contributors". ElevenLabs did not write it. The hosted API the plugin calls, and the voices it returns, are governed by ElevenLabs' own terms (UNVERIFIED: not read; check the plan's rules on commercial use and on the premade voices before relying on any statement about them). No audio from ElevenLabs is shipped in either repository.
- `tts_mixed` has no license file of its own and delegates to other engines; it falls under the repository license.

## Studio Voice Licence: what it covers

- **Only the new Studio Narrator voice file.** The licence applies to a `latent.pth` that travels with a copy of `STUDIO-VOICE-LICENSE.md` in a `Studio Narrator` folder (`licenses/studio-narrator/README.md`). No such folder is in this repository yet; the new file is tracked on #343 (VERIFIED by file search, 2026-12-23).
- **Not the older Studio Narrator files.** The Studio Narrator sample and latent in `demo/demo.zip` are the CC0 1.0 files from the 1.8.5 release and stay CC0 (see the table below).
- **The engine's terms still apply.** Audio made with the voice also follows the license of the engine and model that made it, and the stricter one wins (section 6 of the licence). With the XTTS-v2 model that means non-commercial use only.
- **XTTS accepts the model license for you.** The XTTS plugin sets `COQUI_TOS_AGREED=1` before it loads the model (`tts_engines/tts_xtts/plugin/core/xtts_inference.py`, VERIFIED), so Coqui's own prompt to accept the Coqui Public Model License does not appear. Using the XTTS engine means accepting that license.
- **The credit line** is the one in section 4 of the licence. Quote it from there.

## Voices and demo content

| Path | What it is | Origin | License or status |
|---|---|---|---|
| `demo/demo.zip` (voices/Studio Narrator) | Studio Narrator sample and latent | Recorded by Steven L. Dunn | CC0 1.0 (current asset until #343 replaces it). Not covered by the Studio Voice Licence |
| `demo/demo.zip` (voices/Male - Young, Old Man - Angry, Woman) | Three sample voices with latents | A free website; terms unknown | UNVERIFIED. No license is granted for them here. Do not use them commercially |
| `demo/demo.zip` (projects, audio WAV) | Rendered chapter audio | INFERRED to be output of the XTTS-v2 model (not proven which engine rendered it) | INFERRED: Coqui Public Model License 1.0.0 (non-commercial) |
| `demo/demo.zip` (projects, text and cover) | The "The Lantern on Briar Hill" demo text and cover | Author UNVERIFIED | UNVERIFIED |
| `tts_engines/tts_xtts/assets/latent.pth` | Speaker latent used as the XTTS plugin test sample | Matches none of the four demo voices; whose voice it is UNVERIFIED | UNVERIFIED |
| `docs/assets/Overview.mp3`, `docs/assets/studio-xtts.mp3`, `docs/assets/studio-voxtral.mp3` | Audio samples on the public site | `docs/assets/studio-xtts.mp3` is INFERRED to be XTTS output; the voice used is UNVERIFIED | UNVERIFIED; if XTTS output, Coqui Public Model License (non-commercial) |
| `assets/` (logo, logo-fancy, logo-fancy2, logo-bw, app-icon, audiobook-studio) | Logos and app icon | Authorship UNVERIFIED | UNVERIFIED. Reserved by `TRADEMARKS.md` |
| `assets/` (Promo, demo images, Pinokio screenshots) | Promo and screenshot images | UNVERIFIED. The Pinokio screenshots are third-party screenshots shown to describe the product | UNVERIFIED |
| `frontend/public/demo-covers/` and `docs/demo/demo-covers/` (12 JPEG files, the same in both places) | Covers for the six sample books in the app tour | Added on 2026-06-20 (#125). No author, tool or licence is recorded in the repository | UNVERIFIED |
| `frontend/public/` (23 files outside `demo-covers/`, including archetype portraits) | Static art | UNVERIFIED. The portraits are INFERRED to possibly be AI-generated (their README describes a generation workflow); the tool and its terms are not named | UNVERIFIED |
| `docs/assets/` (images) and `docs/demo/` (non-asset files) | Public site images and demo shell | UNVERIFIED | UNVERIFIED |
| `wiki/images/` | Wiki screenshots | UNVERIFIED | UNVERIFIED |
| `frontend/tests/` images and `tts_engines/` plugin logos and images | Test fixtures and plugin logos | UNVERIFIED | UNVERIFIED |
