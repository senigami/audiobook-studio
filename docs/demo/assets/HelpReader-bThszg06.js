import{j as s,r as f,R as D,a6 as B}from"./index-BYF_anKz.js";const R=({page:o,links:i,children:a,...t})=>s.jsx("a",{...t,href:i.href(o),onClick:n=>{n.metaKey||n.ctrlKey||n.shiftKey||n.altKey||(n.preventDefault(),i.open(o))},children:a}),N=`---
title: Authentication & Rate Limiting
summary: Every gateway route needs the key, and every caller is rate-limited.
---

> At a glance
> - Bearer key on every request.
> - A per-address rate limit (429 when exceeded).
> - No keyless mode.

## The key

**Send \`Authorization: Bearer <key>\` on every call.** There's no keyless mode.

\`\`\`
curl -H "Authorization: Bearer $STUDIO_API_KEY" \\
     http://127.0.0.1:8123/api/v1/tts/engines
\`\`\`

## Rate limit

**Each caller address gets 30 requests a minute.** More than that and the gateway answers 429.

## From other machines

**Other machines can reach the gateway only with LAN Access on** (Settings > General), and they still need the key. Consider a reverse proxy with TLS for anything beyond your own network. See [Headless & LAN Exposure](operations/headless-lan).
`,U="---\ntitle: Endpoints Reference\nsummary: The gateway is small. These are the routes.\n---\n\n> At a glance\n> - List engines.\n> - Synthesize and preview.\n> - Poll a job and fetch its audio.\n\n## Routes\n\n| Method and path | Purpose |\n|---|---|\n| `GET /api/v1/tts/engines` | List installed engines. |\n| `GET /api/v1/tts/engines/{id}` | Details for one engine. |\n| `POST /api/v1/tts/synthesize` | Render text (inline or queued). |\n| `POST /api/v1/tts/preview` | A quick preview; always inline, under 500 characters. |\n| `GET /api/v1/tts/jobs/{id}` | A queued job's status and progress. |\n| `GET /api/v1/tts/jobs/{id}/audio` | Download a finished job's audio. |\n\n## Synthesize body\n\n| Field | Meaning |\n|---|---|\n| `engine_id` | Required. Which engine, such as `xtts`. |\n| `text` | Required. Up to 100,000 characters. |\n| `voice_ref` | A voice profile name (or reference audio). |\n| `language` | Defaults to `en`. |\n| `output_format` | `wav` (default), `mp3`, `ogg` or `flac`. |\n| `settings` | Engine-specific overrides. |\n\nSee [Inline vs Queued + Polling](api/sync-vs-queued) and [Examples](api/examples).\n",M=`---
title: Examples
summary: Calls you can copy, paste, or hand to your own assistant to wire up.
---

> At a glance
> - List engines.
> - Render a short line.
> - Queue, poll and download a long one.

## List engines

\`\`\`
curl -H "Authorization: Bearer $KEY" \\
     http://127.0.0.1:8123/api/v1/tts/engines
\`\`\`

## A short line

\`\`\`
curl -X POST http://127.0.0.1:8123/api/v1/tts/synthesize \\
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \\
  -d '{"engine_id": "xtts", "text": "Chapter one.", "voice_ref": "Gravel Road"}' \\
  -o chapter-one.wav
\`\`\`

## A long passage

\`\`\`
# 500+ characters returns {"job_id": "api_ab12cd34", "status": "queued", "poll_url": "/api/v1/tts/jobs/api_ab12cd34"}
curl -H "Authorization: Bearer $KEY" http://127.0.0.1:8123/api/v1/tts/jobs/api_ab12cd34
curl -H "Authorization: Bearer $KEY" -o passage.wav \\
     http://127.0.0.1:8123/api/v1/tts/jobs/api_ab12cd34/audio
\`\`\`
`,H=`---
title: Gateway Overview & Enabling
summary: The gateway turns Studio into a local text-to-speech backend your own tools can call over HTTP, through the engines you've installed.
screen: /integrations
---

> At a glance
> - A local HTTP API under \`/api/v1/tts\`.
> - Off until you turn it on in Settings, Outside apps.
> - OpenAPI docs at \`/api/v1/tts/docs\`, behind the same key.

## What it is

**It exposes rendering over HTTP**, so scripts and apps can make speech through Studio's engines. API jobs share the queue with Studio's own work.

## Turning it on

**Open Settings, Outside apps and turn on *Allow outside apps*.** That makes an access key. The key is masked until you press Show; *Reset key* makes a new one and stops the old one. Only the computer running Studio can show or change it.

The interactive docs are at \`/api/v1/tts/docs\` and the schema at \`/api/v1/tts/openapi\`. Both need the key, like every other route.

> Note
> The endpoint pages are precise enough to hand to your own assistant to build an integration.
`,F=`---
title: Priority Policies
summary: When your renders and API callers both want an engine, a priority setting decides who goes first.
---

> At a glance
> - \`api_priority_mode\` in Studio's settings sets the mode.
> - \`studio_first\` (default), \`equal\`, \`api_first\`.
> - The order is strict.

## The modes

| Mode | Behavior |
|---|---|
| \`studio_first\` | Your own renders go first (the default). |
| \`equal\` | First come, first served. |
| \`api_first\` | API jobs go first, for backend-style use. |

## Setting it

**The mode is \`api_priority_mode\` in Studio's settings**, stored in \`state.json\`. There's no control for it in the app. The order is strict: under \`studio_first\`, a gateway job waits until no Studio job is waiting.
`,G=`---
title: Inline vs Queued + Polling
summary: Length decides: short text comes straight back as audio, long text becomes a job you poll.
---

> At a glance
> - Under 500 characters: audio in the response.
> - 500 or more: a job id and a poll URL.
> - Poll until done, then download.

## Inline

**Under 500 characters, the response is the audio file.** If the queue is paused, an inline request gets 503 with a note to resume; if it takes too long, 504.

## Queued

**At 500 characters or more, you get a job.** Poll it until \`status\` is \`done\`, then download from \`download_url\`.

\`\`\`
POST /api/v1/tts/synthesize    -> {"job_id": "api_ab12cd34", "status": "queued", "poll_url": "/api/v1/tts/jobs/api_ab12cd34"}
GET  /api/v1/tts/jobs/{id}      -> {"job_id": "...", "status": "running", "progress": 0.4, ...}
GET  /api/v1/tts/jobs/{id}      -> {"status": "done", "download_url": "/api/v1/tts/jobs/{id}/audio", ...}
GET  /api/v1/tts/jobs/{id}/audio -> the audio file
\`\`\`
`,X=`---
title: Boot Sequence
summary: Startup is deliberate, repeatable, and the only place side effects live.
---

> At a glance
> - \`boot_studio()\` and \`boot_tts_server()\` in \`app/core/boot.py\`.
> - Migrations, then the watchdog, then recovery.
> - Safe to run more than once.

## Explicit startup

**The boot functions own every startup side effect.** Schema migrations and the 1.x layout move run first, then the watchdog brings up the TTS Server, then interrupted tasks are recovered. Importing a module never triggers any of it.

## Repeatable

**Boot can run more than once safely** and never runs as part of handling a request, which keeps requests fast and predictable.
`,z=`---
title: Frontend Architecture
summary: The UI is a React app that keeps server data and live overlays apart.
---

> At a glance
> - pages, components, hooks, store, theme.
> - Server data versus live overlays.
> - Tests under \`frontend/tests\`.

## Layout

**The app is organized into pages, components, hooks, a store and theme.** The store holds UI state; it isn't a second copy of the server's data.

## Server data and overlays

**Lasting data comes from the backend; live overlays show work in flight.** Keeping them apart stops the UI drifting from the server. Editor drafts never blindly overwrite the server's copy.
`,K=`---
title: Internal HTTP API Reference
summary: The UI is backed by internal routes, grouped by area.
---

> At a glance
> - Content: projects, chapters, voices.
> - Work: generation, jobs, queue.
> - System: settings, engines, analysis, migration.

## Route groups

- **Content:** projects, chapters, voices.
- **Work:** generation, jobs, queue.
- **System:** settings, system, engines, analysis, migration.

> Note
> These are internal and may change. For the documented outside surface, see the [TTS Gateway API](api/overview).
`,Q=`---
title: Task Orchestration
summary: The orchestrator owns background work: it submits, schedules, cancels and recovers tasks.
---

> At a glance
> - Tasks with explicit types.
> - Submit, cancel and recover.
> - Scheduling that respects engine resources and limits.
> - A handler registry maps job kinds to handlers.

## Tasks and jobs

**Work is modeled as typed tasks.** The orchestrator turns them into queued jobs and runs them under policies that respect each engine's resources, its concurrent-render limit and the API priority setting.

## Cancel and recovery

**Cancel is scoped to one attempt**, so a retry isn't stopped by an old cancel, and cancelling a render also stops its retry. After a restart, the orchestrator compares what's done with what's expected and resumes, keeping finished lines. See [Progress Services](architecture/progress) and [Artifacts, Reuse & Recovery](concepts/artifacts-recovery).
`,Y=`---
title: Architecture Overview
summary: A map of the parts of Studio 2.0, who owns what, and how a request travels.
---

> At a glance
> - The orchestrator owns jobs; the watchdog owns the TTS Server; the VoiceBridge owns engine routing.
> - A request goes app → VoiceBridge → TTS Server → engine.
> - Importing a module has no side effects.

## Who owns what

- **Orchestrator:** schedules, cancels and recovers work.
- **Watchdog:** starts, checks and restarts the TTS Server.
- **VoiceBridge:** the only route from a request to an engine.

## A request's journey

**App → VoiceBridge → TTS Server → engine**, with validated audio and progress coming back. See [VoiceBridge](architecture/voice-bridge) and [TTS Server & Watchdog](architecture/tts-server).

## No import-time side effects

**Importing a module never starts threads, loads models or touches state.** Startup happens in one place. See [Boot Sequence](architecture/boot).
`,$=`---
title: Paths & Security
summary: Any path that comes from a request, the database, an upload or a name you typed is treated as hostile until proven otherwise.
---

> At a glance
> - \`safe_join\`, \`secure_join_flat\`, \`find_secure_file\`.
> - Traversal is rejected, never quietly fixed.
> - Kept in line with CodeQL.

## Containment

**Never join outside input into a path directly.** The secure-join helpers keep every resolved path inside its intended folder and reject anything that tries to climb out.

## Why it matters

**Paths are an attack surface.** Handling them the same way everywhere, and keeping CodeQL clean, closes off a whole class of bugs. Error messages never include file paths either.
`,Z=`---
title: Progress Services
summary: Progress is worked out in one place and broadcast, so every screen shows the same numbers.
---

> At a glance
> - One source for progress math.
> - Broadcast only on meaningful change.
> - Estimates from measured speed; validated audio wins.

## One source

**Progress is calculated centrally** and broadcast only when it changes meaningfully, to avoid noisy updates.

## Estimates and truth

**Estimates come from measured characters per second**, starting when the engine starts speaking. When live state and validated audio disagree, the validated audio wins. A finished job can't be put back to running by a late update.
`,J=`---
title: State: state.json + SQLite
summary: Studio keeps fast-changing state in a JSON file and lasting data in SQLite. Validated audio on disk outranks both.
---

> At a glance
> - \`state.json\`: live jobs and settings.
> - SQLite: books, chapters, segments, queue history.
> - Validated artifacts are the final word.

## Live and lasting

**\`state.json\` holds live state** (jobs in flight, settings). **SQLite holds lasting data** (books, chapters, segments, queue history). \`state.json\` is never trusted as the truth after a restart.

## The source of truth

**A file on disk counts only when a database row validates it.** A file nobody references is an orphan, and reconciliation cleans it up. See [Storage Layout](operations/storage-layout).
`,ee=`---
title: TTS Server & Watchdog
summary: Engines run in a separate, supervised process. If it falls over, the watchdog picks it up.
---

> At a glance
> - A long-lived process hosts every engine.
> - A watchdog starts it, checks it and restarts it.
> - A circuit breaker stops a crash loop.
> - Stopping Studio stops the server and its workers.

## The server

**The TTS Server hosts the engines and manages GPU memory.** It says when it's ready, and Studio talks to it over HTTP through the VoiceBridge.

## The watchdog

**Studio starts the server and keeps an eye on it.** It checks health, restarts the server when it stops answering, and uses a circuit breaker so a broken engine doesn't restart forever. *Restart engine server* on the Engines page brings it back on demand, and closing Studio stops it and every worker it started.
`,ne=`---
title: VoiceBridge
summary: Every render goes through one place, the VoiceBridge. That keeps engine details out of the rest of the app.
---

> At a glance
> - Resolves the voice and checks the engine is ready.
> - Talks to the TTS Server over HTTP.
> - Queue code, routes and UI never branch on engine ids.

## Routing

**The bridge resolves the voice, checks the engine is ready, builds the request and normalizes the result.** Nothing else calls an engine directly.

## Remote client

**A client in the bridge speaks to the TTS Server over HTTP.** Studio caches engine information from the server instead of importing engine code. See [Plugin Architecture](plugin-sdk/overview).
`,te=`---
title: Web & API Layer
summary: The web layer is a FastAPI app: routers behind the UI, a websocket for live updates, and the gateway API alongside.
---

> At a glance
> - Domain routers behind the UI.
> - A websocket for live updates, split into topics.
> - The gateway under \`/api/v1/tts\`.
> - Requests from other sites are refused.

## App and routers

**FastAPI hosts routers for each area** (projects, chapters, voices, queue, engines and more) plus the external gateway. See [Internal HTTP API Reference](architecture/internal-api) and [TTS Gateway API](api/overview).

## Live updates

**A websocket broadcasts progress and state** on named topics, so each piece of state has one owner and the UI never polls for it. The contract is in \`design-docs/specs/live-events.md\`.

## Who may call

**Studio refuses a change a browser says came from another site**, and requests addressed to a host name that isn't this computer. Changes from other devices also need LAN Access.
`,se=`---
title: Artifacts, Reuse & Recovery
summary: Studio decides what's finished by checking validated audio records, not by whether a file is sitting on disk. That's what makes reuse and recovery dependable.
---

> At a glance
> - Done means a **validated artifact**, not a file.
> - Unchanged audio is **reused**.
> - Work **recovers** after a restart.
> - A re-render keeps the old audio until the new one is ready.

## Validated, not just present

**A stray file doesn't mean a line is done.** Studio records each finished piece of audio with its details and checks it. A half-written or out-of-date file is never mistaken for finished work.

## Reuse

**If a line hasn't changed, its audio is reused.** Editing one line doesn't re-render the chapter. After you edit a rendered chapter, a preview shows which lines need a new render before anything happens.

## Recovery

**Studio checks its work when it starts.** A chapter that was rendering when Studio closed picks up again and keeps the lines already done. Re-rendering a chapter keeps the old audio until the new audio is ready, so a failed or cancelled render loses nothing. See [Backups & Recovery](operations/backups-recovery).
`,ae=`---
title: Characters & Narrators
summary: Every book has a narrator, plus any characters you add. Each has a voice, so a conversation sounds like more than one person.
---

> At a glance
> - Every book has a **Narrator**.
> - Add **characters** and give each a voice.
> - A line is read in its speaker's voice.

## The narrator

**The narrator reads every line nobody else claims.** Studio picks the narrator's voice in this order: the chapter's own voice, then the book's, then the default voice in Settings.

## Characters

**Add a character, give it a voice, and cast its lines.** On the [Cast](user-guide/characters-tab) tab each character shows its voice, its line and word counts, and the chapters it speaks in. A character can be temporary, made for one chapter.

## Casting lines

**In the chapter's Cast mode, pick a voice and paint it** onto words, sentences or paragraphs. Change who speaks a line and only that line needs a new render.

## Suggestions

**Not sure who should play the villain?** *Suggest voices* ranks the voices in your library against a character, using their tags, with a reason for each pick. You choose; it never assigns a voice on its own.
`,oe=`---
title: Content Hierarchy
summary: Everything in Studio fits a simple hierarchy. Learn the levels and the rest of the app clicks into place.
---

> At a glance
> - **Library → Book → Chapter → Segment.**
> - A segment is one sentence or short passage, and the unit you re-render.
> - Each level owns its own settings.

## The levels

- **Library:** all your books.
- **Book** (also called a project): one audiobook, with its chapters, cast, lexicon, defaults and output.
- **Chapter:** a piece of text you render and assemble.
- **Segment:** one sentence or short passage, with its own voice and audio.

## Why segments

**Engines do best on short pieces of text.** Studio splits each chapter into segments under the engine's limit (500 characters for XTTS), renders each one, and joins them. That keeps quality steady and makes fixing one line cheap.

> Note
> You mostly work with books, chapters and lines. The splitting happens on its own.

## What each level owns

A book holds the narrator's voice, the cast and the lexicon. A chapter holds its text and can have its own narrator voice. A segment holds who speaks it. See [Book Tabs](user-guide/project-workspace).
`,ie=`---
title: Engines Overview
summary: An engine is what turns text into speech. Studio has one local engine built in, and you can add more.
---

> At a glance
> - **XTTS** runs locally and is the only engine installed by default.
> - **Cloud engines** are optional: you install one and give it a key.
> - One chapter can mix engines.
> - Anyone can write more as plugins.

## Local

**XTTS is the default, and it's private.** It runs on your computer with no account. See [Local Engine (XTTS)](engines/xtts).

## Cloud

**Cloud engines are optional.** Install one from the Engines page and add your API key. The official ones are Voxtral, ElevenLabs, Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech. Fish Audio, Amazon Polly, Azure and Google are in beta until they are fully tested. See [Cloud Engines](engines/voxtral).

## Mixing

**Each voice has its own engine**, so a chapter can use XTTS for the narrator and ElevenLabs for one character. See [Mixed-Engine Chapters](engines/composite).

## Plugins

**Every engine is a plugin**, the built-in one included. See the [Plugin SDK](plugin-sdk/overview).
`,re=`---
title: The Production Pipeline
summary: Turning a chapter into audio happens in clear steps. Each one has a job, and each reports its progress to one place.
---

> At a glance
> - **Split → Queue → Render → Bake → Assemble.**
> - Unchanged lines keep their audio.
> - Progress is reported, not guessed.

## The steps

1. **Split:** the chapter is split into segments under the engine's limit.
2. **Queue:** the orchestrator schedules the work.
3. **Render:** each segment goes to its voice's engine. Segments already rendered and unchanged are kept.
4. **Bake:** the segments are checked and joined into one chapter WAV.
5. **Assemble:** the chapters are encoded and joined into one M4B.

## Where progress comes from

**One progress service, not a guess per screen.** Each step reports in, and every screen shows the same numbers and time estimate. See [Progress Services](architecture/progress).
`,de=`---
title: Voices, Variants & Samples
summary: A voice in Studio is a small family of its own. Once you see the shape, the Voice Lab is easy.
---

> At a glance
> - A **voice** is an identity you cast.
> - A **variant** is one performance of it, with its own engine.
> - **Samples** are the audio a cloned variant is built from.
> - A voice's identity is kept apart from engine files.

## Voice and variant

**A voice is who; a variant is how.** "Victor" is the voice; "Victor, calm" and "Victor, shouting" are variants. Every voice has a default variant, marked with a star.

## Where the sound comes from

- **Cloned (XTTS):** built from samples you upload or record in the Voice Lab. Add better samples and rebuild to improve it; version history keeps the old build.
- **Picked (ElevenLabs):** chosen from the engine's list of ready-made voices, with a play button on each.
- **Referenced (Voxtral):** from reference audio or a saved voice id.

Clone quality depends most on the samples. See [Voice Cloning Quality](engines/voice-quality).

## Portable voices

**A voice's name, picture and tags are separate from its engine files.** That is what lets a voice travel as a bundle, and be published to or imported from Hugging Face. See [Voice Icons & Tags](user-guide/voice-tags-icons).
`,le=`---
title: Engineering Rules
summary: The repo writes its conventions down, so every contributor (human or otherwise) works to the same rules.
---

> At a glance
> - Specs in \`design-docs/specs/\` are the source of truth.
> - Clear module boundaries.
> - Work isn't done until it's verified.

## Where they live

**The rules are in \`design-docs/engineering-rules/\`**; its \`README.md\` points each kind of task to the right rule set (backend boundaries, paths, progress, frontend and more). The specs are in \`design-docs/specs/\`.

## A few that matter most

- Engine logic stays behind the engine registry and VoiceBridge; nothing else branches on engine ids.
- Importing a module has no side effects.
- Paths from outside are untrusted and go through the secure-join helpers.
- Completion comes from validated artifacts, never from a file existing.
- Every contract and manifest carries a version that's checked at load.
`,ce=`---
title: License
summary: Audiobook Studio is open source under the Apache License 2.0. Engines, models and voices carry their own terms.
---

> At a glance
> - Studio's code: Apache License 2.0.
> - Engines, models and voices: their own licences.
> - The XTTS model is for non-commercial use only.

## Studio

**Studio's code is licensed under the Apache License 2.0.** The terms are in \`LICENSE.txt\`, \`NOTICE.txt\` and \`TRADEMARKS.md\`. Audiobook Studio is published by Bright Oddity Press.

## Engines, models and voices

**Each engine, model and voice has its own licence**, and Studio doesn't override it. The XTTS model allows non-commercial use only, so audio made with it can't be sold. The Studio Narrator voice is free to use (CC0 1.0); credit is appreciated, not required. Settings > About has the credits and links.
`,he=`---
title: Security Policy
summary: Found a security problem? Report it privately so it can be fixed before anyone else finds it.
---

> At a glance
> - Report privately, not in a public issue.
> - Paths, plugins and the network are the usual suspects.

## Reporting

**Use GitHub's private vulnerability reporting** (the repository's Security tab, then *Report a vulnerability*) rather than a public issue. \`SECURITY.md\` has the details.

## What's in scope

**Path handling, plugin installs and requests from other sites or devices are treated as security surfaces.** See [Paths & Security](architecture/paths-security).
`,ue=`---
title: Testing & Verification
summary: A change is done when it's verified: backend, lint and frontend.
---

> At a glance
> - pytest for the backend and plugins.
> - ruff for Python lint.
> - vitest and the build for the frontend.
> - Bug fixes come with a test that fails without the fix.

## What to run

- **pytest:** backend and plugin tests.
- **ruff:** Python lint.
- **vitest and the build:** frontend tests (run the files you touched, not the whole suite at once).

## The bar

**Changes ship with tests.** A bug-fix test must fail when the fix is reverted. Mock only at boundaries, and never wait on fixed sleeps. The full standard is in \`design-docs/specs/testing-standards.md\`. Plugin tests live with their plugin; see [Testing Your Plugin](plugin-sdk/testing).
`,pe=`---
title: Contribution Workflow
summary: Contributions follow a simple branch-and-pull-request flow, one focused change at a time.
---

> At a glance
> - Fork or branch, then open a pull request.
> - One focused change per PR; squash-merged.
> - Development happens on the \`studio-2.0\` branch.

## The flow

**Fork, branch from \`studio-2.0\`, and open a pull request against it.** Keep each PR to one change; they're squash-merged to keep history clean.

## Review

**Expect review on correctness, scope and tests.** A change to behavior updates its spec in \`design-docs/specs/\` in the same PR. See [Testing & Verification](contributing/testing-verification) and [Engineering Rules](contributing/agent-rules).
`,ge=`---
title: Mixed-Engine Chapters
summary: Because each voice has its own engine, one chapter can use several. Studio sends each line to the right engine and joins the results into one chapter.
---

> At a glance
> - Mix engines within one chapter.
> - Each line renders on its own voice's engine.

## When it happens

**Sometimes the best cast spans engines:** a local narrator and one character from ElevenLabs, for example. You don't turn anything on; it happens when a chapter's voices use different engines.

## How it works

**Each segment renders on its assigned voice's engine, then the chapter is joined in order.** Because completion is tracked per validated segment, audio from different engines assembles cleanly. Chapters made at different sample rates come out at the right speed and pitch.

> Note
> In the queue it looks like any other chapter. Cancelling it tells the voice server to stop straight away.
`,me=`---
title: Engine Settings & Verification
summary: Each engine brings its own settings and a self-check, so you can set it up and prove it works before you queue a book.
screen: /engines
---

> At a glance
> - The settings form comes from the engine itself.
> - **Verify** runs a real test render.
> - Status says ready, needs setup, or not verified.

## Settings

**Each engine describes its own settings**, and the Engines page draws the form from that. Settings save all-or-nothing, and files holding API keys are readable only by you.

## Verify and Run Test

**Verify renders a short line to prove the engine works.** Run it after setup or after changing a setting. **Run Test** plays a test sample, and its result is kept with the app's plugin data.

## Status

**Each engine shows a clear status** (ready, needs setup, unverified) so you know what will happen before you queue anything. If an engine you turned on loses its verification (it was updated, or a setting changed), a notice at the top of the app names it and offers **Verify now**.

## Per-voice settings

An engine can also offer settings for one voice, such as speed or model. Those appear in the [Voice Lab](user-guide/voice-lab).
`,fe=`---
title: Voice Cloning Quality
summary: A clone sounds like its samples. Feed it a noisy room and it learns the noisy room. A few habits make a big difference.
---

> At a glance
> - **Samples matter most.**
> - Clean, consistent recordings clone best.
> - Try variants and keep the winner.

## Picking samples

- Clear speech with no background noise or music.
- The same tone, pace and microphone distance in each clip.
- Clips of 6 to 15 seconds; 10 to 15 clips in all.
- A handful of good clips beats a pile of noisy ones.

## Recording

**Room echo, clipping and uneven levels all hurt.** A quiet, soft room and a steady level go a long way. The Voice Lab has a recording guide and can record takes with cue cards.

## Variants and versions

**Build a variant and compare.** Different samples or settings can sound quite different. Every rebuild keeps the previous version, so you can compare them side by side and promote the one you prefer.
`,ye=`---
title: Cloud Engines
summary: Cloud engines are optional. None come with Studio; you install one from the Engines page and give it your API key. The official ones are Voxtral (from Mistral), ElevenLabs, Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech.
screen: /engines
---

![Use a cloud voice](scene:cloud-voice)

> At a glance
> - Installed from **Available to add** on the Engines page.
> - Each needs **your own API key**.
> - The text you render (and any reference audio) goes to the provider.
> - Installs are pinned to a version the project has checked.

## Installing one

**Open Engines, find it under Available to add, press Get, then Install Plugin.** Studio installs the exact version the project has checked. Then expand its card, add your key, and press **Verify**. Keys are masked and never shown in messages.

## Voxtral

**Uses a Mistral API key.** Voices use reference audio or a saved voice id. It comes with a short sample voice so Verify works before you have any voices of your own.

## ElevenLabs

**Uses an ElevenLabs API key.** Verify checks the key and shows how many characters your plan has left. When you make a voice, you pick one of your account's ready-made voices from a searchable list with a play button on each, or paste a voice id.

> Heads up
> Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech are **in beta**. They haven't been fully tested yet, so try a short chapter first.

## Fish Audio (Beta)

**Uses a Fish Audio API key.** The list holds the voices in your own account and Fish Audio's licensed ones. It starts on the free model, which is for testing. For a finished book, change **Model** to S3 Pro, which uses paid credit.

## Amazon Polly (Beta)

**Uses an AWS access key ID, its secret and a region.** The key needs permission for \`polly:SynthesizeSpeech\` and \`polly:DescribeVoices\`. It starts on Neural voices; change **Voice Engine** to use the others.

## Azure AI Speech (Beta)

**Uses a Speech key and its region**, both from your Speech resource in the Azure portal. The key only works with its own region.

## Google Cloud Text-to-Speech (Beta)

**Uses a Google Cloud API key.** Turn on the Cloud Text-to-Speech API and billing for the project first.

## Plain errors

**A wrong key, an empty plan, billing not set up, or too many requests at once** each say so in plain words, followed by the provider's own message.

## What leaves your computer

**The text of each line it renders, and any reference audio that voice uses,** go to the provider. See [Local-First & Privacy](overview/privacy-model).

> Heads up
> check the provider's terms before using its audio. Studio shows you the facts; it isn't a legal review.

## If you uninstall one

Voices assigned to it keep their settings and say the engine isn't installed. Install it again and they work.
`,ve=`---
title: Local Engine (XTTS)
summary: XTTS is Studio's built-in engine: a voice-cloning engine that runs on your computer, with no account and no key.
---

> At a glance
> - The **only engine installed by default**.
> - Runs locally: private and free to run.
> - Clones a voice from samples into a reusable profile.
> - Needs Apple Silicon on a Mac; an NVIDIA GPU makes it fast on a PC.

## Why it's the default

**Local first means your audio never has to leave the machine.** With XTTS you can make a whole audiobook with no account, no API key and no per-word cost.

## Hardware

**XTTS runs on the processor but is much faster on a GPU.** On a Mac it needs Apple Silicon. Its model downloads the first time it's used; see [First Run](getting-started/first-run).

## The voice profile

**A clone is stored as a compact speaker profile** built from your samples. That profile is what renders each line, and it lives with the variant, separate from the voice's name and tags.

## Licence

**The XTTS model is licensed for non-commercial use only.** Check its terms before selling audio made with it.

## Getting good results

**Quality depends most on your samples.** See [Voice Cloning Quality](engines/voice-quality), and [Engine Settings & Verification](engines/engine-settings) to set it up and test it.
`,we=`---
title: Demo Library
summary: The demo library is a sample book and a few voices, so there's something to explore the moment you open Studio.
---

> At a glance
> - Offered on a fresh install.
> - A sample book and ready-made voices.
> - Delete it whenever you like.

## What's in it

**A small sample book and its voices.** It's the fastest way to see chapters, casting, rendering and playback working together before you build anything.

## How it gets there

On a fresh install (no library yet), the launcher asks whether to install the demo from \`demo/demo.zip\`; press Enter for yes. With no terminal to ask in, as with Pinokio, it installs the demo without asking. Set \`AUDIOBOOK_STUDIO_INSTALL_DEMO=0\` to skip it, or \`AUDIOBOOK_STUDIO_DEMO_ZIP\` to use your own zip.

## Removing it

Delete the demo book and voices like any others. Nothing depends on them.

> Tip
> New here? Open the demo book and follow the [5-Minute Workflow Tour](getting-started/quick-tour) with it.
`,be=`---
title: The Two Environments
summary: Studio uses two Python environments, so the app and the engine's heavy packages never fight.
---

> At a glance
> - \`./venv\`: the web app and the TTS Server.
> - \`~/xtts-env\`: XTTS and its machine-learning packages.
> - Keeping them apart avoids version clashes.

## Why two?

**The app and XTTS need very different packages.** XTTS brings large machine-learning libraries that can clash with the app's lighter ones. Separate environments keep both stable.

## What lives where

- **\`./venv\`:** the FastAPI app, the orchestrator, the TTS Server and tooling.
- **\`~/xtts-env\`:** XTTS and its model packages. Set \`XTTS_ENV_DIR\` (or \`TTS_ENV_DIR\`) to put it elsewhere.

See [TTS Server & Watchdog](architecture/tts-server).

> Tip
> If XTTS's packages get into a bad state, you can rebuild \`~/xtts-env\` without touching the app. See [The XTTS Environment](operations/xtts-env).
`,ke=`---
title: First Run
summary: Starting Studio is one command. The first launch does a little extra work, then the app is ready in your browser.
---

> At a glance
> - Start it with the launcher; open \`http://127.0.0.1:8123\`.
> - On a new install XTTS downloads its voice model (about 1.8 GB), then turns itself on.
> - An empty library shows a short checklist.

## Start Studio

**Run the launcher and wait for it to come up.** It starts the app, which starts the managed TTS Server. While it starts, the page shows the outline of the library with placeholder rows. Then open \`http://127.0.0.1:8123\`.

## The first time

- **Model download:** XTTS fetches its voice model, about 1.8 GB, and turns itself on when that finishes. On a fast connection it takes a few minutes; on a slow one much longer. The terminal shows progress.
- **While you wait:** Welcome, Engines and the voice lists say XTTS (Local) is getting ready. You can add books and text in the meantime, and the pages update by themselves.
- **If it can't get ready:** open Engines, check your internet connection and free disk space, and choose **Try again**.
- **Folders:** Studio creates its projects, voices and working folders.
- **Plugins:** installed engines are found and registered with the TTS Server.

## The first-run checklist

An empty library shows three steps: pick a voice, add a manuscript, and render your first chapter. Or take the [5-Minute Workflow Tour](getting-started/quick-tour).
`,_e=`---
title: Installation Paths
summary: Two ways in. Pick the one that matches how hands-on you want to be.
---

> At a glance
> - **Pinokio:** easiest, for most people.
> - **From source:** for developers who want control.
> - One launcher command sets everything up.
> - A demo library gives you something to explore.

## Pinokio (easiest)

**Pinokio does the setup for you.** It installs and launches Studio, and the demo library comes along so you can try the workflow right away.

## From source

**Clone the repository and run the launcher.** It builds the app's environment, the XTTS environment and the frontend. See [Launcher Scripts](getting-started/launchers).

## The demo library

Either way, a fresh install offers the [demo library](getting-started/demo-library) (a sample book and voices), so the app isn't empty the first time you open it.

> Tip
> Not sure? Start with Pinokio. You can move to a source install later.
`,Se=`---
title: Launcher Scripts
summary: One command gets Studio running. The first time, it sets everything up; after that, it just starts the app.
---

> At a glance
> - \`run.sh\` (macOS, Linux) and \`run.ps1\` (Windows).
> - Sets up the app venv, the XTTS environment and the frontend.
> - Options for setup only, auto-reload, port and host.

## What it does

- Creates or updates the app's \`venv\`.
- Creates or updates the XTTS environment (\`~/xtts-env\` by default).
- Installs and builds the frontend when needed.
- Offers the demo library on a fresh install.
- Starts Studio on port 8123.

If the XTTS setup fails, the launcher prints a warning and starts Studio anyway. An existing XTTS install keeps working on the packages it has, and the update is tried again next launch.

## Options

- \`--setup-only\`: install and build without starting (stops with an error if setup fails; an XTTS failure only warns).
- \`--reload\`: auto-reload for development (off by default; also \`AUDIOBOOK_STUDIO_RELOAD=1\`).
- \`--port <n>\`: use another port (default 8123).
- \`--host <address>\`: the address to listen on.

\`run.ps1\` takes the same options as \`-SetupOnly\`, \`-Reload\`, \`-NoReload\`, \`-Port\` and \`-BindHost\`. See [Launcher Options](operations/launcher-options).

> Note
> The app and XTTS use separate environments on purpose. See [The Two Environments](getting-started/environments).
`,Te=`---
title: Platform Support & Validation
summary: Studio runs on macOS, Windows and Linux. Here are the platform notes and a five-minute check that everything works.
---

> At a glance
> - macOS, Windows and Linux, from source or with Pinokio.
> - XTTS needs Apple Silicon on a Mac, or an NVIDIA GPU for speed on a PC.
> - A short smoke test to confirm a healthy install.

## Platforms

- **macOS:** Apple Silicon runs everything. An Intel Mac runs Studio and cloud engines, but not XTTS.
- **Windows:** use \`run.ps1\`. An NVIDIA GPU makes XTTS practical.
- **Linux:** use \`run.sh\`. An NVIDIA GPU makes XTTS practical.

## Smoke test

1. Studio loads at \`http://127.0.0.1:8123\`.
2. The Engines page shows XTTS as ready (or your cloud engine as verified).
3. Open the demo book, or make one, and render a short line.
4. Restart Studio and check your work is still there.

> Heads up
> if the first model download seems stuck, check your network and free disk space. The model is large, and the first download takes time.
`,Ae=`---
title: 5-Minute Workflow Tour
summary: The whole workflow in one pass, from an empty book to a finished audiobook.
---

![Render and watch progress](scene:render-chapter)

> At a glance
> - Create a book and add a chapter.
> - Pick voices and cast them.
> - Render, listen and fix lines.
> - Assemble the audiobook.

## 1\\. Create a book and add a chapter

**In Library, press *New book*** and give the book a title, an author and a series if it has one. On its **Contents** tab, add a chapter: start blank, upload \`.docx\`, \`.txt\` or \`.md\` files, or paste text.

## 2\\. Cast it

**On the Cast tab, set the narrator's voice** and add characters for anyone with lines. Use a demo voice or build one in the [Voice Lab](user-guide/voice-lab). Open the chapter and, in **Cast** mode, paint dialogue with each character's voice.

## 3\\. Render and listen

**Render the chapter and watch it in the [queue](user-guide/processing-queue).** Switch to **Listen** to hear it back. If a line is wrong, fix it in **Revise**; only that line renders again.

## 4\\. Assemble

**On the Publish tab, pick the rendered chapters and assemble the M4B.** See [Publish & Export](user-guide/assemblies-tab).

> Tip
> Using the demo library? Every step works on the sample book right away.
`,xe=`---
title: Requirements
summary: A few basics before you install. The local engine likes a GPU, but you can start without one.
---

> At a glance
> - Runs on **macOS, Linux and Windows**.
> - **Python 3.11+**, Node 20.19+ or 22.12+, and FFmpeg.
> - An NVIDIA GPU makes local rendering much faster.
> - Room on disk for models and audio.

## Operating system

**Studio runs on macOS, Linux and Windows.** On a Mac, the local XTTS engine needs Apple Silicon. An Intel Mac runs Studio and the cloud engines, but not XTTS, and the Engines page says so.

## Software

- **Python 3.11 or newer:** for the app and the engine environment.
- **Node 20.19 or newer (22.12 or newer if you use 22):** to build the frontend.
- **FFmpeg:** for assembly and format conversion.

> Note
> Pinokio installs most of this for you.

## Hardware

**An NVIDIA GPU with CUDA makes XTTS much faster**, but you can try Studio without one. A PC without an NVIDIA card gets a note on the Engines page suggesting a cloud engine. See [Performance & GPU Tuning](operations/performance).

## Disk space

Leave room for the engine model (downloaded the first time it's used) and for your books and audio.
`,Pe=`---
title: Backups & Recovery
summary: Two things protect your work: backups you save, and the checks Studio runs every time it starts.
---

> At a glance
> - Book backups, with or without audio.
> - Rebuilding book records from disk.
> - Startup reconciliation and render recovery.

## Backups

**Save a ZIP snapshot of a book.** See [Backups](user-guide/backups-tab) for the in-app steps. Restoring a backup is refused while one of its chapters is rendering, and each chapter is either fully restored or left as it was.

## Recovery

**Studio reconciles its records on startup** and resumes interrupted renders, so a crash doesn't lose validated work. \`scripts/recover_projects_from_disk.py\` can rebuild book records from the files. See [Artifacts, Reuse & Recovery](concepts/artifacts-recovery).
`,Ee="---\ntitle: Environment Variables\nsummary: A handful of environment variables move Studio's folders or change its behavior.\n---\n\n> At a glance\n> - Storage roots.\n> - Plugin locations.\n> - The XTTS environment, hosts and priority.\n\n| Variable | Purpose |\n|---|---|\n| `AUDIOBOOK_BASE_DIR` | The app's own folder. |\n| `AUDIOBOOK_STUDIO_DATA_DIR` | One folder for your whole library: books, voices, engine settings, logs and the database files. Unset, the library sits in the app's folder. The Pinokio launcher sets it so Reset keeps your work. |\n| `PROJECTS_DIR` / `VOICES_DIR` | Where books and voices live. |\n| `PLUGINS_DIR` / `PLUGIN_DATA_DIR` | Where engines and their data live. |\n| `XTTS_ENV_DIR` / `TTS_ENV_DIR` | Where the XTTS environment lives. |\n| `AUDIOBOOK_STUDIO_ALLOWED_HOSTS` | Extra host names Studio answers to (comma-separated). |\n| `AUDIOBOOK_STUDIO_HOST` / `AUDIOBOOK_STUDIO_PORT` | The launcher's default address and port. |\n| `AUDIOBOOK_STUDIO_RELOAD` | Turn on auto-reload. |\n| `AUDIOBOOK_STUDIO_DEMO_ZIP` | A different demo library zip. |\n| `AUDIOBOOK_STUDIO_INSTALL_DEMO` | Set to `0` to skip the demo library offer. |\n\n> Note\n> `app/core/config.py` has the full list.\n",Ie=`---
title: Headless & LAN Exposure
summary: You can run Studio on one machine and use it from another. It lets other devices look by default; changing things takes a switch only the host can flip.
---

> At a glance
> - Listens on your network by default.
> - Changes from other devices need LAN Access.
> - Only known host names are answered.

## Reaching it

**The launcher listens on every interface by default**, so other devices can open \`http://<this-computer>:8123\`. Start it with \`--host 127.0.0.1\` to keep it to this computer.

## Looking versus changing

**Other devices can browse without help.** Creating, editing, deleting or rendering from another device needs **LAN Access** on (Settings > General), and it can only be turned on from the computer running Studio.

## Host names

**Studio answers to \`localhost\`, \`.localhost\` names, IP addresses and this computer's own names.** For anything else (a router DNS name, say), add it to \`allowed_hosts\` in the settings or set \`AUDIOBOOK_STUDIO_ALLOWED_HOSTS\`. A refused name gets a page explaining which setting to change.

## The gateway

**The API always needs its key and is rate-limited.** Put a reverse proxy with TLS in front for anything beyond your own network. See [Authentication & Rate Limiting](api/auth).
`,Oe="---\ntitle: Launcher Options\nsummary: The launchers cover everyday running, plus a few special cases.\n---\n\n> At a glance\n> - `run.sh` and `run.ps1` options.\n> - Port, host and reload.\n> - Setup without starting.\n\n## Options\n\n- `--setup-only`: install and build without starting. Stops with an error if setup fails, except that an XTTS failure only warns.\n- `--reload` / `--no-reload`: turn auto-reload on (also `AUDIOBOOK_STUDIO_RELOAD=1`) or leave it off (the default).\n- `--port <n>`: the port (default 8123).\n- `--host <address>`: the address to listen on. The default is every interface; use `127.0.0.1` to keep Studio to this computer.\n- `--help`: list them.\n\nOn Windows: `-SetupOnly`, `-Reload`, `-NoReload`, `-Port`, `-BindHost`. See [Launcher Scripts](getting-started/launchers).\n",Ce=`---
title: Performance & GPU Tuning
summary: A few levers make local rendering faster and steadier.
---

> At a glance
> - GPU and memory.
> - Parallel segment rendering.
> - Speed estimates that tune themselves.

## GPU and memory

**An NVIDIA GPU with CUDA makes XTTS much faster** (on a Mac, Apple Silicon). Each XTTS worker needs a good chunk of memory, which is what limits parallel rendering.

## Parallel rendering

**Parallel rendering** in Settings, and **Concurrent Renders** per engine, set how many segments render at once. Studio shows a comfortable number and a most, based on free memory, and won't save a number above the most. *Use automatic* lets Studio choose.

## Estimates

**Studio measures each engine's speed** to keep time estimates honest, and you can reset that calibration on the Engines page. Declare an honest resource profile in a plugin's manifest so scheduling can plan around it.
`,je=`---
title: Maintenance Scripts
summary: A few scripts help with stats, recovery and development.
---

> At a glance
> - Backfill stats.
> - Recover books from disk.
> - Hooks, dev helper and checks.

## Data

- **\`backfill_stats.py\`:** recompute stats and durations.
- **\`recover_projects_from_disk.py\`:** rebuild book records from the files on disk.
- **\`repair_voice_engine_drift.py\`:** fix voices whose engine setting drifted.

## Development

- **\`install_hooks.sh\`** and **\`dev.sh\`** for local development.
- **\`validate_plugin_manifests.py\`** checks plugin manifests the same way the loader does.

See [Testing & Verification](contributing/testing-verification).
`,Re=`---
title: Storage Layout
summary: Everything Studio writes has a place. Here's the map.
---

> At a glance
> - One folder per book, one per chapter.
> - Voices, plugins and plugin data have their own roots.
> - Temporary files and trash are kept apart.

## A book

\`\`\`
projects/<id>/
  chapters/<chapter-id>/   # text and audio for one chapter
  m4b/                     # assembled audiobooks
  cover/   backups/   trash/
\`\`\`

## Shared folders

\`\`\`
voices/        # voices, variants, samples
tts_engines/   # installed engine plugins
plugin_data/   # engine settings and data Studio keeps for plugins
transient/     # short-lived files (cleaned after a week)
trash/  logs/
\`\`\`

See [State: state.json + SQLite](architecture/state).
`,Le=`---
title: The XTTS Environment
summary: XTTS lives in its own Python environment. Now and then you'll update or rebuild it.
---

> At a glance
> - \`~/xtts-env\` by default.
> - The launcher keeps it current.
> - Rebuild it if its packages go bad.

## What lives there

**XTTS and its heavy packages**, kept apart from the app. See [The Two Environments](getting-started/environments).

## Updating and rebuilding

**The launcher updates it when the packages Studio needs change**, with versions capped at the ones tested together. If it gets into a bad state, delete the folder and run the launcher to rebuild it without touching the app.
`,We=`---
title: Feature Highlights
summary: A quick tour. Each item has its own page later in the handbook.
---

> At a glance
> - Voices, variants and cloning in a real library.
> - A chapter workspace built for fixing one line at a time.
> - A queue with live progress that recovers after a restart.
> - Plugins and an outside API.

## Voices

**Build a voice once and use it everywhere.** Clone voices from samples or recordings, keep variants for different moods, tag them, and roll back a rebuild with version history. Cloud engines add their own ready-made voices. See [Voices](concepts/voices) and the [Voice Lab](user-guide/voice-lab).

## The chapter workspace

**Write, Cast, Revise, Listen.** Paint voices onto words or paragraphs, split or re-render one line, follow along as it plays, and read the chapter as a play script in Stage view. See [Chapter Workspace](user-guide/chapter-editor).

## Queue and recovery

**Long jobs keep going.** Rendering and assembly run through a queue with live progress and time estimates. After a restart, a chapter picks up where it stopped and keeps the lines already done.

## Undo

**Most deletes can be undone.** A deleted chapter, character, voice, backup or queue row disappears at once, and an Undo brings it back.

## Assembly

**End up with a real audiobook.** Join finished chapters into an **M4B** with chapter titles, author and cover.

## Extending it

- **Plugin SDK:** wrap a speech engine in a small contract and share it.
- **Gateway API:** use Studio as a local text-to-speech backend for your own scripts.

## Where next

Ready to install? Go to [Getting Started](getting-started/requirements). Want the ideas first? Start with [Core Concepts](concepts/content-hierarchy).
`,qe=`---
title: Local-First & Privacy
summary: Your manuscript, voice samples and finished audio stay on your computer. Studio sends them to an outside service only if you use a cloud engine or publish a voice to Hugging Face.
---

> At a glance
> - The **default engine is local**: text and audio stay on your computer.
> - Cloud engines are **optional installs** and need your own API key.
> - Other devices on your network can open Studio and look, unless you limit it to this computer.
> - No account, and no usage cost to run locally.

## What stays local

**Everything, by default.** With the local engine, your chapters, the samples you upload and every rendered file are processed and stored on your own machine. Once setup is done, you can work offline.

## What a cloud engine sends

**Only the text it reads, and any reference audio it needs.** No cloud engine comes with Studio. If you install one and give it an API key, the text for each line it renders, plus any reference audio that voice uses, goes to that provider.

> Heads up
> Using a cloud engine means some data leaves your computer. Check the provider's terms before you use it.

The [Cloud Engines](engines/voxtral) page covers each one.

## Publishing a voice

**Publishing a voice to Hugging Face uploads its sample audio and details.** It only happens when you choose it for that voice, after Studio has shown you every file, where it is going, and whether the repo is public or private.

## No silent fallback

**Studio won't quietly send your work somewhere else.** Each voice belongs to one engine. If that engine isn't ready, Studio tells you; it doesn't switch to a cloud service behind your back.

## Your files, your cost

- **You own your files:** books, voices and audio are folders you can back up, move or delete.
- **No meter locally:** the local engine has no per-word or per-minute charge.
- **No account** to install and use the local workflow.

## Other devices on your network

**Phones and other computers can look, but not change, until you allow it.** Changes from another device need **LAN Access** turned on, and only the computer running Studio can turn it on. See [Headless & LAN Exposure](operations/headless-lan).
`,Ve=`---
title: Studio 2.0 at a Glance
summary: Studio 2.0 is built around a few big pieces: a supervised **TTS Server** that hosts the voice engines, an **orchestrator** that runs the queue, and engines and voices you can install and share.
---

> At a glance
> - A **managed TTS Server** runs engines in their own process.
> - A **task orchestrator** schedules, cancels and recovers work.
> - An **engine registry** and **VoiceBridge** keep voices separate from engines.
> - Engines install from the Engines page; voices share through Hugging Face.

## A managed TTS Server

**Engines don't run inside the app.** A separate TTS Server process hosts them and manages GPU memory. Studio watches it and restarts it if it stops answering, so an engine can crash without taking your book or your queue with it.

## A task orchestrator

**Work is scheduled, not improvised.** The orchestrator queues jobs, tracks progress in one place, and picks up after a restart. Whether a line is done is decided by validated audio, not by whether a file happens to exist.

## Engine registry and VoiceBridge

**One route leads to every engine.** The registry knows which engines are installed and what they can do; the VoiceBridge is the only path from a request to an engine. A voice's identity is kept apart from any engine's files, so voices are portable.

## Installable engines and shareable voices

**XTTS comes with Studio.** Six cloud engines, including ElevenLabs and Voxtral, install from the Engines page, and a community engine installs from a GitHub link or a zip. Voices export as bundles, and the Voices page can find and import voices on Hugging Face.

## The chapter workspace

**Each chapter has four modes:** Write, Cast, Revise and Listen, plus a Stage view that reads like a play script. See [Chapter Workspace](user-guide/chapter-editor).
`,De=`---
title: Who It's For & Use Cases
summary: Audiobook Studio is for anyone making long-form spoken audio on their own computer: indie authors, narrators, hobbyists, and developers who want to build on it.
---

> At a glance
> - Built for **whole books**, not one-off clips.
> - Fixing a line costs nothing to re-render.
> - Gives every character in a conversation their own voice.
> - Doubles as a local **TTS backend** for your own scripts.

## Who it's for

- **Indie authors and self-publishers:** make an audiobook of your own book at home, with no studio time or per-word fees.
- **Narrators and voice artists:** build and reuse voices, and keep the audio on your own machine.
- **Hobbyists and listeners:** turn fan fiction, web serials, notes or documents into audio.
- **Developers:** call the gateway API, write engine plugins, publish voices.

## What it's built for

### A whole book

**The long haul is the point.** Chapters, characters, a queue that survives restarts, and assembly into a finished file.

### Fixing without a meter running

**Revising is free on the local engine.** Re-render a clumsy line as often as you like. Change the text, render that line, move on.

### Conversations

**Every character can sound like themselves.** See [Characters & Narrators](concepts/characters-narrators).

### A local speech engine

**Your own tools can use it too.** The gateway API lets scripts and apps make speech through the engines you've installed. See [TTS Gateway API](api/overview).

## When it might not fit

For one short clip with no editing, a simpler tool is quicker. Studio earns its keep when there's a *book's worth* of work to manage.
`,Be=`---
title: What Is Audiobook Studio
summary: Audiobook Studio turns a manuscript into a finished, multi-voice audiobook on your own computer. You cast the voices, fix the lines that come out wrong, and export a real audiobook file.
---

> At a glance
> - It runs on **your computer**; your text and audio stay there unless you choose a cloud engine.
> - You direct the reading line by line, not in one take.
> - The default engine is **local**: no account and no per-word cost.
> - The finish line is a chaptered **M4B** audiobook.

## More than a "read it aloud" button

**Most text-to-speech tools give you one voice and one pass.** A book needs more: a narrator, a cast of characters, lines that need a second take, names the engine keeps mangling, and a finished file at the end. Studio is built for that.

Give the narrator one voice and each character another, re-render only the lines you change, and listen back as you go. The narrator never gets tired, and the twentieth take costs the same as the first.

## What it does

- **Multi-voice narration:** a voice for the narrator and one for every character.
- **Voice cloning and a library:** build voices from samples or recordings, tag them, and share them as bundles.
- **Line-by-line repair:** edit or split a line and re-render just that line.
- **Assembly:** join finished chapters into one audiobook with chapter markers and a cover.

## Local first

**Your manuscript, samples and audio stay on your machine.** The default engine runs locally, so you can narrate a whole book with no account and no usage meter. Cloud engines are optional installs, and you choose when to use one.

> Tip
> Want everything offline? Stay on the local engine. Once it's set up, it needs no network.

## How the pieces fit

1. **Book and chapters:** your text, split into chapters.
2. **Voices and casting:** a voice for the narrator and each character.
3. **Rendering:** a managed engine server turns each line into audio.
4. **Assembly:** the chapters become one audiobook file.

Rendering runs in a separate, supervised **TTS Server** with installable engines. See [Studio 2.0 at a Glance](overview/studio-2-at-a-glance).
`,Ne=`---
title: Anatomy of a Plugin
summary: A plugin is a small folder (often its own repo) with a predictable layout.
---

> At a glance
> - \`manifest.json\` and the engine class.
> - \`settings_schema.json\` for the settings form.
> - \`requirements.txt\` for dependencies.
> - \`tests/\` travels with the plugin.

## Layout

\`\`\`
tts_<engine_id>/
  manifest.json        # identity, versions, capabilities, behavior
  interface.py         # the StudioTTSEngine implementation
  settings_schema.json # JSON Schema for the settings form
  requirements.txt     # runtime dependencies
  README.md            # what it is and how to set it up
  tests/               # plugin tests and fixtures
\`\`\`

## Why self-contained

**Everything an engine needs lives in its folder**, so it can live in its own GitHub repo and install from there. Voxtral and ElevenLabs work this way. See [Using the Template](plugin-sdk/template) to start one.

> Note
> Model weights aren't committed. They download the first time they're needed, which keeps the repo small.
`,Ue=`---
title: Behavior Metadata
summary: Instead of Studio special-casing each engine, engines describe their behavior as data. Studio reads it and adapts.
---

> At a glance
> - Chunk limit and split target.
> - Progress parsed from a declared pattern.
> - Features, text cleanup and per-voice settings.
> - Settings forms drawn from JSON Schema.

## Text chunks

**\`text_chunk_limit\` and \`text_split_target\`** tell Studio how long a segment may be for this engine. XTTS declares 500 and 450.

## Progress

**A \`progress_pattern\` turns engine output into progress.** Timing markers tell Studio when the model starts loading and when speech actually starts, so estimates don't count load time.

## Features and cleanup

**\`features\` lists what the engine supports** (segment rendering, voice cloning, stock voices and so on), and \`sanitize_categories\` picks which text cleanups apply.

## Settings

**The settings form is drawn from \`settings_schema.json\`**. A property marked \`secret\` is masked everywhere Studio shows it. The schema can add help links with \`x-ui.links\`. See [manifest.json Reference](plugin-sdk/manifest).
`,Me=`---
title: Compatibility & Versioning
summary: Studio checks a plugin's versions and method signatures when it loads, so an incompatible plugin fails early with a clear reason instead of halfway through a chapter.
---

> At a glance
> - \`min_studio\` against this Studio's version.
> - \`sdk_version\`: same major, minor no newer than installed.
> - Contract versions must match.
> - Required method signatures are checked.

## What's checked

- **\`min_studio\`:** a plugin that needs a newer Studio is refused; the engine card names both versions.
- **\`sdk_version\`:** the major must match the installed SDK; the minor must be the same or older.
- **Contract versions** (\`studio_tts_manifest\`, \`contract_version\`, \`settings_schema_version\`, \`event_envelope_version\`) must be a version Studio knows.
- **Methods:** the five required methods (and any optional ones the plugin overrides) must have the expected signatures.

## When

**At load, and before install.** A zip or GitHub install is checked the same way before anything is unpacked into place.
`,He=`---
title: Studio Dev Mode Preview
summary: A plugin can show a dev panel on its engine card, so you can see and drive it inside Studio while you build it.
---

> At a glance
> - Turn it on in the plugin's manifest.
> - Its engine card gains a dev panel.
> - Run the plugin's scenario fixtures.

## Turning it on

**Put \`"dev": {"enabled": true}\` in the plugin's \`manifest.json\`** and refresh the Engines page. Turn it off before you share the plugin.

Developer mode in Settings > General is separate: it shows the Developer tab and debug copy buttons.

## The dev panel

**On the Engines page, an engine card shows a dev console** that lists the plugin's scenarios and runs them, so you can check behavior without a full render.
`,Fe="---\ntitle: Engine Contract & Hooks\nsummary: An engine implements a small, published contract: five required methods and a few optional ones.\n---\n\n> At a glance\n> - `info / check_env / check_request / synthesize / settings_schema`.\n> - Optional: `preview`, `check_output`, `shutdown`.\n> - Signatures are checked when the plugin loads.\n\n## The five required methods\n\n```\nclass MyEngine(StudioTTSEngine):\n    def info(self): ...             # metadata for the registry\n    def check_env(self): ...        # can this engine run here?\n    def check_request(self, req): ...  # check a request before running it\n    def synthesize(self, req): ...  # write audio to req.output_path\n    def settings_schema(self): ...  # JSON Schema for the settings form\n```\n\n## Optional overrides\n\n- `preview(req)`: a quick preview (defaults to `synthesize`).\n- `check_output(req, result)`: reject bad audio with a reason (defaults to accepting it).\n- `shutdown()`: clean up on unload (defaults to doing nothing).\n\nAn engine with ready-made voices declares the `stock_voices` feature and lists them with `list_voices(settings)`.\n\nAn engine that can tell how much of an account's allowance is spent declares the `account_usage` feature and returns an `AccountUsage` from `account_usage(settings)` (SDK 1.8). It is drawn as a bar; set `period_starts_at` (SDK 1.9) only when your service states how long the period is, and today is marked on it. When the allowance is gone, put an `AllowanceExhaustedError` in `TTSResult.exception` so Studio says so in plain words.\n\n## Rules\n\n**Engines run in the TTS Server, not the app.** Don't import app modules, start background threads at import, or write outside the plugin's folders and the output path. Voice building goes through the same contract.\n",Ge=`---
title: Installing Engines
summary: Engines install from the Engines page in three ways. Each shows you what you're installing before any code runs.
screen: /engines
---

> At a glance
> - **Available to add:** official engines with *Get*, pinned.
> - **Install from GitHub:** paste a repo link.
> - **Import plugin file** (in the *...* menu) for a zip, offline or private.
> - Refresh picks up changes without stopping a render.

## Available to add

**Official engines install at the exact commit the project has checked.** Press *Get*. Engines you already have are listed with your installed engines instead.

## Install from GitHub

**Paste a \`https://github.com/<owner>/<repo>\` link.** Studio accepts only plain github.com repository links, clones the repo into a staging folder, refuses it if it contains symlinks, and validates the manifest. A community plugin isn't reviewed and installs the latest code. Pasting an official engine's link still installs its pinned commit.

## Import a zip

**Choose *Import plugin file* from the *...* menu and pick a plugin zip.** Names are checked before anything is unpacked, and the manifest is validated the same way.

## The confirmation

**Before install, the *Trust this plugin?* dialog shows the engine's name, version, source and every dependency.** A GitHub install is marked Official or Community. Dependencies that download from a web address are marked REMOTE. Nothing is installed until you press *Install Plugin*.

> Heads up
> Plugins aren't sandboxed. They run with Studio's access to your files and network. Only install plugins from sources you trust.

## Refresh and uninstall

**Refresh plugins** (in the *...* menu) loads new plugins and drops deleted ones; engines that stay installed keep running. **Uninstall** removes an engine and its test result; voices assigned to it keep their settings.
`,Xe="---\ntitle: manifest.json Reference\nsummary: The manifest is the engine's contract with Studio. It is read and validated before any of the plugin's code runs.\n---\n\n> At a glance\n> - Identity: `engine_id`, `display_name`, `version`, `entry_class`.\n> - Version gates: `min_studio`, `sdk_version` and the contract versions.\n> - Capabilities, languages and resources.\n> - A `behavior` block that drives Studio's handling.\n\n## Core fields\n\n| Field | Purpose |\n|---|---|\n| `engine_id` | Stable id; the folder is `tts_<engine_id>`. |\n| `display_name` | The name shown in Studio. |\n| `version` | The plugin's own version. |\n| `entry_class` | Where the engine class lives, such as `interface:MyEngine`. |\n| `min_studio` | The oldest Studio it runs on. A newer requirement is refused with a clear message. |\n| `studio_tts_manifest`, `contract_version`, `sdk_version`, `settings_schema_version`, `event_envelope_version` | The versions of each contract it was written against, checked at load. |\n| `capabilities` | Must include `synthesis`; may add `preview`, `voice_cloning`. |\n| `languages` | Languages it speaks. |\n| `resource` | `gpu`, `vram_mb`, `cpu_heavy`, for scheduling. |\n| `local`, `cloud`, `network` | Whether it runs locally and whether it calls out. |\n\n## Behavior block\n\n**`behavior` holds what Studio would otherwise special-case:** `text_chunk_limit` and `text_split_target`, a `progress_pattern`, `features` (such as `stock_voices`), `sanitize_categories` and more. See [Behavior Metadata](plugin-sdk/behavior-metadata).\n\n## Optional blocks\n\n**`distribution`** names the plugin's repository. **`dependency_check`** set to `external` tells Studio the engine manages its own environment, as XTTS does.\n",ze=`---
title: Plugin Architecture
summary: Every engine is a plugin. Plugins run inside the managed TTS Server behind one small contract, so Studio never needs to know an engine's insides.
---

> At a glance
> - An engine is a folder under \`tts_engines/\`.
> - It runs in the **TTS Server**, apart from the app.
> - What it can do is **declared** in its manifest.
> - The built-in engine uses the same path as everyone else's.

## Folders and discovery

**An engine is a self-contained folder** named \`tts_<engine_id>\`. The TTS Server scans \`tts_engines/\` at startup, validates each manifest, and registers what passes. Plugins install as folders only; pip entry points aren't read.

## Who owns what

**Studio owns storage and scheduling; the plugin owns making speech.** A plugin doesn't import Studio's code or write outside its own folder, its plugin-data folder, and the output path it's given. It reaches Studio through a context object instead. See [Plugin Context Contract](plugin-sdk/plugin-context).

## Declared, not special-cased

**What an engine can do comes from its manifest:** chunk limits, progress patterns, features, resources and settings. Adding an engine never means adding engine-specific branches to Studio. See [manifest.json Reference](plugin-sdk/manifest) and [Engine Contract & Hooks](plugin-sdk/engine-contract).
`,Ke=`---
title: Plugin Context Contract
summary: A plugin gets what it needs from Studio through a context object, never by importing Studio's internals.
---

> At a glance
> - Plugin code imports \`studio_plugin_sdk\`, not \`app\`.
> - The context offers progress, voice, settings and bridge helpers.
> - Storage stays Studio's job.

## Why

**An engine that doesn't import Studio can live in its own repo** and be tested on its own. Shipped plugins have no \`app.*\` imports, and a check in CI keeps it that way.

## What the context offers

- Progress and queue updates (job progress, segment started and saved).
- Voice lookups (a profile's samples, folder and settings).
- Chapter segments and chunk groups.
- A read of the plugin's own settings, the book's lexicon, and the plugin's own data folder.
- A way to render through the VoiceBridge.
- A cancel check.

The SDK also ships a **fake context**, so handlers can be tested without Studio. See [Testing Your Plugin](plugin-sdk/testing).
`,Qe=`---
title: Standalone Engine Repos
summary: An engine can live in its own repository and install into Studio from there. The official cloud engines do.
---

> At a glance
> - Voxtral and ElevenLabs live in their own repos.
> - Official installs are pinned to a checked commit.
> - The same folder works in Studio and in its own tests.

## Official engines

**Voxtral and ElevenLabs live in their own \`senigami/studio-tts-*\` repositories.** Studio's official registry names each one and pins the exact commit the project has checked, and CI checks those pins.

## Your own

**Put your engine folder in its own repo** and anyone can install it from the Engines page by pasting the link. It installs as a community plugin, at the latest code.

> Note
> Step by step, including the manifest, \`built_in\` and how a registry pin works: \`docs/plugin-sdk/publishing-a-plugin.md\`.
`,Ye=`---
title: Submission Guidelines
summary: Sharing an engine? Here's the bar it should clear.
---

> At a glance
> - Safe: stays in its lane and says what it sends.
> - Stable and honest about resources.
> - Self-contained and licensed.

## Safety

**Engines run code, so safety comes first.** No app imports, no writes outside the allowed folders, and a clear note of any network use.

## Stability

**It should work reliably and not hog the machine.** Declare an honest resource profile so scheduling can plan around it.

## Self-contained and licensed

**Everything in the repo, with a clear licence.** Tests included, weights downloaded on first use, licence named in the manifest.

> Note
> Full guidelines: \`docs/plugin-sdk/plugin-submission-guidelines.md\`.
`,$e="---\ntitle: Using the Template\nsummary: Don't start from a blank page. Copy the template and fill in the gaps.\n---\n\n> At a glance\n> - Copy the engine template.\n> - Edit the manifest and settings schema.\n> - Implement the five methods and run the contract test.\n\n## Steps\n\n1. Copy the template (`docs/plugin-sdk/plugin-template/`, or `design-docs/specs/engine-bundle-template/`) into a `tts_<id>` folder.\n2. Edit `manifest.json`: id, entry class, versions, capabilities, behavior.\n3. Describe options in `settings_schema.json` and dependencies in `requirements.txt`.\n4. Implement `info`, `check_env`, `check_request`, `synthesize` and `settings_schema`.\n5. Run the contract test, then put the folder in its own repo to share it.\n\nSee [Engine Contract & Hooks](plugin-sdk/engine-contract) and [Testing Your Plugin](plugin-sdk/testing).\n",Ze=`---
title: Testing Your Plugin
summary: Tests travel with the plugin, so an engine proves itself wherever it lives.
---

> At a glance
> - Tests live in the plugin's \`tests/\` folder.
> - A contract test checks the required methods.
> - A fake context stands in for Studio.

## Plugin tests

**Keep tests in the plugin folder.** pytest picks them up with the app's tests, so the engine is checked in place.

## The contract test

**A contract test confirms the engine has the required methods** and behaves as the contract says. It's the quickest way to catch a broken plugin.

## Without Studio

**The SDK's fake context** lets you test handlers that report progress or look up voices, without running Studio.
`,Je=`---
title: File Formats
summary: What goes in and what comes out, on one page.
---

> At a glance
> - Text in: .docx, .txt, .md, or pasted.
> - Samples in: WAV.
> - Out: WAV chapters, MP3 previews, M4B audiobooks.

| What | Formats |
|---|---|
| Chapter text in | \`.docx\`, \`.txt\` (UTF-8), \`.md\`, or pasted text |
| Voice samples in | \`.wav\` |
| Chapter audio | WAV |
| Voice previews | MP3 |
| Voice bundles | ZIP, with an MP3 preview |
| Finished audiobook | \`.m4b\` (AAC, mono, 64 kbps) |
| Book backup | ZIP |

Word files come in as plain paragraphs, and Markdown marks such as \`#\` and \`**\` are dropped so they aren't read aloud. See [Audio Guidance & Formats](user-guide/audio-formats).
`,en=`---
title: Glossary
summary: Short definitions for the words you'll meet in Studio.
---

> At a glance
> - Content: book, chapter, segment.
> - Voices: voice, variant, sample, engine.
> - Work: task, job, artifact.

## Content

- **Book** (or project): one audiobook and its settings.
- **Chapter:** a piece of text you render and assemble.
- **Segment:** one sentence or short passage, the unit Studio renders and you re-render.
- **Narrator:** the voice for every line no character claims.
- **Character:** a speaker with its own voice. A temp character belongs to one chapter.
- **Pronunciation:** a book's list of pronunciation fixes.

## Voices

- **Voice:** an identity you cast.
- **Variant:** one performance of a voice, with its own engine.
- **Sample:** audio a cloned variant is built from.
- **Engine:** the plugin that turns text into speech.
- **Bundle:** a portable ZIP file for sharing a voice.

## Chapter workspace

- **Write, Cast, Revise, Listen:** the four modes of a chapter.
- **Stage view:** the chapter as a play script.
- **Bake:** joining a chapter's segments into one WAV.

## Work

- **Task:** a piece of work the orchestrator schedules.
- **Job:** a task in the queue.
- **Artifact:** validated output, with its details, that decides whether work is done.
- **Assembly:** building the final M4B.
`,nn=`---
title: UI Cheat Sheet
summary: Where things live, and the keys that save you a click.
---

> At a glance
> - The left rail.
> - The book tabs and chapter modes.
> - Keyboard shortcuts.

## The left rail

| Group | Pages |
|---|---|
| Studio | Library, Voices, Queue |
| Recent books | The books you opened last |
| Settings | General, Engines, Outside apps, About, Help |

## Inside a book

- **Tabs:** Book, Contents, Cast, Pronunciation, Publish. Backups is in the More menu.
- **Chapter modes:** Write, Cast, Revise, Listen, plus Stage view.

## Keys

| Key | Does |
|---|---|
| V | Cast mode |
| R | Listen mode |
| E | Revise mode |
| W | Write mode |
| Escape | Close the top dialog (focus returns to the button that opened it) |
| Option+Up / Option+Down | Move the focused queue row |
| Option+Q (Alt+Q) | Open or close the queue panel |

> Note
> For steps, start with the [5-Minute Workflow Tour](getting-started/quick-tour).
`,tn=`---
title: Publish & Export
summary: Publish is the finish line: turn your rendered chapters into one audiobook file.
screen: book/publish
---

![Publish the audiobook](scene:publish)

> At a glance
> - Pick the rendered chapters to include.
> - Assemble one M4B with chapters, details and cover.
> - Download, or delete with Undo.

## Assembling

**Pick which rendered chapters to include, then assemble.** Studio encodes each chapter once and joins them into an **M4B** with chapter titles, the book's details and its cover. Encodes are kept, so assembling again after a small fix is quick.

## Past assemblies

**Each assembly is listed with its date, length and size.** Download it, or delete it (with Undo).

## Cancelling and failures

**Cancelling stops the encoder and cleans up** the unfinished file. A book appears in the list only when it's complete, and a failed build says why.
`,sn=`---
title: Audio Guidance & Formats
summary: What goes in, what comes out, and a few habits that keep the audio clean.
---

> At a glance
> - Chapters render as WAV; previews are MP3; books are M4B.
> - XTTS takes up to 500 characters per segment.
> - Pause marks and punctuation-only lines.

## Formats

**Chapters render as WAV, voice previews are saved as MP3, and finished books are M4B** (AAC, mono, 64 kbps). MP3 is only made when you ask for it. See [File Formats](reference/file-formats).

## Long sentences

**XTTS takes up to 500 characters per segment.** Longer sentences are split at natural breaks. If one comes out garbled or cut off, split it in Revise or add a full stop.

## Pauses

**A \`;\` at the start or end of a line adds a short pause** with XTTS. In the middle of a sentence it pauses only when each side has at least three words. A line that is only punctuation becomes about 0.65 seconds of silence.

## Samples

Voice samples are WAV files. See [Voice Cloning Quality](engines/voice-quality).
`,an=`---
title: Backups
summary: A backup is a ZIP snapshot of a book, for safekeeping or moving it elsewhere.
screen: book/backups
---

> At a glance
> - Save a backup with an optional comment.
> - Include the rendered chapter audio, or not.
> - Download, edit the comment, or delete with Undo.

## Saving a backup

**Save a snapshot with an optional comment** so you remember why. *Include audio* (on by default) adds the rendered chapter audio, but not the segment files. Large backups are written straight to disk, and titles in any alphabet work.

## Managing backups

**Each saved backup can be downloaded, have its comment edited, or be deleted** (with Undo). See [Backups & Recovery](operations/backups-recovery) for the bigger picture.
`,on=`---
title: Chapter Workspace
summary: The chapter workspace is where a chapter comes together. Four modes share one toolbar, and each chapter remembers the one you used last.
screen: chapter
---

![Cast a chapter](scene:cast-chapter)

> At a glance
> - Write, Cast, Revise, Listen (keys W, V, E, R).
> - Stage view reads the chapter as a play script.
> - Autosave that never overwrites newer text.
> - Failed lines say what broke and what to do.

## The four modes

| Mode | What it does |
|---|---|
| **Write** (W) | Edit the chapter's text, and hear the paragraph you are in with **Play**. |
| **Cast** (V) | Pick a voice and paint it onto words, sentences or paragraphs. Add stage directions and performance cues. |
| **Revise** (E) | Fix one line: edit it, hear it with **Play** (or Option+Space), split it in two, or render it again. The rest keeps its audio. |
| **Listen** (R) | Play the chapter and follow along in the text. Add notes and session pins, and change the speed. |

## Text width

**Drag the Text width slider to make the text as wide as you like.** The button is in the toolbar, next to the More menu. 0% is a narrow column like a printed page, and 100% uses all the space. Studio remembers it for every book and mode. The button is dimmed when the window has no room for wider text.

## Playing one line

**In Revise every line has a Play button, and in Write it sits beside the paragraph your cursor is in or you point at** (Option+Space does the same). A line with audio plays at once. A changed or missing one is saved and rendered first, then played. Press again to stop. A cloud voice uses credits for each line it renders this way.

## Stage view

**The chapter as a play script:** speaker names in capitals, variant names when a line isn't using the default, and stage directions in parentheses. It opens with a list of the chapter's voices, each with a play button.

## Saving

**The editor saves 1.5 seconds after you stop typing**, and again when you leave the chapter or close the tab. If the chapter changed in another tab or window, it keeps what you typed, tells you, and offers *Load server copy* instead of overwriting either version.

## Editing a rendered chapter

![Listen and fix a line](scene:fix-line)

**Write opens ready to type.** Press *Commit changes* when you are done. **Before your changes apply, a preview lists what they affect:** lines that lose their voice (and which character they had) and lines that need a new render. *Commit and Queue* saves and queues only those lines; *Commit Only* saves without rendering. Pressing Play on a changed paragraph shows this preview only when a voice would be lost.

## When lines fail

**The workspace says how many lines failed and why** (timed out, engine unavailable, the voice can't read the text) and offers the next step: retry only those lines, open the engine's settings, or switch voice. *Show failed lines* lists them, even after a reload.

## Pauses

A \`;\` at the start or end of a line adds a short pause with XTTS (about 0.4 seconds each), so a title ending in \`;;\` gets a breath after it. A line that is only punctuation becomes a short silence instead of going to the engine.
`,rn=`---
title: Contents
summary: Contents is the book's table of contents, and the place to add chapters.
screen: book/contents
---

![Bring in a manuscript](scene:import-manuscript)

> At a glance
> - New chapter: start blank, upload or paste.
> - Drop several .docx, .txt or .md files at once.
> - Click anywhere on a chapter to open it.

## Adding chapters

- **New chapter** suggests the next chapter number and offers *Start blank* (opens in Write), *Upload* or *Paste*.
- **Add chapters from files:** drop several \`.docx\`, \`.txt\` or \`.md\` files on the sheet or the import bar. Each gets a row marked Ready, Reading or Not supported, and one button adds them all. Other file types are skipped with "Use .docx, .txt or .md".

## The chapter list

**Click anywhere on a row to open the chapter.** Each row shows the title, its word count and, once rendered, its length.

- **Rendered:** the audio matches the text.
- **Changed:** the text or a voice changed since the render.
- **Error:** the last render failed.
- **Not rendered:** there is no finished chapter audio yet.

While a chapter renders, a progress bar takes the place of its status. When every chapter is rendered, **Book ready** at the top opens Publish.

## Reorder and manage

**Drag a chapter's row into order;** the order carries through to assembly. Each chapter's menu can rename it, render it, export a video sample, download its audio, reset its audio, or delete it (with Undo). Word, character and length counts update as you edit.
`,dn=`---
title: Cast
summary: The Cast tab is the book's call sheet: who speaks, in which voice, and how much.
screen: book/cast
---

![Choose the narrator and characters](scene:choose-voices)

> At a glance
> - The narrator first, then a row per character.
> - Each row: voice, lines, words, chapters, and where its voice comes from.
> - Suggest voices from your library.

## The rows

**The narrator is always the first row.** Every character follows, showing its voice, how many lines and words it has, the chapters it speaks in, and a label:

- **Own voice:** the character has its own voice.
- **Inherited:** it uses the narrator's voice.
- **Temp:** a temporary character made for one chapter.

## Changing a voice

**Click a row to change its voice.** The picker lists the voices your cast already uses first, then your library. Long libraries show 20 voices and a *Show all voices* row, and every voice has a play button.

## The row menu

**Rename, Suggest voices and Delete.** Deleting a character hides it at once with an Undo.

## Suggest voices

**Studio ranks your library against the character**, using voice tags, and gives a reason for each pick. You choose; it never assigns a voice by itself. Tagged voices get better suggestions. See [Characters & Narrators](concepts/characters-narrators).
`,ln=`---
title: Queue & Activity
summary: The queue is mission control for background work: what's running, what's next, and how long it'll take.
screen: /queue
---

![Pause, cancel and reorder](scene:queue-control)

> At a glance
> - The queue panel from any page, and the full Queue page.
> - Live progress and time estimates.
> - Reorder, pause, cancel, remove with Undo.
> - Recovers after a restart.

## Where to look

**Queue in the sidebar opens a panel** over any page: what's processing now, what's up next, and recent history. Option+Q (Alt+Q on Windows) does the same. *Show all* in the panel opens the full Queue page.

## What rows say

- **Queued** and **Waiting to start** (held until the queue resumes or the voice server is ready).
- **Running**, with progress and a time estimate.
- **Needs attention** on the full page lists chapters with a failed render or line; a row opens the chapter.
- **Done** in green, **Failed** in red with the reason, **Cancelled** in grey with where it stopped ("Stopped at 12 of 40 segments").

## Controls

- Drag rows to reorder, or focus one and press Option+Up or Option+Down.
- Pause keeps every waiting chapter; Resume starts them again.
- Cancel a job, or remove a row (with Undo).
- Retry failed lines from the running job, or from the chapter afterwards.
- Clear completed jobs or the whole history.

## Progress

**Progress comes from one service**, so every screen agrees. Bars move smoothly between updates, and the clock starts when the engine starts speaking, not while it loads. See [Progress Services](architecture/progress).

## After a restart

**A chapter that was rendering picks up again** and keeps the lines already done. If the queue was paused, chapters stay parked until you resume.
`,cn=`---
title: Library
summary: The Library is home base: every book lives here.
screen: /library
---

![Add a book and chapters](scene:add-book)

> At a glance
> - Every book, as cards or a list.
> - Create a book with title, author, series and cover.
> - Open, see details, or delete with Undo.

## Browsing

**Books show as cards or as a list.** Sort by last updated, date created, series or title.

## Creating a book

**Press *New book* and give it a title, an author, a series if it has one, and a cover.** These become the audiobook's details when you assemble it. The Series field suggests series you already have, and the next number in each, so you don't have to remember how you spelled book three.

## Opening, details, deleting

**Open a book to reach its tabs** ([Book Tabs](user-guide/project-workspace)). *Book details* opens the book's Book tab. Deleting a book hides it at once and shows an Undo.

## An empty library

A new library shows a three-step checklist: pick a voice, add a manuscript, render your first chapter.
`,hn=`---
title: Book Tabs
summary: Open a book and you get five tabs, with Backups in the More menu. Each one owns a part of the book, and the book reopens on the one you used last.
screen: book/book
---

> At a glance
> - Book, Contents, Cast, Pronunciation, Publish. Backups is in the More menu.
> - Each tab has its own address: \`/book/<id>/<tab>\`.
> - The sidebar keeps the books you opened last under Recent books.

## The tabs

| Tab | What it's for |
|---|---|
| **Book** | Title, author, series, description, cover, and Continue listening. |
| **[Contents](user-guide/chapters-tab)** | Add, import, reorder and open chapters. |
| **[Cast](user-guide/characters-tab)** | The narrator and characters, with their voices. |
| **Pronunciation** | How this book's tricky words should be said. |
| **[Publish](user-guide/assemblies-tab)** | Assemble and download the audiobook. |
| **[Backups](user-guide/backups-tab)** | In the More menu: ZIP snapshots of the book. |

## Book

**Edit the book's details and cover here.** They travel into the finished audiobook. *Continue listening* picks up where you left off.

## Pronunciation

![Teach a pronunciation](scene:pronunciation)

**Teach the book how to say its words.** If the narrator keeps calling your heroine the wrong name, add it here once and every chapter gets it right.

## Old links

Old \`/project/<id>\` and \`/chapter/<id>\` links still open the matching tab or chapter.
`,un=`---
title: Settings: General, Engines, Outside apps, About
summary: Studio keeps its controls in the Settings group at the bottom of the sidebar, laid out like System Settings on a Mac: General for the app, Engines for voice engines, Outside apps for the outside API, and About.
screen: /settings
---

> At a glance
> - General: theme, defaults, rendering, LAN access, developer mode.
> - Engines: turn engines on, add, configure, verify and test.
> - Outside apps: turn on the outside API and manage its key.

## General

- **Theme:** System, Light or Dark. This is the only place to change it.
- **Default engine** and **Default voice:** the last stop when Studio picks a voice.
- **Stability mode:** a more careful text cleanup before rendering.
- **Parallel rendering:** how many segments render at once, with a comfortable number and a most Studio allows, based on free memory. *Use automatic* hands the choice back to Studio.
- **LAN access:** lets other devices on your network make changes. Only the computer running Studio can turn it on.
- **Hugging Face token:** for publishing voices. It is kept on your computer, as plain text in \`state.json\` in Studio's data folder.
- **Developer mode:** adds the Developer pane and debug copy buttons.

**About** shows the version and loaded engines, the production tally with *Reset tally*, diagnostics (addresses and the TTS server, with Restart), and the credits and licences.

## Engines

![Add an engine](scene:add-engine)

**Your engines come first**, each a row with its status, an on switch and an arrow; click a name for its settings, *Verify*, *Run Test*, how many segments it renders at once, calibration reset and Uninstall. When no engine is on, a note at the top offers one button to fix it. *Available to add* lists the official engines you don't have, with *Get*, and takes a GitHub link for a community engine. The engine server and its Restart come last. The *...* menu holds Import plugin file, Refresh plugins (it never stops a render), diagnostics and Module settings. See [Engine Settings & Verification](engines/engine-settings) and [Installing Engines](plugin-sdk/install-import).

### Adding an engine from the official list

1. Under *Available to add*, press **Get** next to the engine.
2. Studio fetches the exact version the project has checked. The *Trust this plugin?* dialog shows its name, source, version and dependencies, marked **Official**.
3. Press **Install Plugin**.

### Adding an engine from a GitHub link

1. Paste the repository's address into *Install from GitHub*, such as \`https://github.com/owner/repo\`, and press **Install**. Only plain github.com repository links work; a trailing \`.git\` is fine.
2. The same dialog appears, marked **Community**: not reviewed, and it installs the latest code. Pasting an official engine's link still installs its checked version.
3. Press **Install Plugin**, or **Cancel** to throw the download away.

**Then get it ready.** Open the new engine's settings and fill in what it asks for (cloud engines need an API key); press *Install Deps* if its settings offer it. Press *Verify*: a new engine can't be turned on until it passes. Then turn on its switch.

## Outside apps

**Turn on *Allow outside apps* to start the TTS Gateway API.** Turning it on makes an access key (masked, with Show, Copy key and Reset key). A *Status* row shows what the server answers without your key. See [Gateway Overview](api/overview).
`,pn=`---
title: Troubleshooting & FAQ
summary: Something acting possessed? Start here.
---

![When a line fails](scene:failed-line)

> At a glance
> - Failed renders and retries.
> - Voices that sound off.
> - Missing cloud engines.
> - Phones that can look but not touch.

## A render failed

**Read the row in the [queue](user-guide/processing-queue)**, or the failed-lines note in the chapter, which says why and offers the next step. Common causes: the engine isn't installed or verified, a cloud engine refused the key or ran out of plan, or the disk is full. The full details are in \`logs/studio.log\` under the reference code in the message.

## A voice sounds off

**It's usually the samples.** Try cleaner ones, rebuild, and compare with version history. See [Voice Cloning Quality](engines/voice-quality).

## A cloud engine is missing

**Get it under Available to add on the Engines page, then add your key.** Voices already set to it keep their settings and work again once it's installed. See [Cloud Engines](engines/voxtral).

## A phone can look but not change anything

**Turn on LAN Access** in Settings, from the computer running Studio.

## The browser shows a refused-host page

**Studio only answers to its own names** (localhost, IP addresses, this computer's name). Add other names to \`allowed_hosts\` in your settings, or set \`AUDIOBOOK_STUDIO_ALLOWED_HOSTS\`. See [Headless & LAN Exposure](operations/headless-lan).
`,gn=`---
title: Voice Lab
summary: The Voice Lab is one page per voice. It's where a voice is born, tuned and, when it's ready, sent out into the world.
screen: /voices
---

![Make a voice from samples](scene:voice-from-samples)

> At a glance
> - Create a voice on any engine that is turned on.
> - Samples, recordings or an engine's ready-made voices.
> - Build, test, and keep every version.
> - Export a bundle or publish to Hugging Face.

## Making a voice

1. On the Voices page, press **New voice**, name it and pick an engine.
2. Give it something to sound like: samples or in-app recordings for XTTS, a ready-made voice for ElevenLabs, or reference audio for Voxtral.
3. **Build** it, then **Test** it on a passage.
4. Add variants for other moods or styles.

## What else is here

- Rename the voice, change its picture, edit its tags.
- Add, rename, star (default) and delete variants.
- Add and remove samples, or record takes with cue cards.
- Change the test passage, or let *Suggest from voice qualities* offer one.
- Per-voice engine settings, when the engine has them.
- Set it as the app's default voice.
- Export it as a bundle, publish it to Hugging Face, or delete it (with Undo).

## Version history

**Every rebuild keeps the previous version.** Compare an older one side by side with the current one and *Promote* it if it sounds better. Promoting copies files; nothing re-renders.

Quality depends on samples. See [Voice Cloning Quality](engines/voice-quality).
`,mn=`---
title: Voice Icons & Tags
summary: Pictures and tags turn a pile of voices into a library you can actually search.
screen: /voices
---

![Test and tag a voice](scene:test-and-tag)

> At a glance
> - A square picture for every voice.
> - Eleven attributes plus free tags.
> - Search and filter by tag.
> - Find and publish voices on Hugging Face.

## Pictures

**Give each voice a square picture.** Studio offers a crop step if yours isn't square. *Copy icon prompt* copies an image prompt in the house avatar style, with the voice's description filled in.

## Tags

**Eleven attributes, three of them required:** class, gender and age. The others (accent, language, style, tone, timbre, pace, use case and quality) are optional, and you can add free tags such as \`cowboy\`. A voice missing a required attribute shows a *Not tagged* chip. Variants can carry their own performance tags too.

## Search and suggestions

**Filter the Voices page by tag.** Tags also power *Suggest voices* on the Cast tab.

## Hugging Face

**The Discover tab on the Voices page searches Hugging Face** for voices tagged \`audiobook-studio-voice\`. Each shows its licence before you import it; a restrictive licence gets a warning. To publish your own, add a Hugging Face token with write access in Settings, then use *Publish to Hugging Face* in the Voice Lab.
`,fn=`---
title: Changelog
summary: Every change that affects how Studio behaves is recorded, by date, in the project's changelog.
---

> At a glance
> - Dated entries, newest first.
> - Grouped by area: chapter editor, rendering, engines, voices and more.
> - Kept in the repository wiki.

## Where it lives

**The changelog is in the project wiki** (\`wiki/Changelog.md\` in the repository). Each entry is dated and says what changed in plain words.

> Note
> Releases also carry their own notes on GitHub.
`,yn=`---
title: Upgrading from 1.x
summary: Studio moves a 1.x workspace into the 2.0 layout by itself the first time it starts. Your books, chapters, audio and voices come along.
---

> At a glance
> - Books in the old flat folders move into the new layout at startup.
> - Nothing is removed from the old place until the new copy is in place.
> - Your speed calibration and render history are kept.

## Books and audio

**Books stored in the old flat folders move into per-chapter folders when Studio starts.** Studio begins serving once the move finishes, and the log says how many books need it. A chapter's audio record is updated when its file moves, so it still shows as rendered.

## Safety

- A file leaves the old place only once the new copy is in place.
- Anything that couldn't be moved stays where it was and is named in the log.
- A book whose settings file can't be read is skipped and left as it was.

## Settings and history

**Your speed calibration is kept**, and render history is imported once. Jobs queued while that happens are kept.

## Engines

**XTTS comes with Studio.** Voxtral and ElevenLabs are separate installs from the Engines page. Voices assigned to them, and the keys you saved, are kept; until you install the engine, those voices say it isn't installed. Engines installed with pip are no longer found; reinstall them from the Engines page.

> Tip
> Make a backup of any book you care about before upgrading. See [Backups](user-guide/backups-tab).
`,S={glance:"At a glance",tip:"Tip",note:"Note",warning:"Heads up"},T=/[A-Za-z0-9]/,vn=/^(https:\/\/[^\s()]+|[a-z0-9-]+\/[a-z0-9-]+)$/,L=(o,i)=>{let a=0;const t=n=>{const e=[];let c="";const p=()=>{c&&e.push(c),c=""};for(;a<o.length;){const d=o[a],r=o[a+1]??"";if(d==="\\"&&r&&!T.test(r)&&r!==" ")c+=r,a+=2;else{if(n&&o.startsWith(n,a)&&!(n==="*"&&r==="*"&&o[a+2]!=="*"))return a+=n.length,p(),e.length||i("empty emphasis or link"),e;if(d==="`"){const u=o.indexOf("`",a+1);u<0&&i("unclosed `"),p(),e.push({type:"code",text:o.slice(a+1,u)}),a=u+1}else if(d==="*"){const u=r==="*"?"**":"*";a+=u.length,(!o[a]||o[a]===" ")&&i(`a lone ${u} needs a backslash`),p();const l=t(u);e.push(u==="**"?{type:"strong",children:l}:{type:"em",children:l})}else if(d==="["){a+=1,p();const u=t("]"),l=/^\(([^)]*)\)/.exec(o.slice(a));l||i("[text] without (address)"),vn.test(l[1])||i(`link address "${l[1]}" is neither section/page nor https`),a+=l[0].length,e.push({type:"link",href:l[1],children:u})}else{const u=o[a-1]??"";d==="<"&&/[A-Za-z/!]/.test(r)&&i("raw HTML is not allowed"),d==="!"&&r==="["&&i("an image must be a scene on its own line"),d==="~"&&r==="~"&&i("strikethrough is not supported"),d==="_"&&T.test(u)!==T.test(r)&&u!=="_"&&r!=="_"&&i("use * for emphasis, or \\_ for an underscore"),c+=d,a+=1}}}return n&&i(`unclosed ${n==="]"?"[":n}`),p(),e};return t(null)},O=(o,i)=>{o.endsWith("|")||i("a table row must end with |");const a=[];let t="",n=!1;for(let e=1;e<o.length;e++){const c=o[e];if(c==="\\"&&!n){t+=c+(o[++e]??"");continue}c==="`"&&(n=!n),c==="|"&&!n?(a.push(t.trim()),t=""):t+=c}return a},wn=/^!\[([^\]]+)\]\(scene:([a-z0-9-]+)\)$/,bn=/^> (At a glance|Tip|Note|Heads up)$/,C=/^- /,A=/^\d+\. /,kn=/^(```|#|>|!\[|\||- |\d+\. )/,W=(o,i,a,t)=>{const n=[];let e=0;const c=r=>u=>{throw new Error(`${a}:${i+r}: ${u}`)},p=(r,u)=>L(r,c(u)),d=(r,u)=>{/^\s/.test(r)&&c(u)("indented and nested blocks are not supported"),/^([*+] |-{3,}|={3,}|\*{3,}|_{3,})/.test(r)&&c(u)("unsupported list marker or rule")};for(;e<o.length;){const r=o[e],u=c(e);if(!r.trim()){e+=1;continue}if(d(r,e),t&&/^(```|#|>|!\[|\|)/.test(r)&&u("a callout holds only paragraphs and lists"),r.startsWith("```")){const l=o.indexOf("```",e+1);l<0&&u("unclosed code fence"),n.push({type:"code",text:o.slice(e+1,l).join(`
`)}),e=l+1}else if(r.startsWith("#")){const l=/^(#{2,3}) (.+)$/.exec(r);l||u("only ## and ### headings are supported"),n.push({type:"heading",level:l[1].length,children:p(l[2],e)}),e+=1}else if(r.startsWith("![")){const l=wn.exec(r);l||u("an image must be ![title](scene:id)"),n.push({type:"scene",title:l[1],id:l[2]}),e+=1}else if(r.startsWith(">")){const l=bn.exec(r)?.[1];l||u("a quote must start with At a glance, Tip, Note or Heads up");let m=e+1;for(;o[m]?.startsWith(">");)m+=1;const h=o.slice(e+1,m).map(y=>y.replace(/^> ?/,"")),v=Object.keys(S).find(y=>S[y]===l);n.push({type:"callout",kind:v,blocks:W(h,i+e+1,a,!0)}),e=m}else if(C.test(r)||A.test(r)){const l=A.test(r),m=l?A:C,h=[];for(;m.test(o[e]??"");)h.push(p(o[e].replace(m,""),e)),e+=1;n.push({type:"list",ordered:l,items:h})}else if(r.startsWith("|")){const l=O(r,u);/^\|( ?:?-+:? ?\|)+$/.test(o[e+1]??"")||c(e+1)("a table needs a |---| line");const m=(y,k)=>O(y,c(k)).map(_=>p(_,k)),h=[],v=l.map(y=>p(y,e));for(e+=2;o[e]?.startsWith("|");)h.push(m(o[e],e)),h[h.length-1].length!==l.length&&c(e)("this row has a different number of cells"),e+=1;n.push({type:"table",head:v,rows:h})}else{const l=e,m=[r];for(e+=1;o[e]?.trim()&&!kn.test(o[e]);)d(o[e],e),m.push(o[e]),e+=1;n.push({type:"paragraph",children:p(m.join(" "),l)})}}return n},_n=(o,i)=>{const a=o.replace(/\r\n/g,`
`).split(`
`),t=(d,r)=>{throw new Error(`${i}:${d+1}: ${r}`)};a[0]!=="---"&&t(0,"a page starts with front matter");const n=a.indexOf("---",1);n<0&&t(0,"unclosed front matter");const e=new Map;for(let d=1;d<n;d++){const r=/^(title|summary|screen): (.+)$/.exec(a[d]);r?e.set(r[1],{value:r[2],index:d}):t(d,"front matter holds only title, summary and screen")}const c=e.get("title"),p=e.get("summary");return!c||!p?t(0,"title and summary are required"):{title:c.value,summary:L(p.value,d=>t(p.index,d)),screen:e.get("screen")?.value??null,blocks:W(a.slice(n+1),n+2,i,!1)}},b=o=>o.map(i=>typeof i=="string"?i:i.type==="code"?i.text:b(i.children)).join(""),q=o=>o.flatMap(i=>{switch(i.type){case"heading":case"paragraph":return[b(i.children)];case"list":return i.items.map(b);case"code":return[i.text];case"table":return[i.head,...i.rows].flat().map(b);case"callout":return[S[i.kind],...q(i.blocks)];case"scene":return[]}}),P=[{title:"Your book",pages:["user-guide/project-library","user-guide/chapters-tab","user-guide/characters-tab","user-guide/chapter-editor","user-guide/processing-queue","user-guide/assemblies-tab","user-guide/project-workspace","user-guide/backups-tab"]},{title:"Voices",pages:["user-guide/voice-lab","user-guide/voice-tags-icons","user-guide/audio-formats","concepts/voices","concepts/characters-narrators","engines/voxtral","engines/voice-quality"]},{title:"If something breaks",pages:["user-guide/troubleshooting","concepts/artifacts-recovery","operations/backups-recovery"]},{title:"Getting started",closed:!0,pages:["overview/what-is-audiobook-studio","overview/studio-2-at-a-glance","overview/use-cases","overview/privacy-model","overview/feature-highlights","getting-started/quick-tour","getting-started/requirements","getting-started/installation","getting-started/launchers","getting-started/environments","getting-started/first-run","getting-started/demo-library","getting-started/platform-validation"]},{title:"More about Studio",closed:!0,pages:["concepts/content-hierarchy","concepts/engines-overview","concepts/production-pipeline","user-guide/settings","engines/xtts","engines/composite","engines/engine-settings","whats-new/migration","whats-new/changelog","reference/glossary","reference/file-formats","reference/ui-cheat-sheet"]},{title:"For developers",closed:!0,pages:["plugin-sdk/overview","plugin-sdk/anatomy","plugin-sdk/manifest","plugin-sdk/engine-contract","plugin-sdk/behavior-metadata","plugin-sdk/compatibility","plugin-sdk/plugin-context","plugin-sdk/standalone-repos","plugin-sdk/dev-mode","plugin-sdk/install-import","plugin-sdk/template","plugin-sdk/testing","plugin-sdk/submission","api/overview","api/auth","api/endpoints","api/sync-vs-queued","api/priority","api/examples","architecture/overview","architecture/tts-server","architecture/voice-bridge","architecture/orchestration","architecture/progress","architecture/boot","architecture/state","architecture/web-api","architecture/paths-security","architecture/frontend","architecture/internal-api","operations/launcher-options","operations/env-vars","operations/storage-layout","operations/xtts-env","operations/scripts","operations/headless-lan","operations/performance","contributing/workflow","contributing/agent-rules","contributing/testing-verification","contributing/security","contributing/license"]}],Sn=Object.assign({"./pages/api/auth.md":N,"./pages/api/endpoints.md":U,"./pages/api/examples.md":M,"./pages/api/overview.md":H,"./pages/api/priority.md":F,"./pages/api/sync-vs-queued.md":G,"./pages/architecture/boot.md":X,"./pages/architecture/frontend.md":z,"./pages/architecture/internal-api.md":K,"./pages/architecture/orchestration.md":Q,"./pages/architecture/overview.md":Y,"./pages/architecture/paths-security.md":$,"./pages/architecture/progress.md":Z,"./pages/architecture/state.md":J,"./pages/architecture/tts-server.md":ee,"./pages/architecture/voice-bridge.md":ne,"./pages/architecture/web-api.md":te,"./pages/concepts/artifacts-recovery.md":se,"./pages/concepts/characters-narrators.md":ae,"./pages/concepts/content-hierarchy.md":oe,"./pages/concepts/engines-overview.md":ie,"./pages/concepts/production-pipeline.md":re,"./pages/concepts/voices.md":de,"./pages/contributing/agent-rules.md":le,"./pages/contributing/license.md":ce,"./pages/contributing/security.md":he,"./pages/contributing/testing-verification.md":ue,"./pages/contributing/workflow.md":pe,"./pages/engines/composite.md":ge,"./pages/engines/engine-settings.md":me,"./pages/engines/voice-quality.md":fe,"./pages/engines/voxtral.md":ye,"./pages/engines/xtts.md":ve,"./pages/getting-started/demo-library.md":we,"./pages/getting-started/environments.md":be,"./pages/getting-started/first-run.md":ke,"./pages/getting-started/installation.md":_e,"./pages/getting-started/launchers.md":Se,"./pages/getting-started/platform-validation.md":Te,"./pages/getting-started/quick-tour.md":Ae,"./pages/getting-started/requirements.md":xe,"./pages/operations/backups-recovery.md":Pe,"./pages/operations/env-vars.md":Ee,"./pages/operations/headless-lan.md":Ie,"./pages/operations/launcher-options.md":Oe,"./pages/operations/performance.md":Ce,"./pages/operations/scripts.md":je,"./pages/operations/storage-layout.md":Re,"./pages/operations/xtts-env.md":Le,"./pages/overview/feature-highlights.md":We,"./pages/overview/privacy-model.md":qe,"./pages/overview/studio-2-at-a-glance.md":Ve,"./pages/overview/use-cases.md":De,"./pages/overview/what-is-audiobook-studio.md":Be,"./pages/plugin-sdk/anatomy.md":Ne,"./pages/plugin-sdk/behavior-metadata.md":Ue,"./pages/plugin-sdk/compatibility.md":Me,"./pages/plugin-sdk/dev-mode.md":He,"./pages/plugin-sdk/engine-contract.md":Fe,"./pages/plugin-sdk/install-import.md":Ge,"./pages/plugin-sdk/manifest.md":Xe,"./pages/plugin-sdk/overview.md":ze,"./pages/plugin-sdk/plugin-context.md":Ke,"./pages/plugin-sdk/standalone-repos.md":Qe,"./pages/plugin-sdk/submission.md":Ye,"./pages/plugin-sdk/template.md":$e,"./pages/plugin-sdk/testing.md":Ze,"./pages/reference/file-formats.md":Je,"./pages/reference/glossary.md":en,"./pages/reference/ui-cheat-sheet.md":nn,"./pages/user-guide/assemblies-tab.md":tn,"./pages/user-guide/audio-formats.md":sn,"./pages/user-guide/backups-tab.md":an,"./pages/user-guide/chapter-editor.md":on,"./pages/user-guide/chapters-tab.md":rn,"./pages/user-guide/characters-tab.md":dn,"./pages/user-guide/processing-queue.md":ln,"./pages/user-guide/project-library.md":cn,"./pages/user-guide/project-workspace.md":hn,"./pages/user-guide/settings.md":un,"./pages/user-guide/troubleshooting.md":pn,"./pages/user-guide/voice-lab.md":gn,"./pages/user-guide/voice-tags-icons.md":mn,"./pages/whats-new/changelog.md":fn,"./pages/whats-new/migration.md":yn}),x=new Map(P.flatMap(o=>o.pages.map(i=>{const a=_n(Sn[`./pages/${i}.md`],`${i}.md`);return[i,{...a,id:i,group:o.title,summaryText:b(a.summary),headings:a.blocks.flatMap(t=>t.type==="heading"?[b(t.children)]:[]),text:q(a.blocks).join(`
`)}]}))),Tn=P[0].pages[0],An=o=>{const i=o.toLowerCase().split(/\s+/).filter(Boolean);if(!i.length)return[];const a=t=>i.every(n=>t.toLowerCase().includes(n));return[...x.values()].flatMap(t=>{const n=[t.title,t.summaryText,...t.headings].join(`
`),e=a(t.title)?0:a(n)?1:a(`${n}
${t.text}`)?2:null;return e===null?[]:[{topic:t,rank:e}]}).sort((t,n)=>t.rank-n.rank).map(t=>t.topic)},xn=({onOpen:o,children:i})=>{const[a,t]=f.useState(""),[n,e]=f.useState(0),c=f.useId(),p=a.trim()!=="",d=p?An(a):[],r=h=>`${c}-${h}`,u=h=>{t(""),o(h)},l=h=>{e(h),document.getElementById(r(h))?.scrollIntoView?.({block:"nearest"})},m=h=>{h.key==="Escape"?(h.preventDefault(),t("")):d.length&&(h.key==="ArrowDown"||h.key==="ArrowUp")?(h.preventDefault(),l((n+(h.key==="ArrowDown"?1:d.length-1))%d.length)):d[n]&&h.key==="Enter"&&(h.preventDefault(),u(d[n].id))};return s.jsxs(s.Fragment,{children:[s.jsx("input",{type:"search",className:"form-input help-search",role:"combobox","aria-label":"Search Help",placeholder:"Search Help","aria-expanded":d.length>0,"aria-controls":c,"aria-activedescendant":d.length?r(n):void 0,"aria-autocomplete":"list",value:a,onChange:h=>{t(h.target.value),e(0)},onKeyDown:m}),s.jsx("ul",{id:c,role:"listbox","aria-label":"Search results",className:"help-results",hidden:!d.length,children:d.map((h,v)=>s.jsxs("li",{id:r(v),role:"option","aria-selected":v===n,className:"help-row help-result",onClick:()=>u(h.id),children:[s.jsx("span",{children:h.title}),s.jsx("span",{className:"help-result__group",children:h.group})]},h.id))}),p&&!d.length&&s.jsx("p",{role:"status",className:"help-none",children:"No topics match."}),!p&&i]})},Pn="./?scene-figure",j=()=>document.documentElement.getAttribute("data-theme")==="dark"?"dark":"light",En=({id:o,title:i})=>{const a=f.useRef(null),[t]=f.useState(()=>`${Pn}#/scene/${o}?embed=1&theme=${j()}`),n=()=>a.current?.contentWindow?.postMessage({type:"studio-scene",theme:j()},window.location.origin);return f.useEffect(()=>{const e=new MutationObserver(n);return e.observe(document.documentElement,{attributes:!0,attributeFilter:["data-theme"]}),()=>e.disconnect()},[]),s.jsx("figure",{className:"help-scene",children:s.jsx("iframe",{ref:a,title:i,src:t,loading:"lazy",onLoad:n})})},E=({nodes:o,links:i})=>s.jsx(s.Fragment,{children:o.map((a,t)=>{if(typeof a=="string")return s.jsx(D.Fragment,{children:a},t);if(a.type==="code")return s.jsx("code",{children:a.text},t);const n=s.jsx(E,{nodes:a.children,links:i});return a.type==="strong"?s.jsx("strong",{children:n},t):a.type==="em"?s.jsx("em",{children:n},t):a.href.startsWith("https://")?s.jsx("a",{href:a.href,target:"_blank",rel:"noopener noreferrer",children:n},t):s.jsx(R,{page:a.href,links:i,children:n},t)})}),V=({blocks:o,links:i})=>{const a=t=>s.jsx(E,{nodes:t,links:i});return s.jsx(s.Fragment,{children:o.map((t,n)=>{switch(t.type){case"heading":return t.level===2?s.jsx("h2",{children:a(t.children)},n):s.jsx("h3",{children:a(t.children)},n);case"paragraph":return s.jsx("p",{children:a(t.children)},n);case"list":{const e=t.ordered?"ol":"ul";return s.jsx(e,{children:t.items.map((c,p)=>s.jsx("li",{children:a(c)},p))},n)}case"code":return s.jsx("pre",{tabIndex:0,children:s.jsx("code",{children:t.text})},n);case"table":return s.jsx("div",{className:"help-table",tabIndex:0,children:s.jsxs("table",{children:[s.jsx("thead",{children:s.jsx("tr",{children:t.head.map((e,c)=>s.jsx("th",{scope:"col",children:a(e)},c))})}),s.jsx("tbody",{children:t.rows.map((e,c)=>s.jsx("tr",{children:e.map((p,d)=>s.jsx("td",{children:a(p)},d))},c))})]})},n);case"callout":return s.jsxs("div",{className:`help-callout help-callout--${t.kind}`,children:[s.jsx("p",{className:"help-callout__label",children:S[t.kind]}),s.jsx(V,{blocks:t.blocks,links:i})]},n);case"scene":return s.jsx(En,{id:t.id,title:t.title},t.id)}})})},On=({page:o,onOpen:i,hrefFor:a,onOpenScreen:t})=>{const n=o??Tn,e=x.get(n),c=B("(max-width: 860px)"),[p,d]=f.useState(!1),r=f.useRef(null),u=f.useRef(n),l=f.useRef(null),m=f.useRef(!1),h=e?.title??"That topic isn't here";f.useEffect(()=>{const g=document.title;return document.title=`${h} | Audiobook Studio Help`,()=>{document.title=g}},[h]),f.useEffect(()=>{u.current!==n&&(u.current=n,d(!1),r.current?.scrollIntoView?.({block:"start"}),m.current&&l.current?.focus({preventScroll:!0}),m.current=!1)},[n]);const v=(g,w)=>{d(!1),w&&g===n?l.current?.focus():m.current=w,i(g)},y={href:a,open:g=>v(g,c)},k={href:a,open:g=>v(g,!0)},_=g=>s.jsx("ul",{children:g.map(w=>s.jsx("li",{children:s.jsx(R,{className:"help-row",page:w,links:y,"aria-current":w===n?"page":void 0,children:x.get(w).title})},w))}),I=s.jsx(xn,{onOpen:y.open,children:P.map(g=>g.closed?s.jsxs("details",{className:"help-group",open:g.pages.includes(n)||void 0,children:[s.jsx("summary",{children:s.jsx("h2",{children:g.title})}),_(g.pages)]},g.title):s.jsxs("div",{className:"help-group",children:[s.jsx("h2",{children:g.title}),_(g.pages)]},g.title))});return s.jsxs("div",{className:"help",ref:r,children:[s.jsx("nav",{className:"help-list","aria-label":"Help topics",children:c?s.jsxs("details",{open:p,onToggle:g=>d(g.currentTarget.open),children:[s.jsx("summary",{className:"help-row help-list__toggle",children:"Topics"}),I]}):I}),s.jsx("article",{className:"help-topic",children:e?s.jsxs(s.Fragment,{children:[s.jsxs("div",{className:"help-topic__top",children:[s.jsx("span",{children:e.group}),e.screen&&t&&s.jsx("button",{type:"button",className:"btn-ghost help-open",onClick:()=>t(e.screen),children:"Open this screen"})]}),s.jsx("h1",{ref:l,tabIndex:-1,children:e.title}),s.jsx("p",{className:"help-summary",children:s.jsx(E,{nodes:e.summary,links:k})}),s.jsx(V,{blocks:e.blocks,links:k})]}):s.jsxs(s.Fragment,{children:[s.jsx("h1",{ref:l,tabIndex:-1,children:"That topic isn't here"}),s.jsx("p",{children:"Pick another from the list, or search for it."})]})},n)]})};export{On as HelpReader};
