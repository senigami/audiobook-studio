# Audiobook Studio

**Local-first audiobook production with AI voice cloning. Runs on your machine. No subscription. No per-word bill.**

[![Build Status](https://github.com/senigami/audiobook-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/senigami/audiobook-studio/actions)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Python 3.11+](https://img.shields.io/badge/python-3.11+-blue.svg)](https://www.python.org/downloads/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.19-green.svg)](https://nodejs.org/)

**[▶ Try the interactive demo (no install required)](https://senigami.github.io/audiobook-studio/demo/)**
&nbsp;·&nbsp; [Video and full tour](https://brightodditypress.com/audiobook-studio/) &nbsp;·&nbsp; [Install with Pinokio](https://beta.pinokio.co/apps/github-com-senigami-audiobook-studio-pinokio)

![Audiobook Studio](assets/Promo.png)

---

Audiobook Studio is a local production app for turning manuscripts into finished audiobooks. You assign voices to characters, repair individual lines, requeue partial chapters, and assemble a finished book without sending your manuscript or cloned voices to a paid cloud service. A full 600,000-character book costs $99–$330+ per production cycle on hosted tools like ElevenLabs once corrections start. Here, corrections cost nothing extra.

## Get started

### Easiest: one click with Pinokio

**[Install Audiobook Studio with Pinokio](https://beta.pinokio.co/apps/github-com-senigami-audiobook-studio-pinokio)**
Pinokio handles the setup and can install a demo library with sample voices so you can explore right away.

![Pinokio Install](assets/pinokioinstall.png)

### From source

**[Clone from GitHub](https://github.com/senigami/audiobook-studio)**
For developers or anyone who wants direct control over the environment and scripts.

### Documentation

**[Read the Wiki](https://github.com/senigami/audiobook-studio/wiki)**
Step-by-step setup, feature walkthroughs, and troubleshooting.

**Audiobook Studio** is built for real long-form work, not just one-click text-to-speech. You can assign voices to characters, repair individual segments, requeue partial chapters, build portable voice profiles, and assemble finished books without sending your manuscript or cloned voices to a paid cloud service.

XTTS is the private local-default engine. Voxtral, ElevenLabs, Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech are optional cloud voice engines: install any of them from the Engines page, then add your own API key. Fish Audio, Amazon Polly, Azure and Google are in beta until they are fully tested.

> [!IMPORTANT]
> **Studio 2.0 is the line to install for new users.**
> XTTS runs on your machine and is the default engine. Cloud engines are optional plugins: install one from the Engines page and add your own API key. A v1 library upgrades the first time 2.0 starts: voices, books and finished chapter audio move to the 2.0 layout, and the database is backed up first.

<details>
<summary>What's new in Studio 2.0</summary>

2.0 is the biggest update Studio has had, almost nine months in the making. It is rebuilt around the slow part of making an audiobook: fixing it.

- **A chapter workspace built for repair**: write, cast, revise and listen in one place. Play any line where it is, and only the lines you change are rendered again.
- **A voice for part of a sentence**: drag across the words you want, so a quote can have its character's voice while the narrator keeps the rest.
- **Direct the performance**: mark a line whispered, shouted or afraid, and ElevenLabs voices on Eleven v3 and v4 models act it.
- **Voices with variants**: one voice can be Calm, Angry or Young, each with its own samples and history.
- **Engines are plugins**: XTTS comes with Studio. Voxtral, ElevenLabs, Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech install from the Engines page, and one chapter can mix engines. Fish Audio, Amazon Polly, Azure and Google are in beta until they are fully tested.
- **A queue you can follow**: live progress, pause, stop, reorder, and pick up after a restart. Several parts of a chapter can render at once.
- **Publish and backups**: build an `.m4b` from the chapters you pick, and save a backup of a book with or without its audio.
- **Help inside Studio**: it opens on the topic for the screen you are on and works offline.

For every change, see the [changelog](https://github.com/senigami/audiobook-studio/wiki/Changelog).
</details>

## Why People Use It

- **Produce full audiobooks locally** with XTTS-based voice cloning and chapter assembly.
- **Fix only what changed** instead of regenerating an entire book every time one sentence sounds wrong.
- **Assign different voices to dialogue and narration** inside the same chapter.
- **Keep your data private** because manuscripts, voice samples, and outputs stay on your machine.
- **Avoid recurring usage costs** while still getting a workflow closer to professional narration tools.

## What Makes It Different

Most TTS tools stop at "paste text and generate audio."

Audiobook Studio is built around the messy reality of audiobook production:

- pronunciations need hand-tuning
- dialogue needs different voices
- chapters need partial rebuilds
- queueing and progress need to stay understandable
- finished books need real assembly and export

This project gives you a production surface for that work, not just a synthesis endpoint.

## Audiobook Studio vs. ElevenLabs

ElevenLabs is a strong product. It has polished voices, a fast cloud workflow, and useful Studio tools for multi-voice generation and paragraph-level regeneration.

Audiobook Studio is strongest in different places:

- **No recurring generation subscription**
- **Private, local-first workflow**
- **You own the manuscript, voices, and output**
- **Corrections do not keep charging you**

If you are building a real audiobook instead of a few test clips, those differences matter a lot.

| Category | Audiobook Studio | ElevenLabs Studio |
| --- | --- | --- |
| Cost over time | Free to run after setup, local hardware cost only | Subscription and credit based |
| Privacy | Local-first, files stay on your machine | Cloud workflow |
| Ownership | Local project files and local voice assets | Platform account workflow |
| Voice assignment | Character and segment based editing inside your project | Section, paragraph, and character assignment in Studio |
| Repair workflow | Local segment repair, partial chapter requeue, and production review | Paragraph or word regeneration in the cloud |
| Setup | More involved | Easier to start |
| Baseline polish | Good with careful samples and tuning | Usually stronger out of the box |

## Cost Comparison

Hosted voice generation can get expensive fast for full-length books, especially when you factor in corrections and custom voices.

<details>
<summary>Show Details</summary>

Using ElevenLabs public pricing and credit rules as of **March 24, 2026**:


- **Starter**: `$5/month` for `30k` credits
- **Creator**: `$22/month` for `100k` credits
- **Pro**: `$99/month` for `500k` credits
- **Scale**: `$330/month` for `2M` credits
- **Flash/Turbo models**: `1 text character = 0.5 credits`
- **Other models**: `1 text character = 1 credit`

For a fair comparison, this table uses a **600,000 character book** as a full-length example.

| Production type | Minimum realistic plan | Credit rule | Effective cost per 1,000 chars | Clean 600k-char pass | 600k chars with moderate corrections (1.5x) |
| --- | --- | --- | ---: | ---: | ---: |
| Standard single voice | Starter | `0.5 credits/char` | about `$0.08` | about `$50` in effective usage | about `$75` in effective usage |
| Custom cloned voice | Creator | `0.5 credits/char` | about `$0.11` | about `$66` in effective usage | about `$99` in effective usage |
| Higher-cost models | Creator | `1 credit/char` | about `$0.22` | about `$132` in effective usage | about `$198` in effective usage |

And this is what the **real-world monthly spend** often looks like when you actually need enough credits to finish the book in a normal production cycle:

| Scenario | Credits needed | Likely plan needed in practice | Monthly spend |
| --- | ---: | --- | ---: |
| 600k chars, Flash/Turbo clean pass | `300k` | Pro | `$99` |
| 600k chars, Flash/Turbo with moderate corrections | `450k` | Pro | `$99` |
| 600k chars, Flash/Turbo with heavy iteration | `600k` | Scale or multiple months | `$330` or multiple months |
| 600k chars, higher-cost model clean pass | `600k` | Scale or multiple months | `$330` or multiple months |
| 600k chars, higher-cost model with corrections | `900k` | Scale | `$330` |
</details>

That is where Audiobook Studio becomes especially compelling:

- you do not hesitate to fix a pronunciation
- you do not pay extra to test another take
- you can iterate freely without watching credits

If you want the longer written breakdown, see the wiki page: [Comparison and Cost](https://github.com/senigami/audiobook-studio/wiki/Comparison-and-Cost). To hear the local and cloud voices side by side, open the [writers page](https://brightodditypress.com/audiobook-studio/writers/).

## Core Features

| Feature | What it enables |
| --- | --- |
| **Multi-voice production** | Assign speaker voices to characters, narration, or paragraph groups. |
| **Segment-level repair** | Regenerate only the lines that changed instead of redoing a whole chapter. |
| **Portable voice profiles** | Keep previews, latent cache, and voice profile assets together. |
| **Voice variants** | Build multiple styles of the same voice, such as `Default`, `Angry`, or `Calm`. |
| **Production queue** | Queue chapters, watch progress live, and recover cleanly from interruptions. |
| **Audiobook assembly** | Export finished chapter audio into long-form outputs with ffmpeg-based tooling. |
| **Optional cloud voices** | Keep XTTS fully local, or install a cloud engine from the Engines page and use your own API key when you want hosted TTS. |
| **Local-first privacy** | XTTS stays private by default; the cloud engines are separate installs you choose to add. |

## What The Workflow Looks Like

1. Import or create a project.
2. Split the manuscript into chapters.
3. Build or import voice profiles.
4. Assign voices to narration and characters.
5. Generate chapters, inspect the performance view, and repair only the lines that need work.
6. Assemble the finished project into audiobook outputs.

If you want a fully local workflow, keep your voices on `XTTS (Local)`. If you want to try Voxtral, install it from the Engines page, add a Mistral API key, and switch only the voices you want to `Voxtral (Cloud)`.

## Screenshots

| Book Contents | Voices |
| --- | --- |
| ![The Contents tab of the demo book, listing its three chapters](wiki/images/project-view.jpg) | ![The Voices page with the Studio Narrator voice open](wiki/images/voice-lab-list.jpg) |

| Casting a Chapter | Queue |
| --- | --- |
| ![A chapter in Cast mode, with voices assigned to the narrator and two characters](wiki/images/chapter-editor.jpg) | ![The Queue page showing one chapter rendering, with its progress and time remaining, and one complete](wiki/images/queue-sidebar.jpg) |

## Quick Start

### Requirements
- macOS, Linux, or Windows (2.0 is tested by hand on Apple Silicon Macs only so far; if something breaks on Windows or Linux, please [open an issue](https://github.com/senigami/audiobook-studio/issues))
- Python `3.11+` (the launchers fetch 3.11 with `uv` or `conda` when none is installed)
- Node.js `20.19+` or `22.12+`
- `ffmpeg`
- NVIDIA GPU recommended for faster local synthesis

**XTTS supported platforms:** the bundled XTTS engine runs on Apple Silicon Macs, and on 64-bit Windows and Linux, with Python 3.11. Anywhere else (an Intel Mac, for example, or a Python PyTorch has no wheels for) the install still finishes and Studio starts. XTTS shows as unavailable with a message, and the cloud engines still work.

## Installation Paths

There are two main ways to install Audiobook Studio:

- **Pinokio** for the easiest setup and launch experience
- **GitHub / scripts** for users who want direct manual control

If you are not comfortable with Git, virtual environments, or terminal commands, use **[Pinokio](https://beta.pinokio.co/apps/github-com-senigami-audiobook-studio-pinokio) first**.

### One-Command Setup and Run

This is the recommended developer path for new users.

On macOS or Linux, the easiest way to start is:

```bash
git clone https://github.com/senigami/audiobook-studio.git
cd audiobook-studio
./run.sh
```

On Windows PowerShell, use:

```powershell
git clone https://github.com/senigami/audiobook-studio.git
cd audiobook-studio
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

The startup scripts will:

- create or update the main `venv`
- create or update the engine environments (default: `~/xtts-env`)
- automatically repair stale environments if legacy package conflicts are detected
- install frontend dependencies if needed
- build the frontend if needed
- start the app on `http://127.0.0.1:8123`

If you are evaluating Audiobook Studio for the first time, this is the path to use. The separate manual backend/frontend flow is still documented below, but the launcher scripts are now the intended onboarding experience.

Useful options:

```bash
./run.sh --setup-only
./run.sh --reload
./run.sh --port 9000
```

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1 -SetupOnly
powershell -ExecutionPolicy Bypass -File .\run.ps1 -Reload
powershell -ExecutionPolicy Bypass -File .\run.ps1 -Port 9000
```

### Manual Install
<details>
<summary>Manual Install Steps</summary>

1. **Clone and Backend Setup**
   Create the primary environment for the web server and project management.
   ```bash
   git clone https://github.com/senigami/audiobook-studio.git
   cd audiobook-studio

   python3 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```

   Contributors also install the dev tools (pytest, ruff, coverage): `pip install -r requirements-dev.txt`.

2. **Engine Environment Setup**
   The application expects the primary engine environment at `~/xtts-env` by default (configurable via `XTTS_ENV_DIR` (checked first) or `TTS_ENV_DIR`).
   ```bash
   python3 -m venv ~/xtts-env
   source ~/xtts-env/bin/activate
   pip install -r tts_engines/tts_xtts/requirements.txt
   ```

3. **Frontend Build**
   The UI must be built before it can be served by the backend.
   ```bash
   cd frontend
   npm install
   npm run build
   cd ..
   ```

### Run

You only need to activate the primary `venv` to start the server. The XTTS environment is managed automatically as a subprocess.

```bash
source venv/bin/activate
uvicorn run:app --port 8123
```

Then open [http://127.0.0.1:8123](http://127.0.0.1:8123).

</details>

> [!NOTE]
> On first run, the application creates the current app roots it needs immediately, including `projects/` and `voices/`. Other folders are created only when those features are used. On fresh installs, loose chapter text now defaults to `chapters/`. Older workspaces that already use `chapters_out/`, `xtts_audio/`, or `audiobooks/` may still contain legacy files, but new work is stored in the `projects/` root. `xtts_audio` and `audiobooks` are now preserved only as legacy import sources for the migration layer.
>
> **Git Protection**: These data directories and the local `state.json` file are now categorized and ignored by default in `.gitignore`. This keeps your production workspace, manuscript data, and cloned voice assets private during repository updates. If you have been manually tracking these folders and wish to continue doing so, you can force-track them with `git add --force` or manage exceptions in your local `.git/info/exclude`.

## Voice Profiles

Audiobook Studio supports reusable voice profiles across more than one engine.

- Add raw `.wav` samples to a voice profile
- Build a preview voice
- Create variants for different delivery styles
- Rebuild only when samples change
- Keep the voice profile and latent cache together for portability

Voice profiles now carry their own engine assignment:

- `XTTS (Local)` keeps generation on your machine
- cloud engines appear after you install them from the Engines page and add your own API key
- mixed-engine chapters can use XTTS and Voxtral voices together when segments call for different profiles

Voice profiles can also now work as lightweight starter assets. A reusable profile can ship with:

- `profile.json`
- `latent.pth`
- an optional preview like `sample.mp3`

That means starter voices do not have to bundle every original training wav just to be usable.

The app now treats voice profiles as production assets, not throwaway cache entries.

## Long-Form Editing and Repair

This is where the app really shines.

- Edit chapter text and invalidate only the audio that should change
- Watch progress in the chapter view instead of getting thrown into a separate queue screen
- Resume partially-rendered work instead of starting from zero
- Rebuild completed chapters intentionally with confirmation
- Review paragraph groupings, playback, and character assignments inside the production workflow

## Privacy

Audiobook Studio is designed for **local-first production**.

Your manuscript, chapter text, voice samples, latent files, and rendered audio stay under your control on your own machine.

If you install and enable `Voxtral (Cloud)`, preview text, render text, and any selected reference audio for Voxtral requests are sent to Mistral for synthesis. If you install and enable ElevenLabs, Fish Audio, Amazon Polly, Azure AI Speech or Google Cloud Text-to-Speech, the text of each request is sent to that company. All are optional and do nothing until you install them and add your own API key.

## Release Notes and History

2.0 took almost nine months: work started in April 2026, two days after 1.8.5.

| Version | Released | What it brought |
| --- | --- | --- |
| [2.0](https://github.com/senigami/audiobook-studio/releases/tag/v2.0.0) | December 31, 2026 | The rebuild: a chapter workspace made for repair, voices for part of a sentence, plugin engines and a new queue. Updated through 2.0.1 on December 31 |
| [1.8](https://github.com/senigami/audiobook-studio/releases/tag/v1.8.0) | March 30, 2026 | Optional Voxtral cloud voices and a choice of engine for each voice. Updated through 1.8.5 on April 6 |
| [1.7](https://github.com/senigami/audiobook-studio/releases/tag/v1.7.0) | March 26, 2026 | One-command startup on macOS, Linux and Windows, and starter voices |
| [1.6](https://github.com/senigami/audiobook-studio/releases/tag/v1.6.0) | March 25, 2026 | Safer chapter editing and rebuilds, and a security pass |
| [1.5](https://github.com/senigami/audiobook-studio/releases/tag/v1.5.0) | March 19, 2026 | Voice profiles you can move and share, and smarter chapter queueing |
| [1.4](https://github.com/senigami/audiobook-studio/releases/tag/v1.4.0) | March 13, 2026 | The backend split into modules, with speed and stability fixes |
| [1.3](https://github.com/senigami/audiobook-studio/releases/tag/v1.3.0) | March 6, 2026 | Clearer chapter status and a redesigned export history |

- [Changelog](https://github.com/senigami/audiobook-studio/wiki/Changelog)
- [Getting Started](https://github.com/senigami/audiobook-studio/wiki/Getting-Started)
- [Troubleshooting and FAQ](https://github.com/senigami/audiobook-studio/wiki/Troubleshooting-and-FAQ)

## Documentation

If you want the deeper walkthroughs, they are here:

- [Getting Started](https://github.com/senigami/audiobook-studio/wiki/Getting-Started)
- [Library and Projects](https://github.com/senigami/audiobook-studio/wiki/Library-and-Projects)
- [Voices and Voice Profiles](https://github.com/senigami/audiobook-studio/wiki/Voices-and-Voice-Profiles)
- [Queue and Jobs](https://github.com/senigami/audiobook-studio/wiki/Queue-and-Jobs)
- [Recording Guide](https://github.com/senigami/audiobook-studio/wiki/Recording-Guide)
- [Comparison and Cost](https://github.com/senigami/audiobook-studio/wiki/Comparison-and-Cost)
- [Troubleshooting and FAQ](https://github.com/senigami/audiobook-studio/wiki/Troubleshooting-and-FAQ)
- [Full Wiki](https://github.com/senigami/audiobook-studio/wiki)

## Showcase

If you want a quick visual walkthrough before installing:

- [Video and full tour](https://brightodditypress.com/audiobook-studio/)

## Development

```bash
./venv/bin/python -m pytest -q
npm -C frontend run lint -- --ext .tsx,.ts
npm -C frontend run build
```

## Sponsors

Audiobook Studio is free and open source. Companies that want to help pay for its upkeep can sponsor it through [GitHub Sponsors](https://github.com/sponsors/senigami).

| Level | Each month | What you get |
| --- | --- | --- |
| Supporter | $25 | Your company's name in this README. Send suggestions any time |
| Backer | $100 | A small logo in this README. Your suggestions are looked at first when a release is planned |
| Sponsor | $500 | A large logo in this README and on the website. Help set direction: one request at a time gets priority for the next release |

Sponsors get a thank-you and a place to be seen. Every request is reviewed first, and anything built goes into the free app for everyone.

No company sponsors Audiobook Studio yet. [Be the first.](https://github.com/sponsors/senigami)

## Credits

Audiobook Studio is made by Steven L. Dunn and published by [Bright Oddity Press](https://brightodditypress.com/audiobook-studio/).

The Studio Narrator voice that comes with Audiobook Studio is Steven's own voice, given away free under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). You don't have to credit it, but it's appreciated:

> AI voice: Studio Narrator, created from the voice of Steven L. Dunn

The voice runs on the XTTS engine, and the XTTS model is licensed for non-commercial use only, so audio made with it can't be sold even though the voice is free. Questions? [Contact Bright Oddity Press](https://brightodditypress.com/contact).

The other sample voices in the demo pack came from a public website that allows their use. We can't pass on any rights to them, so please don't use them commercially.

Voice engines (XTTS, Voxtral and the rest) and their models each have their own licenses, separate from Studio's. Check an engine's terms before you sell audio made with it.

## License

Audiobook Studio is licensed under the [Apache License 2.0](LICENSE.txt). That license covers everything in this repository except the logo files listed in [`TRADEMARKS.md`](TRADEMARKS.md), any voice files that come with the [Studio Voice Licence](licenses/STUDIO-VOICE-LICENSE.md) (none do today), and the third-party components, voices and assets listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). See [`NOTICE.txt`](NOTICE.txt) for attribution.

---

<p align="center">
  <strong>Build audiobooks locally. Repair them like a studio. Keep your voices and manuscript under your control.</strong>
</p>
