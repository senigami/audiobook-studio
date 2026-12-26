# Licence audit facts (task 001, #342)

Date of audit: 2026-10-05. Branch: feature/342-apache-licence-attribution at 4e65ad05.
Status key: VERIFIED (command shown), INFERRED (reasoning shown), UNVERIFIED (could not check).
This file is the input for THIRD_PARTY_NOTICES.md. It is not legal advice.

## A1. Python runtime packages (./venv, installed not distributed)

Status: VERIFIED. Source: `./venv/bin/python` with `importlib.metadata` (License-Expression, else License field; classifier in the last column). Pillow's `MIT-CMU` is the HPND-style Pillow licence as reported by its metadata.

| Package | Version | License field | Classifier |
|---|---|---|---|
| fastapi | 0.128.3 | MIT | none |
| uvicorn | 0.40.0 | BSD-3-Clause | none |
| websockets | 16.0 | BSD-3-Clause | none |
| jinja2 | 3.1.6 | none | BSD License |
| python-multipart | 0.0.26 | Apache-2.0 | Apache Software License |
| httpx | 0.28.1 | BSD-3-Clause | BSD License |
| pytest | 9.0.2 | MIT | none |
| watchdog | 6.0.0 | Apache-2.0 | Apache Software License |
| ruff | 0.15.1 | none | MIT License |
| pytest-cov | 7.0.0 | MIT | MIT License |
| psutil | 7.2.2 | BSD-3-Clause | none |
| jsonschema | 4.26.0 | MIT | none |
| pillow | 12.1.1 | MIT-CMU | none |
| huggingface_hub | 0.36.2 | Apache | Apache Software License |
| starlette | 0.52.1 | BSD-3-Clause | none |
| pydantic | 2.12.5 | MIT | none |

Notes: `ruff` and `jinja2` report no License field, only the classifier (MIT License, BSD License). `huggingface_hub` reports the bare string `Apache`. Both are INFERRED to mean MIT, BSD-3-Clause and Apache-2.0 respectively; no LICENSE file was read.

## A2. XTTS environment (~/xtts-env)

Status: VERIFIED. Source: `~/xtts-env/bin/python` with the same script, package names taken from `tts_engines/tts_xtts/requirements.txt` (plus `requests` and `pydantic`, which that file also lists). The env exists. Note pydantic differs from A1 (2.13.4 vs 2.12.5), both MIT.

| Package | Version | License field | Classifier |
|---|---|---|---|
| coqui-tts | 0.27.5 | MPL-2.0 | Mozilla Public License 2.0 (MPL 2.0) |
| torch | 2.11.0 | BSD-3-Clause | none |
| torchaudio | 2.11.0 | none | BSD License |
| torchvision | 0.26.0 | BSD | none |
| torchcodec | 0.11.0 | BSD 3-Clause License Copyright 2024 Meta Redistribution and  | none |
| transformers | 4.57.6 | Apache 2.0 License | Apache Software License |
| coqpit-config | 0.2.4 | MIT | none |
| requests | 2.33.0 | Apache-2.0 | Apache Software License |
| pydantic | 2.13.4 | MIT | none |

Notes: `torchcodec` License field is a pasted BSD 3-Clause text (INFERRED BSD-3-Clause from its first words). `torchaudio` and `torchvision` report only BSD (INFERRED BSD-3-Clause, unconfirmed). `coqui-tts` (the Idiap fork) code is MPL-2.0 per its metadata. The XTTS-v2 MODEL weights are separately under the Coqui Public Model License (section D).

## B. npm production dependencies (bundled into the web interface)

Status: VERIFIED as lockfile claims. Source: `python3` script over `frontend/package-lock.json` `license` fields, excluding `dev` and `devOptional` entries. INFERRED that the fields match the packages. No group is outside MIT, ISC, BSD-*, Apache-2.0, 0BSD, OFL-1.1, so nothing is tagged NEEDS REVIEW.

### 0BSD (1)
- tslib@2.8.1
### BSD-3-Clause (1)
- wavesurfer.js@7.12.8
### ISC (1)
- lucide-react@0.563.0
### MIT (16)
- @babel/runtime@7.29.7
- cookie@1.1.1
- framer-motion@12.29.2
- html-parse-stringify@3.0.1
- i18next@26.3.4
- motion-dom@12.29.2
- motion-utils@12.29.2
- react@19.2.4
- react-dom@19.2.4
- react-i18next@17.0.8
- react-router@7.18.3
- react-router-dom@7.18.3
- scheduler@0.27.0
- set-cookie-parser@2.7.2
- use-sync-external-store@1.6.0
- void-elements@3.1.0
### OFL-1.1 (11)
- @fontsource-variable/fraunces@5.2.9
- @fontsource-variable/geist@5.2.9
- @fontsource-variable/inter@5.2.8
- @fontsource-variable/lexend@5.2.11
- @fontsource-variable/newsreader@5.2.10
- @fontsource-variable/roboto-serif@5.2.9
- @fontsource-variable/source-serif-4@5.2.9
- @fontsource/atkinson-hyperlegible@5.2.8
- @fontsource/geist-mono@5.2.8
- @fontsource/source-serif-4@5.2.9
- @fontsource/space-grotesk@5.2.10

## C. Fonts

Status: VERIFIED. Source: `head -1 <dir>/LICENSE` and `grep -m1 '"license"' <dir>/package.json` for each `@fontsource*` dependency in `frontend/package.json`. Every package reports `"license": "OFL-1.1"`. The first LICENSE line is quoted (some are long because the file lists several font files).

| Package | First line of LICENSE (copyright line) |
|---|---|
| @fontsource/atkinson-hyperlegible | Copyright 2020 Braille Institute of America, Inc. (the file repeats it per font file) |
| @fontsource/geist-mono | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git) |
| @fontsource/source-serif-4 | Google Inc. (first line is only this; the copyright line is not on line 1, UNVERIFIED wording) |
| @fontsource/space-grotesk | Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) |
| @fontsource-variable/fraunces | Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces) |
| @fontsource-variable/geist | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font) |
| @fontsource-variable/inter | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) |
| @fontsource-variable/lexend | Copyright 2019 The Lexend Project Authors (https://github.com/googlefonts/lexend) |
| @fontsource-variable/newsreader | Copyright 2020 The Newsreader Project Authors (http://github.com/productiontype/Newsreader) |
| @fontsource-variable/roboto-serif | Copyright 2020 The Roboto Serif Project Authors (https://github.com/googlefonts/RobotoSerif) |
| @fontsource-variable/source-serif-4 | Google Inc. (first line is only this; same caveat as above) |

Committed built font files: `git ls-files 'docs/demo/assets/*.woff*' | wc -l` gave 81 (VERIFIED).

## D. Engine plugins

Status: VERIFIED. Sources: `ls`, `head -5` and `grep -n -E '"(license|author|homepage)"'` per plugin, plus the two commands below. No manifest was edited.

| Plugin | LICENSE file | Manifest license / author / homepage |
|---|---|---|
| tts_xtts | present. Starts `# Coqui Public Model License 1.0.0`, then `https://huggingface.co/coqui/XTTS-v2/blob/main/LICENSE.txt` | `CPML-1.0` / `idiap/coqui-ai-TTS` / `https://github.com/idiap/coqui-ai-TTS` (manifest lines 86-88) |
| tts_voxtral | present. `MIT License`, `Copyright (c) 2026 Audiobook Studio contributors` | `MIT` / `Mistral AI` / `https://mistral.ai/news/voxtral-tts` (lines 62-64). The LICENSE copyright holder and the manifest author disagree: the wrapper is by the project's contributors, the model is Mistral's. Whether the Voxtral model has its own terms: UNVERIFIED |
| tts_mixed | none (`ls` fails: No such file) | no license, author or homepage keys matched (grep returned nothing) |

`grep -n "COQUI_TOS_AGREED" tts_engines/tts_xtts/plugin/core/xtts_inference.py` gives line 8: `os.environ["COQUI_TOS_AGREED"] = "1"`. Matches the expected line 8.

`sed -n 1,6p tts_engines/tts_xtts/LICENSE`, the sentence quoted: "This license allows only non-commercial use of a machine learning model and its outputs."

## E. Tracked binary and image assets with origin

Status of origin for every group: UNVERIFIED unless noted. Source: `git ls-files | grep -E '\.(png|jpe?g|svg|gif|ico|mp3|wav|pth|zip|m4a|webp)$'` excluding `docs/demo/assets/` and `frontend/node_modules/`, then `git log --diff-filter=A --follow` for the adding commit. Total 117 files. Adding author: 115 by "Steven Dunn", 2 by "senigami" (git authorship says who committed the file, not who made it, so it proves nothing about origin).

| Group | Files | Origin |
|---|---|---|
| frontend/public/** | 31 | UNVERIFIED. `frontend/public/archetype-portraits/README.md` line 14: "Run `npm run export:archetype-portraits` (from `frontend/`) to regenerate". Line 4 says generated images go there. The portraits are INFERRED to possibly be AI-generated (README describes a generation workflow); the tool and its terms are not named |
| docs/demo (non-asset files) | 31 | UNVERIFIED |
| docs/assets | 17 | UNVERIFIED |
| wiki/images | 14 | UNVERIFIED |
| frontend/tests | 6 | UNVERIFIED |
| tts_engines/tts_xtts | 3 | UNVERIFIED (includes `assets/latent.pth`, see F) |
| tts_engines/tts_voxtral | 2 | UNVERIFIED |
| demo/demo.zip | 1 | see F |
| assets/ (logo, logo-fancy, logo-fancy2, logo-bw, app-icon, audiobook-studio, Promo, demo*, pinokio*) | 12 | UNVERIFIED. The logo files are the ones TRADEMARKS.md will reserve; their authorship is UNVERIFIED |

Full per-file list with adding commit: reproducible with the command above (not pasted, 117 lines).

## F. Demo bundle and voices

Status: VERIFIED. Source: `unzip -l demo/demo.zip`, `git rev-parse v1.8.5:demo/demo.zip HEAD:demo/demo.zip`, per-voice `unzip -p ... | shasum -a 256`, `shasum -a 256 tts_engines/tts_xtts/assets/latent.pth`.

- Blob ids: `v1.8.5:demo/demo.zip` = `949cd98495f030c0e8b2cd64945d1802c6536e85`; `HEAD:demo/demo.zip` = `949cd98495f030c0e8b2cd64945d1802c6536e85`. Equal, so the 2.0 line's demo.zip is byte-identical to the CC0 v1.8.5 file.
- demo.zip holds 19 files: a database, one project (audio WAV, text files, a cover PNG, an m4b-folder PNG) and four voices (each with sample.mp3, latent.pth, profile.json).
- latent.pth sha256 (VERIFIED):
  - Studio Narrator: `6d44f4ba36dcc0adf1fad6d7e9231467ccd569df72b3c6b17ea537c07c9de1c3`
  - Male - Young: `2a4c15ed26e35b50d30fd6d57d8bc2a1ccb6d5a4bf39d695020e4ecb870048e0`
  - Old Man - Angry: `72d33abe512bb2020c91518802792cc0ea24365b40575c1c3cb5a6e9797ca83e`
  - Woman: `b6068c7f25632c37db1effb5ca79495a99c6a493ff2d9907aa31e680d3146f6b`
  - `tts_engines/tts_xtts/assets/latent.pth`: `f3f9711bf2d6c77cb761075b299feafa94142e1b15d823432ed4f7d87f13eb80`
- The fifth hash matches none of the four demo voices. Whose voice `tts_engines/tts_xtts/assets/latent.pth` is: UNVERIFIED.
- The `profile.json` files of the three non-Studio-Narrator voices (Male - Young, Old Man - Angry, Woman) carry only speaker_id, variant_name, test_text and built_samples: no source and no licence. Their origin is UNVERIFIED (the owner said they came from a free website of unknown terms; that is the owner's statement, not checked here). The Studio Narrator profile.json also names no source or licence.

## G. Generated artifacts

Status: VERIFIED. Source: `git ls-files frontend/playwright-report | wc -l` (1 file), `git check-ignore -v frontend/playwright-report/index.html` (prints nothing, exit=1, as expected for a tracked file), `grep -n "playwright-report" frontend/.gitignore` (line 17: `playwright-report/`), `git log --oneline -1 -- frontend/playwright-report/index.html` (bb2bb025 Studio2/phase 11 (#114)), and `grep -o -i -E "licensed under the ..." frontend/playwright-report/index.html | sort | uniq -c` (5 x "licensed under the MIT license").

Verdict: `frontend/playwright-report/index.html` is tracked, already listed in `frontend/.gitignore` (so it was committed by mistake), and contains third-party minified code with embedded licence strings. Proposed action (for task 004): `git rm --cached frontend/playwright-report/index.html`; no `.gitignore` change needed.

## H. Repo claims about the licence

Status: VERIFIED. Source: `git ls-files | xargs grep -l -i -E "MIT licen|License: MIT|MIT-licensed|licensed under MIT"` (files below), `git describe --tags origin/main`, `git tag --sort=-v:refname | head -3`, `gh repo view senigami/audiobook-studio --json licenseInfo -q .licenseInfo.key`.

- Files matching: README.md, docs/handbook/OUTLINE.md, docs/handbook/_build/build.py, docs/handbook/content/contributing/license.json, docs/handbook/content/search-index.json, frontend/playwright-report/index.html (section G), tts_engines/tts_voxtral/LICENSE, tts_engines/tts_voxtral/README.md. Matches the expected list.
- `git describe --tags origin/main`: `v1.8.5-3-g8db2ceb0` (three commits past v1.8.5; the plan expected the latest tag v1.8.5, which also holds: `git tag --sort=-v:refname | head -3` gives v1.8.5, v1.8.4, v1.8.3).
- GitHub reports `cc0-1.0`.
- Difference from expected: `origin/main` is 3 commits past v1.8.5, not at it. Not blocking. Whether those 3 commits touch licence material: UNVERIFIED.

## I. Contact route

Status: VERIFIED on 2026-10-05.

- `curl -sI https://brightodditypress.com/contact | head -1`: `HTTP/2 200`
- `curl -sI https://brightodditypress.com/ | head -1`: `HTTP/2 200`
