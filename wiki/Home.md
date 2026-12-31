# Audiobook Studio Wiki

Audiobook Studio turns a manuscript into a finished audiobook on your own computer. You give each character a voice, fix the lines that come out wrong, and export a chaptered `.m4b`. The narrator never asks for a break, and a second take costs nothing.

This wiki covers setup, the everyday workflow and the parts under the hood.

## Start here

- **Easiest install:** [Audiobook Studio on Pinokio](https://beta.pinokio.co/apps/github-com-senigami-audiobook-studio-pinokio). Pinokio sets everything up and can add a demo library so you have something to play with right away.
- **Look before you install:** the [interactive demo](https://senigami.github.io/audiobook-studio/demo/) is a tour of the real screens, running in your browser. See [[Live-Demos]].
- **Hear it first:** the [writers page](https://brightodditypress.com/audiobook-studio/writers/) has audio samples.
- **Want the source:** the [GitHub project](https://github.com/senigami/audiobook-studio) has the launcher scripts and everything else.

New to GitHub or the terminal? Start with Pinokio.

![The demo book in the Library](images/demoproject.png)

## What you get

- **A book workspace** with five stages: Book, Contents, Cast, Pronunciation and Publish, plus Backups in the More menu.
- **A chapter workspace** with four modes: Write, Cast, Revise and Listen, plus a Stage view that reads the chapter like a play script.
- **Voices** you clone from samples, record in the app, or pick from a cloud engine's ready-made list.
- **Engines as plugins.** XTTS runs locally and comes with Studio. Voxtral, ElevenLabs, Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech are optional cloud engines you install from the Engines page. Fish Audio, Amazon Polly, Azure and Google are in beta until they are fully tested.
- **A queue that survives restarts.** Renders pick up where they stopped and skip lines that are already done.
- **Undo instead of "are you sure?"** for most deletes.

## Pages

- [[Getting Started]]: install and your first chapter
- [[Concepts]]: how books, chapters, voices and engines fit together
- [[Library and Projects]]: the book tabs and the chapter workspace
- [[Voices and Voice Profiles]]: Voices, Voice Lab, variants and bundles
- [[Queue and Jobs]]: what the queue shows and how rendering works
- [[Settings]]: General, Engines, Outside apps and About
- [[Theming and Responsive]]: light, dark and small screens
- [[Recording Guide]]: getting clean voice samples
- [[File Formats and Audio Guidance]]: what goes in and what comes out
- [[Comparison and Cost]]: local versus hosted, with the numbers
- [[Troubleshooting and FAQ]]: when something acts possessed
- [[Changelog]]: what changed, by date

## Five-minute quick start

1. Run `./run.sh` (macOS or Linux) or `run.ps1` (Windows).
2. Open `http://127.0.0.1:8123`.
3. In **Library**, create a book.
4. On the book's **Contents** tab, add a chapter (start blank, upload a file, or paste text).
5. Under **Voices**, build a voice or use one from the demo library.
6. On the **Cast** tab, pick the narrator's voice and give characters their own.
7. Open the chapter, cast any dialogue lines, and render.
8. Use **Listen** to hear it back and **Revise** to fix a line.
9. On **Publish**, assemble the audiobook.

A good first project is a short two or three chapter story with a narrator and two characters who sound nothing alike. That shows off casting, line repair and the final export in about an evening.

---

[[Concepts]] | [[Getting Started]] | [[Voices and Voice Profiles]]

Audiobook Studio is published by [Bright Oddity Press](https://brightodditypress.com/audiobook-studio/).
