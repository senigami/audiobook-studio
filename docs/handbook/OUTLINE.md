# Audiobook Studio Handbook: Outline

The table of contents for the handbook in this folder, one line per page with its summary. Open `index.html` to browse it. The handbook has two parts: **For Users** and **For Developers & Integrators**.

## For Users

### 1. Overview

- [What Is Audiobook Studio](index.html#overview/what-is-audiobook-studio): A local app that turns a manuscript into a finished, multi-voice audiobook with AI voice cloning.
- [Studio 2.0 at a Glance](index.html#overview/studio-2-at-a-glance): The shape of Studio 2.0: a managed plugin TTS Server, a task orchestrator, installable engines and shareable voices.
- [Who It's For & Use Cases](index.html#overview/use-cases): Who Audiobook Studio is for (indie authors, narrators, hobbyists, developers) and the work it's built for.
- [Local-First & Privacy](index.html#overview/privacy-model): How Audiobook Studio keeps your manuscript, samples and audio on your machine, and what a cloud engine sends.
- [Feature Highlights](index.html#overview/feature-highlights): A quick tour of what Audiobook Studio does: voices, the chapter workspace, the queue, assembly, plugins and the API.

### 2. Getting Started

- [Requirements](index.html#getting-started/requirements): The hardware and software you need before installing Audiobook Studio.
- [Installation Paths](index.html#getting-started/installation): Pinokio for most people, or from source for developers.
- [Launcher Scripts](index.html#getting-started/launchers): What run.sh and run.ps1 do, and the options they take.
- [The Two Environments](index.html#getting-started/environments): Why the local engine has its own Python environment.
- [First Run](index.html#getting-started/first-run): Starting Studio on port 8123 and what happens the first time.
- [Demo Library](index.html#getting-started/demo-library): The sample book and voices that make a fresh install useful straight away.
- [5-Minute Workflow Tour](index.html#getting-started/quick-tour): From an empty book to a finished audiobook: chapters, voices, casting, rendering, fixing and assembling.
- [Platform Support & Validation](index.html#getting-started/platform-validation): Platform notes and a quick check that a new install works.

### 3. Core Concepts

- [Content Hierarchy](index.html#concepts/content-hierarchy): How content nests: Library, Book, Chapter, Segment.
- [Characters & Narrators](index.html#concepts/characters-narrators): How the narrator and characters get their voices.
- [Voices, Variants & Samples](index.html#concepts/voices): A voice has variants, each built from samples or picked from an engine, and each tied to one engine.
- [Engines Overview](index.html#concepts/engines-overview): Local and cloud engines, and how Studio routes to them.
- [The Production Pipeline](index.html#concepts/production-pipeline): The steps a chapter goes through to become an audiobook.
- [Artifacts, Reuse & Recovery](index.html#concepts/artifacts-recovery): Why Studio decides what's done from validated audio, not from files that happen to exist.

### 4. User Guide

- [Library](index.html#user-guide/project-library): Browse, create and manage your books.
- [Book Tabs](index.html#user-guide/project-workspace): The six tabs of an open book.
- [Contents](index.html#user-guide/chapters-tab): Add, import, reorder and manage a book's chapters.
- [Cast](index.html#user-guide/characters-tab): The narrator and characters, their voices, and voice suggestions.
- [Publish & Export](index.html#user-guide/assemblies-tab): Assemble rendered chapters into a finished audiobook.
- [Backups](index.html#user-guide/backups-tab): Save ZIP snapshots of a book.
- [Chapter Workspace](index.html#user-guide/chapter-editor): Write, cast, revise and listen to a chapter, plus Stage view.
- [Voice Lab](index.html#user-guide/voice-lab): Create, build, test, version and share a voice.
- [Voice Icons & Tags](index.html#user-guide/voice-tags-icons): Pictures, tags, search and Hugging Face sharing for voices.
- [Queue & Activity](index.html#user-guide/processing-queue): Watch and control background rendering and assembly.
- [Settings: General, Engines, Outside apps, About](index.html#user-guide/settings): App settings, engine management and the outside API.
- [Audio Guidance & Formats](index.html#user-guide/audio-formats): What goes in, what comes out, and how to keep quality high.
- [Troubleshooting & FAQ](index.html#user-guide/troubleshooting): Common problems and how to clear them.

### 5. Engines & Voice Cloning

- [Local Engine (XTTS)](index.html#engines/xtts): The private, local voice-cloning engine, and the only engine installed by default.
- [Cloud Engines (Voxtral, ElevenLabs)](index.html#engines/voxtral): Optional cloud engines you install from the Engines page and enable with your own API key.
- [Mixed-Engine Chapters](index.html#engines/composite): One chapter, more than one engine.
- [Engine Settings & Verification](index.html#engines/engine-settings): Per-engine settings, Verify and Run Test, and engine status.
- [Voice Cloning Quality](index.html#engines/voice-quality): Why clones vary, and how to get a good one.

### 6. Updates

- [Upgrading from 1.x](index.html#whats-new/migration): What happens to a 1.x workspace when Studio 2.0 starts.
- [Changelog](index.html#whats-new/changelog): Where to find the dated record of changes.

### 7. Reference

- [Glossary](index.html#reference/glossary): Short definitions for the words used across the handbook.
- [File Formats](index.html#reference/file-formats): What Studio reads and writes.
- [UI Cheat Sheet](index.html#reference/ui-cheat-sheet): Where things are and the shortcuts worth knowing.

## For Developers & Integrators

### 8. Plugin SDK

- [Plugin Architecture](index.html#plugin-sdk/overview): How engines plug into Studio through the managed TTS Server.
- [Anatomy of a Plugin](index.html#plugin-sdk/anatomy): The files that make up a plugin folder.
- [manifest.json Reference](index.html#plugin-sdk/manifest): The manifest fields and what they control.
- [Engine Contract & Hooks](index.html#plugin-sdk/engine-contract): The methods Studio expects an engine to implement.
- [Behavior Metadata](index.html#plugin-sdk/behavior-metadata): Driving Studio's handling of an engine from manifest data.
- [Compatibility & Versioning](index.html#plugin-sdk/compatibility): How Studio checks a plugin matches what it supports before loading it.
- [Plugin Context Contract](index.html#plugin-sdk/plugin-context): How a plugin reaches Studio's services without importing Studio.
- [Standalone Engine Repos](index.html#plugin-sdk/standalone-repos): Engines that live in their own repositories.
- [Studio Dev Mode Preview](index.html#plugin-sdk/dev-mode): Previewing a plugin inside Studio while you build it.
- [Installing Engines](index.html#plugin-sdk/install-import): Installing engines from the registry, a GitHub link, or a zip.
- [Using the Template](index.html#plugin-sdk/template): Start from the bundled engine template.
- [Testing Your Plugin](index.html#plugin-sdk/testing): Keeping tests and fixtures with the plugin.
- [Submission Guidelines](index.html#plugin-sdk/submission): What a plugin needs before it's shared.

### 9. TTS Gateway API

- [Gateway Overview & Enabling](index.html#api/overview): Use Studio as a local text-to-speech backend over HTTP.
- [Authentication & Rate Limiting](index.html#api/auth): The key, the rate limit, and using the API from other machines.
- [Endpoints Reference](index.html#api/endpoints): The routes under /api/v1/tts.
- [Inline vs Queued + Polling](index.html#api/sync-vs-queued): Short text comes back inline; long text becomes a job you poll.
- [Priority Policies](index.html#api/priority): How API jobs share the queue with Studio's own work.
- [Examples](index.html#api/examples): curl calls to copy and paste.

### 10. Architecture

- [Architecture Overview](index.html#architecture/overview): The map of Studio 2.0's subsystems and who owns what.
- [TTS Server & Watchdog](index.html#architecture/tts-server): The long-lived TTS Server process and its supervisor.
- [VoiceBridge](index.html#architecture/voice-bridge): The single route from a voice request to an engine.
- [Task Orchestration](index.html#architecture/orchestration): How background work is scheduled and run.
- [Progress Services](index.html#architecture/progress): Progress math, time estimates and broadcasting in one place.
- [Boot Sequence](index.html#architecture/boot): The one place startup side effects happen.
- [State: state.json + SQLite](index.html#architecture/state): Live state in a JSON file, durable data in SQLite.
- [Web & API Layer](index.html#architecture/web-api): The FastAPI app, its routers, the live-update socket and the gateway.
- [Paths & Security](index.html#architecture/paths-security): Treating file paths as untrusted input.
- [Frontend Architecture](index.html#architecture/frontend): How the React app is organized.
- [Internal HTTP API Reference](index.html#architecture/internal-api): The internal routes behind the UI.

### 11. Operations & Configuration

- [Launcher Options](index.html#operations/launcher-options): Every launcher option.
- [Environment Variables](index.html#operations/env-vars): Environment variables Studio reads.
- [Storage Layout](index.html#operations/storage-layout): Where Studio keeps books, voices, plugins and temporary files.
- [The XTTS Environment](index.html#operations/xtts-env): Looking after XTTS's separate environment.
- [Maintenance Scripts](index.html#operations/scripts): The helper scripts in scripts/.
- [Backups & Recovery](index.html#operations/backups-recovery): Protecting and restoring book data.
- [Headless & LAN Exposure](index.html#operations/headless-lan): Reaching Studio from other devices, safely.
- [Performance & GPU Tuning](index.html#operations/performance): Getting the most out of local rendering.

### 12. Contributing & Project Info

- [Contribution Workflow](index.html#contributing/workflow): How to propose a change.
- [Engineering Rules](index.html#contributing/agent-rules): The rules every change follows.
- [Testing & Verification](index.html#contributing/testing-verification): How to check a change before calling it done.
- [Security Policy](index.html#contributing/security): How to report a vulnerability.
- [License](index.html#contributing/license): How Audiobook Studio and the things it uses are licensed.

---
_12 sections, 85 pages._
