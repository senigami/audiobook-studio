# Getting Started

From nothing to a narrated chapter. The first launch does most of the heavy lifting (and some downloading), so make a cup of something while it runs.

## Requirements

- **Python 3.11+** (if none is installed, the launcher fetches 3.11 with `uv`, then `conda`)
- **Node.js 20.19+ or 22.12+**
- **FFmpeg**
- macOS, Linux or Windows. So far 2.0 is tested by hand on Apple Silicon Macs only; if something breaks on Windows or Linux, please [open an issue](https://github.com/senigami/audiobook-studio/issues). The local XTTS engine runs on Apple Silicon Macs and on 64-bit Windows and Linux with Python 3.11. On any other platform (an Intel Mac, for example), setup still finishes and Studio starts, with XTTS shown as unavailable; the cloud engines still work.
- An NVIDIA GPU makes local synthesis much faster. It isn't required.

## Install

The easiest path is [Pinokio](https://beta.pinokio.co/apps/github-com-senigami-audiobook-studio-pinokio). It installs and launches Studio for you.

To install from source:

### macOS / Linux

```bash
git clone https://github.com/senigami/audiobook-studio.git
cd audiobook-studio
./run.sh
```

### Windows PowerShell

```powershell
git clone https://github.com/senigami/audiobook-studio.git
cd audiobook-studio
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

The launcher:

- creates or updates the app's `venv`
- creates or updates the XTTS environment (`~/xtts-env` by default)
- installs and builds the frontend when needed
- offers the demo library on a fresh install
- starts Studio on `http://127.0.0.1:8123`

If the XTTS setup fails (an unsupported platform or Python, or a network problem), the launcher prints a warning and finishes the install anyway, then starts Studio with XTTS marked unavailable, so you can still use cloud engines while you sort it out. This is the same with `--setup-only`.

The first time Studio starts, XTTS downloads its voice model (about 1.8 GB) and turns itself on. Until then Welcome, Engines and the voice lists say it is getting ready, and you can add books and text. If it can't get ready, open Engines and choose **Try again**.

### Launcher options

```bash
./run.sh --setup-only   # install and build, don't start
./run.sh --reload       # auto-reload for development (off by default)
./run.sh --port 9000    # use another port
```

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1 -SetupOnly
powershell -ExecutionPolicy Bypass -File .\run.ps1 -Reload
powershell -ExecutionPolicy Bypass -File .\run.ps1 -Port 9000
```

## Your first chapter

1. Open `http://127.0.0.1:8123`.
2. Go to **Library** and create a book.
3. On the book's **Contents** tab, add a chapter. The New chapter sheet lets you start blank, upload `.docx`, `.txt` or `.md` files, or paste text.
4. Under **Voices**, build a voice from a few clean samples (see [[Recording Guide]]), or use a demo voice.
5. On the **Cast** tab, set the narrator's voice. Add characters for anyone with lines.
6. Open the chapter. In **Cast** mode, paint dialogue lines with a character's voice.
7. Render the chapter and watch it in the queue.
8. Switch to **Listen** to hear it back. Fix a bad line in **Revise**; only that line renders again.
9. When every chapter is done, assemble the audiobook on the **Publish** tab.

An empty library shows a short checklist (pick a voice, add a manuscript, render your first chapter) to walk you through this.

## Getting around

The sidebar on the left is the main navigation:

| Place | Pages |
|-------|-------|
| **Studio** | Library, Voices, Queue |
| **Recent books** | The books you opened last |
| **Settings** | General, Engines, Outside apps, About |

**Queue** shows how many jobs are active. Click it and the queue slides in over the page you are on, with every job, Pause and cancel, and **Show all** for the full Queue page.

Inside a book, the bar at the top shows the book's title, how many chapters are rendered, and the book's stages: Book, Contents, Cast, Pronunciation and Publish. Backups is in the **...** (More) menu at the right. On a phone the stages are in a menu next to the title.

The sidebar collapses to icons. On a phone it opens from the menu button at the top left.

## The demo library

On a true first run (no database yet, or one that has never been used, and no books or voices), the launcher asks whether to install a demo book and its voices from `demo/demo.zip`; press Enter for yes. With no terminal to ask in, as with Pinokio, it installs them without asking. The demo never replaces an existing database: if you delete every book and voice but keep your settings, the next start leaves your database alone. Set `AUDIOBOOK_STUDIO_INSTALL_DEMO=0` to skip it, or point `AUDIOBOOK_STUDIO_DEMO_ZIP` at another zip to use your own.

Open the demo book and click through its tabs to see a finished setup. The demo voices work in any book you make.

## Engines

- **XTTS** runs on your computer and comes with Studio. It is the default.
- **Voxtral** (Mistral), **ElevenLabs**, **Fish Audio**, **Amazon Polly**, **Azure AI Speech** and **Google Cloud Text-to-Speech** are cloud engines. Fish Audio, Amazon Polly, Azure and Google are in beta until they are fully tested. Install one under **Available to add** on the **Engines** page, then add your own API key.
- **Mac voices (Beta)** speaks with the voices already on your Mac. No account and no key, and nothing leaves the computer. It needs a Mac and ffmpeg, and sounds plainer than XTTS or cloud voices, so use it for drafts and previews. It is listed under **Available to add** on a Mac only.
- Each voice has its own engine, so one chapter can mix an XTTS narrator with an ElevenLabs villain.

## Manual install

For a fully manual setup, follow the root `README.md`. The launcher is the recommended path. The launcher installs `requirements.txt` only; contributors add the test and lint tools with `pip install -r requirements-dev.txt`.

---

[[Home]] | [[Concepts]] | [[Library and Projects]]
