#!/usr/bin/env python3
"""Build the docs handbook pages from one content source.

Emits LEAN page shells: head + article content + placeholders + 3 script lines.
The shared chrome (top nav, sidebar, breadcrumb, prev/next, footer) is injected
at runtime by assets/hb-nav.js from assets/nav-data.js; it is NOT baked per page.
So this script handles only per-page content; navigation lives in one place.

Run:  python3 docs/handbook/_build/build.py
"""
from __future__ import annotations
import html, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]  # docs/handbook/

# ---- content helpers (return HTML strings) ------------------------------------
def esc(s): return html.escape(s, quote=True)
def h2(t): return f"<h2>{t}</h2>"
def h3(t): return f"<h3>{t}</h3>"
def p(t): return f"<p>{t}</p>"
def ul(items): return "<ul>" + "".join(f"<li>{i}</li>" for i in items) + "</ul>"
def ol(items): return "<ol>" + "".join(f"<li>{i}</li>" for i in items) + "</ol>"
def tip(t): return f'<div class="tip"><b>Tip:</b> {t}</div>'
def note(t): return f'<div class="note"><b>Note:</b> {t}</div>'
def warn(t): return f'<div class="warning"><b>Heads up:</b> {t}</div>'
def glance(items):
    return ('<div class="at-glance"><div class="at-title">At a glance</div><ul>'
            + "".join(f"<li>{i}</li>" for i in items) + "</ul></div>")
def pre(code): return f"<pre><code>{esc(code)}</code></pre>"
def table(headers, rows):
    th = "".join(f"<th>{c}</th>" for c in headers)
    body = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows)
    return f"<table><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table>"
def L(href, text): return f'<a href="@@{href}@@">{text}</a>'  # resolved to a #route at render
def demo(demo_id): return f'<div class="hb-demo" data-demo="{demo_id}"></div>'  # SPA mounts the player

SHELL = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{title} | Handbook</title>
    <meta name="description" content="{desc}" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600;800&family=Outfit:wght@300;400;600;800&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="../../assets/studio2.css" />
    <link rel="stylesheet" href="../../assets/handbook.css" />
  </head>
  <body>
    <nav class="site-nav" id="hb-top"></nav>
    <div class="doc-shell">
      <aside class="doc-sidebar" id="hb-sidebar"></aside>
      <article class="doc-article">
        <div class="doc-breadcrumb" id="hb-crumb"></div>
        <h1>{h1}</h1>
        <p class="lede">{lede}</p>
        {body}
        <div class="next-links" id="hb-next"></div>
      </article>
    </div>
    <footer class="site-footer" id="hb-foot"></footer>
    <script>window.HB_ROOT = "../"; window.HB_SECTION = "{section}"; window.HB_PAGE = "{slug}";</script>
    <script src="../../assets/nav-data.js"></script>
    <script src="../../assets/hb-nav.js"></script>
  </body>
</html>
"""

# ---- content: { "section/slug": (title, desc, lede, body_html) } ---------------
# Authored to STYLE.md: simple natural language, bold lead sentences, scannable,
# callouts for visual distinction, local/cloud framing (XTTS default).
C = {}
def page(key, title, desc, lede, *blocks):
    C[key] = (title, desc, lede, "\n        ".join(blocks))

# ============================ OVERVIEW =========================================
page("overview/what-is-audiobook-studio",
  "What Is Audiobook Studio",
  "A local app that turns a manuscript into a finished, multi-voice audiobook with AI voice cloning.",
  "Audiobook Studio turns a manuscript into a finished, multi-voice audiobook on your own computer. You cast the voices, fix the lines that come out wrong, and export a real audiobook file.",
  glance([
    "It runs on <strong>your computer</strong>; your text and audio stay there unless you choose a cloud engine.",
    "You direct the reading line by line, not in one take.",
    "The default engine is <strong>local</strong>: no account and no per-word cost.",
    "The finish line is a chaptered <strong>M4B</strong> audiobook."]),
  h2('More than a "read it aloud" button'),
  p("<strong>Most text-to-speech tools give you one voice and one pass.</strong> A book needs more: a narrator, a cast of characters, lines that need a second take, names the engine keeps mangling, and a finished file at the end. Studio is built for that."),
  p("Give the narrator one voice and each character another, re-render only the lines you change, and listen back as you go. The narrator never gets tired, and the twentieth take costs the same as the first."),
  h2("What it does"),
  ul([
    "<strong>Multi-voice narration:</strong> a voice for the narrator and one for every character.",
    "<strong>Voice cloning and a library:</strong> build voices from samples or recordings, tag them, and share them as bundles.",
    "<strong>Line-by-line repair:</strong> edit or split a line and re-render just that line.",
    "<strong>Assembly:</strong> join finished chapters into one audiobook with chapter markers and a cover."]),
  h2("Local first"),
  p("<strong>Your manuscript, samples and audio stay on your machine.</strong> The default engine runs locally, so you can narrate a whole book with no account and no usage meter. Cloud engines are optional installs, and you choose when to use one."),
  tip("Want everything offline? Stay on the local engine. Once it's set up, it needs no network."),
  h2("How the pieces fit"),
  ol([
    "<strong>Book and chapters:</strong> your text, split into chapters.",
    "<strong>Voices and casting:</strong> a voice for the narrator and each character.",
    "<strong>Rendering:</strong> a managed engine server turns each line into audio.",
    "<strong>Assembly:</strong> the chapters become one audiobook file."]),
  p("Rendering runs in a separate, supervised <strong>TTS Server</strong> with installable engines. See " + L("studio-2-at-a-glance.html", "Studio 2.0 at a Glance") + "."))

page("overview/studio-2-at-a-glance",
  "Studio 2.0 at a Glance",
  "The shape of Studio 2.0: a managed plugin TTS Server, a task orchestrator, installable engines and shareable voices.",
  "Studio 2.0 is built around a few big pieces: a supervised <strong>TTS Server</strong> that hosts the voice engines, an <strong>orchestrator</strong> that runs the queue, and engines and voices you can install and share.",
  glance([
    "A <strong>managed TTS Server</strong> runs engines in their own process.",
    "A <strong>task orchestrator</strong> schedules, cancels and recovers work.",
    "An <strong>engine registry</strong> and <strong>VoiceBridge</strong> keep voices separate from engines.",
    "Engines install from the Engines page; voices share through Hugging Face."]),
  h2("A managed TTS Server"),
  p("<strong>Engines don't run inside the app.</strong> A separate TTS Server process hosts them and manages GPU memory. Studio watches it and restarts it if it stops answering, so an engine can crash without taking your book or your queue with it."),
  h2("A task orchestrator"),
  p("<strong>Work is scheduled, not improvised.</strong> The orchestrator queues jobs, tracks progress in one place, and picks up after a restart. Whether a line is done is decided by validated audio, not by whether a file happens to exist."),
  h2("Engine registry and VoiceBridge"),
  p("<strong>One route leads to every engine.</strong> The registry knows which engines are installed and what they can do; the VoiceBridge is the only path from a request to an engine. A voice's identity is kept apart from any engine's files, so voices are portable."),
  h2("Installable engines and shareable voices"),
  p("<strong>XTTS comes with Studio.</strong> Voxtral and ElevenLabs install from the Engines page with one click, and a community engine installs from a GitHub link or a zip. Voices export as bundles, and the Voices page can find and import voices on Hugging Face."),
  h2("The chapter workspace"),
  p("<strong>Each chapter has four modes:</strong> Write, Cast, Revise and Listen, plus a Stage view that reads like a play script. See " + L("../user-guide/chapter-editor.html", "Chapter Workspace") + "."))

page("overview/use-cases",
  "Who It's For &amp; Use Cases",
  "Who Audiobook Studio is for (indie authors, narrators, hobbyists, developers) and the work it's built for.",
  "Audiobook Studio is for anyone making long-form spoken audio on their own computer: indie authors, narrators, hobbyists, and developers who want to build on it.",
  glance([
    "Built for <strong>whole books</strong>, not one-off clips.",
    "Fixing a line costs nothing to re-render.",
    "Gives every character in a conversation their own voice.",
    "Doubles as a local <strong>TTS backend</strong> for your own scripts."]),
  h2("Who it's for"),
  ul([
    "<strong>Indie authors and self-publishers:</strong> make an audiobook of your own book at home, with no studio time or per-word fees.",
    "<strong>Narrators and voice artists:</strong> build and reuse voices, and keep the audio on your own machine.",
    "<strong>Hobbyists and listeners:</strong> turn fan fiction, web serials, notes or documents into audio.",
    "<strong>Developers:</strong> call the gateway API, write engine plugins, publish voices."]),
  h2("What it's built for"),
  h3("A whole book"),
  p("<strong>The long haul is the point.</strong> Chapters, characters, a queue that survives restarts, and assembly into a finished file."),
  h3("Fixing without a meter running"),
  p("<strong>Revising is free on the local engine.</strong> Re-render a clumsy line as often as you like. Change the text, render that line, move on."),
  h3("Conversations"),
  p("<strong>Every character can sound like themselves.</strong> See " + L("../concepts/characters-narrators.html", "Characters &amp; Narrators") + "."),
  h3("A local speech engine"),
  p("<strong>Your own tools can use it too.</strong> The gateway API lets scripts and apps make speech through the engines you've installed. See " + L("../api/overview.html", "TTS Gateway API") + "."),
  h2("When it might not fit"),
  p("For one short clip with no editing, a simpler tool is quicker. Studio earns its keep when there's a <em>book's worth</em> of work to manage."))

page("overview/privacy-model",
  "Local-First &amp; Privacy",
  "How Audiobook Studio keeps your manuscript, samples and audio on your machine, and what a cloud engine sends.",
  "Your manuscript, voice samples and finished audio stay on your computer. Only a cloud engine sends anything out, and only if you install one and use it.",
  glance([
    "The <strong>default engine is local</strong>: text and audio stay on your computer.",
    "Cloud engines are <strong>optional installs</strong> and need your own API key.",
    "No account, and no usage cost to run locally."]),
  h2("What stays local"),
  p("<strong>Everything, by default.</strong> With the local engine, your chapters, the samples you upload and every rendered file are processed and stored on your own machine. Once setup is done, you can work offline."),
  h2("What a cloud engine sends"),
  p("<strong>Only the text it reads, and any reference audio it needs.</strong> No cloud engine comes with Studio. If you install one (Voxtral or ElevenLabs) and give it an API key, the text for each line it renders, plus any reference audio that voice uses, goes to that provider."),
  warn("using a cloud engine means some data leaves your computer. Check the provider's terms before you use it."),
  p("The " + L("../engines/voxtral.html", "Cloud Engines") + " page covers each one."),
  h2("No silent fallback"),
  p("<strong>Studio won't quietly send your work somewhere else.</strong> Each voice belongs to one engine. If that engine isn't ready, Studio tells you; it doesn't switch to a cloud service behind your back."),
  h2("Your files, your cost"),
  ul([
    "<strong>You own your files:</strong> books, voices and audio are folders you can back up, move or delete.",
    "<strong>No meter locally:</strong> the local engine has no per-word or per-minute charge.",
    "<strong>No account</strong> to install and use the local workflow."]),
  h2("Other devices on your network"),
  p("<strong>Phones and other computers can look, but not change, until you allow it.</strong> Changes from another device need <strong>LAN Access</strong> turned on, and only the computer running Studio can turn it on. See " + L("../operations/headless-lan.html", "Headless &amp; LAN Exposure") + "."))

page("overview/feature-highlights",
  "Feature Highlights",
  "A quick tour of what Audiobook Studio does: voices, the chapter workspace, the queue, assembly, plugins and the API.",
  "A quick tour. Each item has its own page later in the handbook.",
  glance([
    "Voices, variants and cloning in a real library.",
    "A chapter workspace built for fixing one line at a time.",
    "A queue with live progress that recovers after a restart.",
    "Plugins and an outside API."]),
  h2("Voices"),
  p("<strong>Build a voice once and use it everywhere.</strong> Clone voices from samples or recordings, keep variants for different moods, tag them, and roll back a rebuild with version history. Cloud engines add their own ready-made voices. See " + L("../concepts/voices.html", "Voices") + " and the " + L("../user-guide/voice-lab.html", "Voice Lab") + "."),
  h2("The chapter workspace"),
  p("<strong>Write, Cast, Revise, Listen.</strong> Paint voices onto words or paragraphs, split or re-render one line, follow along as it plays, and read the chapter as a play script in Stage view. See " + L("../user-guide/chapter-editor.html", "Chapter Workspace") + "."),
  h2("Queue and recovery"),
  p("<strong>Long jobs keep going.</strong> Rendering and assembly run through a queue with live progress and time estimates. After a restart, a chapter picks up where it stopped and keeps the lines already done."),
  h2("Undo"),
  p("<strong>Most deletes can be undone.</strong> A deleted chapter, character, voice, backup or queue row disappears at once, and an Undo brings it back."),
  h2("Assembly"),
  p("<strong>End up with a real audiobook.</strong> Join finished chapters into an <strong>M4B</strong> with chapter titles, author and cover."),
  h2("Extending it"),
  ul([
    "<strong>Plugin SDK:</strong> wrap a speech engine in a small contract and share it.",
    "<strong>Gateway API:</strong> use Studio as a local text-to-speech backend for your own scripts."]),
  h2("Where next"),
  p("Ready to install? Go to " + L("../getting-started/requirements.html", "Getting Started") + ". Want the ideas first? Start with " + L("../concepts/content-hierarchy.html", "Core Concepts") + "."))

# ============================ GETTING STARTED ==================================
page("getting-started/requirements",
  "Requirements",
  "The hardware and software you need before installing Audiobook Studio.",
  "A few basics before you install. The local engine likes a GPU, but you can start without one.",
  glance([
    "Runs on <strong>macOS, Linux and Windows</strong>.",
    "<strong>Python 3.11+</strong>, Node 18+ and FFmpeg.",
    "An NVIDIA GPU makes local rendering much faster.",
    "Room on disk for models and audio."]),
  h2("Operating system"),
  p("<strong>Studio runs on macOS, Linux and Windows.</strong> On a Mac, the local XTTS engine needs Apple Silicon. An Intel Mac runs Studio and the cloud engines, but not XTTS, and the Engines page says so."),
  h2("Software"),
  ul([
    "<strong>Python 3.11 or newer:</strong> for the app and the engine environment.",
    "<strong>Node 18 or newer:</strong> to build the frontend.",
    "<strong>FFmpeg:</strong> for assembly and format conversion."]),
  note("Pinokio installs most of this for you."),
  h2("Hardware"),
  p("<strong>An NVIDIA GPU with CUDA makes XTTS much faster</strong>, but you can try Studio without one. A PC without an NVIDIA card gets a note on the Engines page suggesting a cloud engine. See " + L("../operations/performance.html", "Performance &amp; GPU Tuning") + "."),
  h2("Disk space"),
  p("Leave room for the engine model (downloaded the first time it's used) and for your books and audio."))

page("getting-started/installation",
  "Installation Paths",
  "Pinokio for most people, or from source for developers.",
  "Two ways in. Pick the one that matches how hands-on you want to be.",
  glance([
    "<strong>Pinokio:</strong> easiest, for most people.",
    "<strong>From source:</strong> for developers who want control.",
    "One launcher command sets everything up.",
    "A demo library gives you something to explore."]),
  h2("Pinokio (easiest)"),
  p("<strong>Pinokio does the setup for you.</strong> It installs and launches Studio, and the demo library comes along so you can try the workflow right away."),
  h2("From source"),
  p("<strong>Clone the repository and run the launcher.</strong> It builds the app's environment, the XTTS environment and the frontend. See " + L("launchers.html", "Launcher Scripts") + "."),
  h2("The demo library"),
  p("Either way, a fresh install offers the " + L("demo-library.html", "demo library") + " (a sample book and voices), so the app isn't empty the first time you open it."),
  tip("Not sure? Start with Pinokio. You can move to a source install later."))

page("getting-started/launchers",
  "Launcher Scripts",
  "What run.sh and run.ps1 do, and the options they take.",
  "One command gets Studio running. The first time, it sets everything up; after that, it just starts the app.",
  glance([
    "<code>run.sh</code> (macOS, Linux) and <code>run.ps1</code> (Windows).",
    "Sets up the app venv, the XTTS environment and the frontend.",
    "Options for setup only, auto-reload, port and host."]),
  h2("What it does"),
  ul([
    "Creates or updates the app's <code>venv</code>.",
    "Creates or updates the XTTS environment (<code>~/xtts-env</code> by default).",
    "Installs and builds the frontend when needed.",
    "Offers the demo library on a fresh install.",
    "Starts Studio on port 8123."]),
  p("If the XTTS setup fails, the launcher prints a warning and starts Studio anyway. An existing XTTS install keeps working on the packages it has, and the update is tried again next launch."),
  h2("Options"),
  ul([
    "<code>--setup-only</code>: install and build without starting (stops with an error if setup fails).",
    "<code>--reload</code>: auto-reload for development (off by default; also <code>AUDIOBOOK_STUDIO_RELOAD=1</code>).",
    "<code>--port &lt;n&gt;</code>: use another port (default 8123).",
    "<code>--host &lt;address&gt;</code>: the address to listen on."]),
  p("<code>run.ps1</code> takes the same options as <code>-SetupOnly</code>, <code>-Reload</code>, <code>-NoReload</code>, <code>-Port</code> and <code>-BindHost</code>. See " + L("../operations/launcher-options.html", "Launcher Options") + "."),
  note("The app and XTTS use separate environments on purpose. See " + L("environments.html", "The Two Environments") + "."))

page("getting-started/environments",
  "The Two Environments",
  "Why the local engine has its own Python environment.",
  "Studio uses two Python environments, so the app and the engine's heavy packages never fight.",
  glance([
    "<code>./venv</code>: the web app and the TTS Server.",
    "<code>~/xtts-env</code>: XTTS and its machine-learning packages.",
    "Keeping them apart avoids version clashes."]),
  h2("Why two?"),
  p("<strong>The app and XTTS need very different packages.</strong> XTTS brings large machine-learning libraries that can clash with the app's lighter ones. Separate environments keep both stable."),
  h2("What lives where"),
  ul([
    "<strong><code>./venv</code>:</strong> the FastAPI app, the orchestrator, the TTS Server and tooling.",
    "<strong><code>~/xtts-env</code>:</strong> XTTS and its model packages. Set <code>XTTS_ENV_DIR</code> (or <code>TTS_ENV_DIR</code>) to put it elsewhere."]),
  p("See " + L("../architecture/tts-server.html", "TTS Server &amp; Watchdog") + "."),
  tip("If XTTS's packages get into a bad state, you can rebuild <code>~/xtts-env</code> without touching the app. See " + L("../operations/xtts-env.html", "The XTTS Environment") + "."))

page("getting-started/first-run",
  "First Run",
  "Starting Studio on port 8123 and what happens the first time.",
  "Starting Studio is one command. The first launch does a little extra work, then the app is ready in your browser.",
  glance([
    "Start it with the launcher; open <code>http://127.0.0.1:8123</code>.",
    "XTTS downloads its model the first time it's used.",
    "An empty library shows a short checklist."]),
  h2("Start Studio"),
  p("<strong>Run the launcher and wait for it to come up.</strong> It starts the app, which starts the managed TTS Server. While it starts, the page shows the outline of the library with placeholder rows. Then open <code>http://127.0.0.1:8123</code>."),
  h2("The first time"),
  ul([
    "<strong>Model download:</strong> XTTS fetches its model the first time it's needed. It can take a while, and the terminal shows progress.",
    "<strong>Folders:</strong> Studio creates its projects, voices and working folders.",
    "<strong>Plugins:</strong> installed engines are found and registered with the TTS Server."]),
  h2("The first-run checklist"),
  p("An empty library shows three steps: pick a voice, add a manuscript, and render your first chapter. Or take the " + L("quick-tour.html", "5-Minute Workflow Tour") + "."))

page("getting-started/demo-library",
  "Demo Library",
  "The sample book and voices that make a fresh install useful straight away.",
  "The demo library is a sample book and a few voices, so there's something to explore the moment you open Studio.",
  glance([
    "Offered on a fresh install.",
    "A sample book and ready-made voices.",
    "Delete it whenever you like."]),
  h2("What's in it"),
  p("<strong>A small sample book and its voices.</strong> It's the fastest way to see chapters, casting, rendering and playback working together before you build anything."),
  h2("How it gets there"),
  p("On a fresh install (no library yet), the launcher asks whether to install the demo from <code>demo/demo.zip</code>; press Enter for yes. With no terminal to ask in, as with Pinokio, it installs the demo without asking. Set <code>AUDIOBOOK_STUDIO_INSTALL_DEMO=0</code> to skip it, or <code>AUDIOBOOK_STUDIO_DEMO_ZIP</code> to use your own zip."),
  h2("Removing it"),
  p("Delete the demo book and voices like any others. Nothing depends on them."),
  tip("New here? Open the demo book and follow the " + L("quick-tour.html", "5-Minute Workflow Tour") + " with it."))

page("getting-started/quick-tour",
  "5-Minute Workflow Tour",
  "From an empty book to a finished audiobook: chapters, voices, casting, rendering, fixing and assembling.",
  "The whole workflow in one pass, from an empty book to a finished audiobook.",
  glance([
    "Create a book and add a chapter.",
    "Pick voices and cast them.",
    "Render, listen and fix lines.",
    "Assemble the audiobook."]),
  demo("quick-tour"),
  h2("1. Create a book and add a chapter"),
  p("<strong>In Library, press <em>New Project</em></strong> and give the book a title, an author and a series if it has one. On its <strong>Contents</strong> tab, add a chapter: start blank, upload <code>.docx</code>, <code>.txt</code> or <code>.md</code> files, or paste text."),
  h2("2. Cast it"),
  p("<strong>On the Cast tab, set the narrator's voice</strong> and add characters for anyone with lines. Use a demo voice or build one in the " + L("../user-guide/voice-lab.html", "Voice Lab") + ". Open the chapter and, in <strong>Cast</strong> mode, paint dialogue with each character's voice."),
  h2("3. Render and listen"),
  p("<strong>Render the chapter and watch it in the " + L("../user-guide/processing-queue.html", "queue") + ".</strong> Switch to <strong>Listen</strong> to hear it back. If a line is wrong, fix it in <strong>Revise</strong>; only that line renders again."),
  h2("4. Assemble"),
  p("<strong>On the Publish tab, pick the rendered chapters and assemble the M4B.</strong> See " + L("../user-guide/assemblies-tab.html", "Publish &amp; Export") + "."),
  tip("Using the demo library? Every step works on the sample book right away."))

page("getting-started/platform-validation",
  "Platform Support &amp; Validation",
  "Platform notes and a quick check that a new install works.",
  "Studio runs on macOS, Windows and Linux. Here are the platform notes and a five-minute check that everything works.",
  glance([
    "macOS, Windows and Linux, from source or with Pinokio.",
    "XTTS needs Apple Silicon on a Mac, or an NVIDIA GPU for speed on a PC.",
    "A short smoke test to confirm a healthy install."]),
  h2("Platforms"),
  ul([
    "<strong>macOS:</strong> Apple Silicon runs everything. An Intel Mac runs Studio and cloud engines, but not XTTS.",
    "<strong>Windows:</strong> use <code>run.ps1</code>. An NVIDIA GPU makes XTTS practical.",
    "<strong>Linux:</strong> use <code>run.sh</code>. An NVIDIA GPU makes XTTS practical."]),
  h2("Smoke test"),
  ol([
    "Studio loads at <code>http://127.0.0.1:8123</code>.",
    "The Engines page shows XTTS as ready (or your cloud engine as verified).",
    "Open the demo book, or make one, and render a short line.",
    "Restart Studio and check your work is still there."]),
  warn("if the first model download seems stuck, check your network and free disk space. The model is large, and the first download takes time."))

# ============================ CORE CONCEPTS ====================================
page("concepts/content-hierarchy",
  "Content Hierarchy",
  "How content nests: Library, Book, Chapter, Segment.",
  "Everything in Studio fits a simple hierarchy. Learn the levels and the rest of the app clicks into place.",
  glance([
    "<strong>Library → Book → Chapter → Segment.</strong>",
    "A segment is one sentence or short passage, and the unit you re-render.",
    "Each level owns its own settings."]),
  h2("The levels"),
  ul([
    "<strong>Library:</strong> all your books.",
    "<strong>Book</strong> (also called a project): one audiobook, with its chapters, cast, lexicon, defaults and output.",
    "<strong>Chapter:</strong> a piece of text you render and assemble.",
    "<strong>Segment:</strong> one sentence or short passage, with its own voice and audio."]),
  h2("Why segments"),
  p("<strong>Engines do best on short pieces of text.</strong> Studio splits each chapter into segments under the engine's limit (500 characters for XTTS), renders each one, and joins them. That keeps quality steady and makes fixing one line cheap."),
  note("You mostly work with books, chapters and lines. The splitting happens on its own."),
  h2("What each level owns"),
  p("A book holds the narrator's voice, the cast and the lexicon. A chapter holds its text and can have its own narrator voice. A segment holds who speaks it. See " + L("../user-guide/project-workspace.html", "Book Tabs") + "."))

page("concepts/characters-narrators",
  "Characters &amp; Narrators",
  "How the narrator and characters get their voices.",
  "Every book has a narrator, plus any characters you add. Each has a voice, so a conversation sounds like more than one person.",
  glance([
    "Every book has a <strong>Narrator</strong>.",
    "Add <strong>characters</strong> and give each a voice.",
    "A line is read in its speaker's voice."]),
  h2("The narrator"),
  p("<strong>The narrator reads every line nobody else claims.</strong> Studio picks the narrator's voice in this order: the chapter's own voice, then the book's, then the default voice in Settings."),
  h2("Characters"),
  p("<strong>Add a character, give it a voice, and cast its lines.</strong> On the " + L("../user-guide/characters-tab.html", "Cast") + " tab each character shows its voice, its line and word counts, and the chapters it speaks in. A character can be temporary, made for one chapter."),
  h2("Casting lines"),
  p("<strong>In the chapter's Cast mode, pick a voice and paint it</strong> onto words, sentences or paragraphs. Change who speaks a line and only that line needs a new render."),
  h2("Suggestions"),
  p("<strong>Not sure who should play the villain?</strong> <em>Suggest voices</em> ranks the voices in your library against a character, using their tags, with a reason for each pick. You choose; it never assigns a voice on its own."))

page("concepts/voices",
  "Voices, Variants &amp; Samples",
  "A voice has variants, each built from samples or picked from an engine, and each tied to one engine.",
  "A voice in Studio is a small family of its own. Once you see the shape, the Voice Lab is easy.",
  glance([
    "A <strong>voice</strong> is an identity you cast.",
    "A <strong>variant</strong> is one performance of it, with its own engine.",
    "<strong>Samples</strong> are the audio a cloned variant is built from.",
    "A voice's identity is kept apart from engine files."]),
  h2("Voice and variant"),
  p("<strong>A voice is who; a variant is how.</strong> \"Victor\" is the voice; \"Victor, calm\" and \"Victor, shouting\" are variants. Every voice has a default variant, marked with a star."),
  h2("Where the sound comes from"),
  ul([
    "<strong>Cloned (XTTS):</strong> built from samples you upload or record in the Voice Lab. Add better samples and rebuild to improve it; version history keeps the old build.",
    "<strong>Picked (ElevenLabs):</strong> chosen from the engine's list of ready-made voices, with a play button on each.",
    "<strong>Referenced (Voxtral):</strong> from reference audio or a saved voice id."]),
  p("Clone quality depends most on the samples. See " + L("../engines/voice-quality.html", "Voice Cloning Quality") + "."),
  h2("Portable voices"),
  p("<strong>A voice's name, picture and tags are separate from its engine files.</strong> That is what lets a voice travel as a bundle, and be published to or imported from Hugging Face. See " + L("../user-guide/voice-tags-icons.html", "Voice Icons &amp; Tags") + "."))

page("concepts/engines-overview",
  "Engines Overview",
  "Local and cloud engines, and how Studio routes to them.",
  "An engine is what turns text into speech. Studio has one local engine built in, and you can add more.",
  glance([
    "<strong>XTTS</strong> runs locally and is the only engine installed by default.",
    "<strong>Voxtral</strong> and <strong>ElevenLabs</strong> are cloud engines you install and give a key.",
    "One chapter can mix engines.",
    "Anyone can write more as plugins."]),
  h2("Local"),
  p("<strong>XTTS is the default, and it's private.</strong> It runs on your computer with no account. See " + L("../engines/xtts.html", "Local Engine (XTTS)") + "."),
  h2("Cloud"),
  p("<strong>Cloud engines are optional.</strong> Install one from the Engines page and add your API key. Voxtral and ElevenLabs are the official ones. See " + L("../engines/voxtral.html", "Cloud Engines") + "."),
  h2("Mixing"),
  p("<strong>Each voice has its own engine</strong>, so a chapter can use XTTS for the narrator and ElevenLabs for one character. See " + L("../engines/composite.html", "Mixed-Engine Chapters") + "."),
  h2("Plugins"),
  p("<strong>Every engine is a plugin</strong>, the built-in one included. See the " + L("../plugin-sdk/overview.html", "Plugin SDK") + "."))

page("concepts/production-pipeline",
  "The Production Pipeline",
  "The steps a chapter goes through to become an audiobook.",
  "Turning a chapter into audio happens in clear steps. Each one has a job, and each reports its progress to one place.",
  glance([
    "<strong>Split → Queue → Render → Bake → Assemble.</strong>",
    "Unchanged lines keep their audio.",
    "Progress is reported, not guessed."]),
  h2("The steps"),
  ol([
    "<strong>Split:</strong> the chapter is split into segments under the engine's limit.",
    "<strong>Queue:</strong> the orchestrator schedules the work.",
    "<strong>Render:</strong> each segment goes to its voice's engine. Segments already rendered and unchanged are kept.",
    "<strong>Bake:</strong> the segments are checked and joined into one chapter WAV.",
    "<strong>Assemble:</strong> the chapters are encoded and joined into one M4B."]),
  h2("Where progress comes from"),
  p("<strong>One progress service, not a guess per screen.</strong> Each step reports in, and every screen shows the same numbers and time estimate. See " + L("../architecture/progress.html", "Progress Services") + "."))

page("concepts/artifacts-recovery",
  "Artifacts, Reuse &amp; Recovery",
  "Why Studio decides what's done from validated audio, not from files that happen to exist.",
  "Studio decides what's finished by checking validated audio records, not by whether a file is sitting on disk. That's what makes reuse and recovery dependable.",
  glance([
    "Done means a <strong>validated artifact</strong>, not a file.",
    "Unchanged audio is <strong>reused</strong>.",
    "Work <strong>recovers</strong> after a restart.",
    "A re-render keeps the old audio until the new one is ready."]),
  h2("Validated, not just present"),
  p("<strong>A stray file doesn't mean a line is done.</strong> Studio records each finished piece of audio with its details and checks it. A half-written or out-of-date file is never mistaken for finished work."),
  h2("Reuse"),
  p("<strong>If a line hasn't changed, its audio is reused.</strong> Editing one line doesn't re-render the chapter. After you edit a rendered chapter, a preview shows which lines need a new render before anything happens."),
  h2("Recovery"),
  p("<strong>Studio checks its work when it starts.</strong> A chapter that was rendering when Studio closed picks up again and keeps the lines already done. Re-rendering a chapter keeps the old audio until the new audio is ready, so a failed or cancelled render loses nothing. See " + L("../operations/backups-recovery.html", "Backups &amp; Recovery") + "."))

# ============================ ENGINES ==========================================
page("engines/xtts",
  "Local Engine (XTTS)",
  "The private, local voice-cloning engine, and the only engine installed by default.",
  "XTTS is Studio's built-in engine: a voice-cloning engine that runs on your computer, with no account and no key.",
  glance([
    "The <strong>only engine installed by default</strong>.",
    "Runs locally: private and free to run.",
    "Clones a voice from samples into a reusable profile.",
    "Needs Apple Silicon on a Mac; an NVIDIA GPU makes it fast on a PC."]),
  h2("Why it's the default"),
  p("<strong>Local first means your audio never has to leave the machine.</strong> With XTTS you can make a whole audiobook with no account, no API key and no per-word cost."),
  h2("Hardware"),
  p("<strong>XTTS runs on the processor but is much faster on a GPU.</strong> On a Mac it needs Apple Silicon. Its model downloads the first time it's used; see " + L("../getting-started/first-run.html", "First Run") + "."),
  h2("The voice profile"),
  p("<strong>A clone is stored as a compact speaker profile</strong> built from your samples. That profile is what renders each line, and it lives with the variant, separate from the voice's name and tags."),
  h2("Licence"),
  p("<strong>The XTTS model is licensed for non-commercial use only.</strong> Check its terms before selling audio made with it."),
  h2("Getting good results"),
  p("<strong>Quality depends most on your samples.</strong> See " + L("voice-quality.html", "Voice Cloning Quality") + ", and " + L("engine-settings.html", "Engine Settings &amp; Verification") + " to set it up and test it."))

page("engines/voxtral",
  "Cloud Engines (Voxtral, ElevenLabs)",
  "Optional cloud engines you install from the Engines page and enable with your own API key.",
  "Cloud engines are optional. None come with Studio; you install one from the Engines page and give it your API key. The official ones are Voxtral (from Mistral) and ElevenLabs.",
  glance([
    "Installed from the <strong>Plugin Registry</strong> on the Engines page.",
    "Each needs <strong>your own API key</strong>.",
    "The text you render (and any reference audio) goes to the provider.",
    "Installs are pinned to a version the project has checked."]),
  h2("Installing one"),
  p("<strong>Open Engines, find it in the Plugin Registry, and press Install.</strong> Studio installs the exact version the project has checked. Then expand its card, add your key, and press <strong>Verify</strong>. Keys are masked and never shown in messages."),
  h2("Voxtral"),
  p("<strong>Uses a Mistral API key.</strong> Voices use reference audio or a saved voice id. It comes with a short sample voice so Verify works before you have any voices of your own."),
  h2("ElevenLabs"),
  p("<strong>Uses an ElevenLabs API key.</strong> Verify checks the key and shows how many characters your plan has left. When you make a voice, you pick one of your account's ready-made voices from a searchable list with a play button on each, or paste a voice id."),
  h2("Plain errors"),
  p("<strong>A wrong key, an empty plan, billing not set up, or too many requests at once</strong> each say so in plain words, followed by the provider's own message."),
  h2("What leaves your computer"),
  p("<strong>The text of each line it renders, and any reference audio that voice uses,</strong> go to the provider. See " + L("../overview/privacy-model.html", "Local-First &amp; Privacy") + "."),
  warn("check the provider's terms before using its audio. Studio shows you the facts; it isn't a legal review."),
  h2("If you uninstall one"),
  p("Voices assigned to it keep their settings and say the engine isn't installed. Install it again and they work."))

page("engines/composite",
  "Mixed-Engine Chapters",
  "One chapter, more than one engine.",
  "Because each voice has its own engine, one chapter can use several. Studio sends each line to the right engine and joins the results into one chapter.",
  glance([
    "Mix engines within one chapter.",
    "Each line renders on its own voice's engine.",
    "Shows in the queue as a Mixed Generation job."]),
  h2("When it happens"),
  p("<strong>Sometimes the best cast spans engines:</strong> a local narrator and one character from ElevenLabs, for example. You don't turn anything on; it happens when a chapter's voices use different engines."),
  h2("How it works"),
  p("<strong>Each segment renders on its assigned voice's engine, then the chapter is joined in order.</strong> Because completion is tracked per validated segment, audio from different engines assembles cleanly. Chapters made at different sample rates come out at the right speed and pitch."),
  note("In the queue this is a <strong>Mixed Generation</strong> job. Cancelling it tells the voice server to stop straight away."))

page("engines/engine-settings",
  "Engine Settings &amp; Verification",
  "Per-engine settings, Verify and Run Test, and engine status.",
  "Each engine brings its own settings and a self-check, so you can set it up and prove it works before you queue a book.",
  glance([
    "The settings form comes from the engine itself.",
    "<strong>Verify</strong> runs a real test render.",
    "Status says ready, needs setup, or not verified."]),
  h2("Settings"),
  p("<strong>Each engine describes its own settings</strong>, and the Engines page draws the form from that. Settings save all-or-nothing, and files holding API keys are readable only by you."),
  h2("Verify and Run Test"),
  p("<strong>Verify renders a short line to prove the engine works.</strong> Run it after setup or after changing a setting. <strong>Run Test</strong> plays a test sample, and its result is kept with the app's plugin data."),
  h2("Status"),
  p("<strong>Each engine shows a clear status</strong> (ready, needs setup, unverified) so you know what will happen before you queue anything. If an engine you turned on loses its verification (it was updated, or a setting changed), a notice at the top of the app names it and offers <strong>Verify now</strong>."),
  h2("Per-voice settings"),
  p("An engine can also offer settings for one voice, such as speed or model. Those appear in the " + L("../user-guide/voice-lab.html", "Voice Lab") + "."))

page("engines/voice-quality",
  "Voice Cloning Quality",
  "Why clones vary, and how to get a good one.",
  "A clone sounds like its samples. Feed it a noisy room and it learns the noisy room. A few habits make a big difference.",
  glance([
    "<strong>Samples matter most.</strong>",
    "Clean, consistent recordings clone best.",
    "Try variants and keep the winner."]),
  h2("Picking samples"),
  ul([
    "Clear speech with no background noise or music.",
    "The same tone, pace and microphone distance in each clip.",
    "Clips of 6 to 15 seconds; 10 to 15 clips in all.",
    "A handful of good clips beats a pile of noisy ones."]),
  h2("Recording"),
  p("<strong>Room echo, clipping and uneven levels all hurt.</strong> A quiet, soft room and a steady level go a long way. The Voice Lab has a recording guide and can record takes with cue cards."),
  h2("Variants and versions"),
  p("<strong>Build a variant and compare.</strong> Different samples or settings can sound quite different. Every rebuild keeps the previous version, so you can compare them side by side and promote the one you prefer."))

# ============================ UPDATES ==========================================
page("whats-new/migration",
  "Upgrading from 1.x",
  "What happens to a 1.x workspace when Studio 2.0 starts.",
  "Studio moves a 1.x workspace into the 2.0 layout by itself the first time it starts. Your books, chapters, audio and voices come along.",
  glance([
    "Books in the old flat folders move into the new layout at startup.",
    "Nothing is removed from the old place until the new copy is in place.",
    "Your speed calibration and render history are kept."]),
  h2("Books and audio"),
  p("<strong>Books stored in the old flat folders move into per-chapter folders when Studio starts.</strong> Studio begins serving once the move finishes, and the log says how many books need it. A chapter's audio record is updated when its file moves, so it still shows as rendered."),
  h2("Safety"),
  ul([
    "A file leaves the old place only once the new copy is in place.",
    "Anything that couldn't be moved stays where it was and is named in the log.",
    "A book whose settings file can't be read is skipped and left as it was."]),
  h2("Settings and history"),
  p("<strong>Your speed calibration is kept</strong>, and render history is imported once. Jobs queued while that happens are kept."),
  h2("Engines"),
  p("<strong>XTTS comes with Studio.</strong> Voxtral and ElevenLabs are separate installs from the Engines page. Voices assigned to them, and the keys you saved, are kept; until you install the engine, those voices say it isn't installed. Engines installed with pip are no longer found; reinstall them from the Engines page."),
  tip("Make a backup of any book you care about before upgrading. See " + L("../user-guide/backups-tab.html", "Backups") + "."))

page("whats-new/changelog",
  "Changelog",
  "Where to find the dated record of changes.",
  "Every change that affects how Studio behaves is recorded, by date, in the project's changelog.",
  glance([
    "Dated entries, newest first.",
    "Grouped by area: chapter editor, rendering, engines, voices and more.",
    "Kept in the repository wiki."]),
  h2("Where it lives"),
  p("<strong>The changelog is in the project wiki</strong> (<code>wiki/Changelog.md</code> in the repository). Each entry is dated and says what changed in plain words."),
  note("Releases also carry their own notes on GitHub."))

# ============================ REFERENCE ========================================
page("reference/glossary",
  "Glossary",
  "Short definitions for the words used across the handbook.",
  "Short definitions for the words you'll meet in Studio.",
  glance(["Content: book, chapter, segment.",
          "Voices: voice, variant, sample, engine.",
          "Work: task, job, artifact."]),
  h2("Content"),
  ul([
    "<strong>Book</strong> (or project): one audiobook and its settings.",
    "<strong>Chapter:</strong> a piece of text you render and assemble.",
    "<strong>Segment:</strong> one sentence or short passage, the unit Studio renders and you re-render.",
    "<strong>Narrator:</strong> the voice for every line no character claims.",
    "<strong>Character:</strong> a speaker with its own voice. A temp character belongs to one chapter.",
    "<strong>Lexicon:</strong> a book's list of pronunciation fixes."]),
  h2("Voices"),
  ul([
    "<strong>Voice:</strong> an identity you cast.",
    "<strong>Variant:</strong> one performance of a voice, with its own engine.",
    "<strong>Sample:</strong> audio a cloned variant is built from.",
    "<strong>Engine:</strong> the plugin that turns text into speech.",
    "<strong>Bundle:</strong> a portable folder for sharing a voice."]),
  h2("Chapter workspace"),
  ul([
    "<strong>Write, Cast, Revise, Listen:</strong> the four modes of a chapter.",
    "<strong>Stage view:</strong> the chapter as a play script.",
    "<strong>Bake:</strong> joining a chapter's segments into one WAV."]),
  h2("Work"),
  ul([
    "<strong>Task:</strong> a piece of work the orchestrator schedules.",
    "<strong>Job:</strong> a task in the queue.",
    "<strong>Artifact:</strong> validated output, with its details, that decides whether work is done.",
    "<strong>Assembly:</strong> building the final M4B."]))

page("reference/file-formats",
  "File Formats",
  "What Studio reads and writes.",
  "What goes in and what comes out, on one page.",
  glance(["Text in: .docx, .txt, .md, or pasted.",
          "Samples in: WAV.",
          "Out: WAV chapters, MP3 previews, M4B audiobooks."]),
  table(["What", "Formats"], [
    ["Chapter text in", "<code>.docx</code>, <code>.txt</code> (UTF-8), <code>.md</code>, or pasted text"],
    ["Voice samples in", "<code>.wav</code>"],
    ["Chapter audio", "WAV"],
    ["Voice previews and bundles", "MP3"],
    ["Finished audiobook", "<code>.m4b</code> (AAC, mono, 64 kbps)"],
    ["Book backup", "ZIP"]]),
  p("Word files come in as plain paragraphs, and Markdown marks such as <code>#</code> and <code>**</code> are dropped so they aren't read aloud. See " + L("../user-guide/audio-formats.html", "Audio Guidance &amp; Formats") + "."))

page("reference/ui-cheat-sheet",
  "UI Cheat Sheet",
  "Where things are and the shortcuts worth knowing.",
  "Where things live, and the keys that save you a click.",
  glance(["The left rail.",
          "The book tabs and chapter modes.",
          "Keyboard shortcuts."]),
  h2("The left rail"),
  table(["Group", "Pages"], [
    ["Studio", "Library, Voices, Queue"],
    ["Recent books", "The books you opened last"],
    ["Settings", "General, Engines, Outside apps, About"]]),
  h2("Inside a book"),
  ul([
    "<strong>Tabs:</strong> Book, Contents, Cast, Lexicon, Publish, Backups.",
    "<strong>Chapter modes:</strong> Write, Cast, Revise, Listen, plus Stage view."]),
  h2("Keys"),
  table(["Key", "Does"], [
    ["V", "Cast mode"],
    ["R", "Listen mode"],
    ["E", "Revise mode"],
    ["W", "Write mode"],
    ["Escape", "Close the top dialog (focus returns to the button that opened it)"],
    ["Option+Up / Option+Down", "Move the focused queue row"],
    ["Option+Q (Alt+Q)", "Open or close the queue panel"]]),
  note("Walkthroughs are in the " + L("../user-guide/project-workspace.html", "User Guide") + "."))

# ============================ USER GUIDE =======================================
page("user-guide/project-library",
  "Library",
  "Browse, create and manage your books.",
  "The Library is home base: every book lives here.",
  glance(["Every book, as cards or a list.",
          "Create a book with title, author, series and cover.",
          "Open, see details, or delete with Undo."]),
  h2("Browsing"),
  p("<strong>Books show as cards or as a list.</strong> Sort by last updated, date created, series or title."),
  h2("Creating a book"),
  p("<strong>Press <em>New Project</em> and give it a title, an author, a series if it has one, and a cover.</strong> These become the audiobook's details when you assemble it. The Series field suggests series you already have, and the next number in each, so you don't have to remember how you spelled book three."),
  h2("Opening, details, deleting"),
  p("<strong>Open a book to reach its tabs</strong> (" + L("project-workspace.html", "Book Tabs") + "). <em>Details</em> opens the book's Book tab. Deleting a book hides it at once and shows an Undo."),
  h2("An empty library"),
  p("A new library shows a three-step checklist: pick a voice, add a manuscript, render your first chapter."))

page("user-guide/project-workspace",
  "Book Tabs",
  "The six tabs of an open book.",
  "Open a book and you get six tabs. Each one owns a part of the book, and the book reopens on the one you used last.",
  glance(["Book, Contents, Cast, Lexicon, Publish, Backups.",
          "Each tab has its own address: <code>/book/&lt;id&gt;/&lt;tab&gt;</code>.",
          "The left rail lists the tabs and chapters while you're inside."]),
  h2("The tabs"),
  table(["Tab", "What it's for"], [
    ["<strong>Book</strong>", "Title, author, series, description, cover, and Continue listening."],
    ["<strong>" + L("chapters-tab.html", "Contents") + "</strong>", "Add, import, reorder and open chapters."],
    ["<strong>" + L("characters-tab.html", "Cast") + "</strong>", "The narrator and characters, with their voices."],
    ["<strong>Lexicon</strong>", "How this book's tricky words should be said."],
    ["<strong>" + L("assemblies-tab.html", "Publish") + "</strong>", "Assemble and download the audiobook."],
    ["<strong>" + L("backups-tab.html", "Backups") + "</strong>", "ZIP snapshots of the book."]]),
  h2("Book"),
  p("<strong>Edit the book's details and cover here.</strong> They travel into the finished audiobook. <em>Continue listening</em> picks up where you left off."),
  h2("Lexicon"),
  p("<strong>Teach the book how to say its words.</strong> If the narrator keeps calling your heroine the wrong name, add it here once and every chapter gets it right."),
  h2("Old links"),
  p("Old <code>/project/&lt;id&gt;</code> and <code>/chapter/&lt;id&gt;</code> links still open the matching tab or chapter."))

page("user-guide/chapters-tab",
  "Contents",
  "Add, import, reorder and manage a book's chapters.",
  "Contents is the book's table of contents, and the place to add chapters.",
  glance(["New chapter: start blank, upload or paste.",
          "Drop several .docx, .txt or .md files at once.",
          "A status orb on every chapter."]),
  h2("Adding chapters"),
  ul([
    "<strong>New chapter</strong> suggests the next chapter number and offers <em>Start blank</em> (opens in Write), <em>Upload</em> or <em>Paste</em>.",
    "<strong>Add chapters from files:</strong> drop several <code>.docx</code>, <code>.txt</code> or <code>.md</code> files on the sheet or the import bar. Each gets a row marked Ready, Reading or Not supported, and one button adds them all. Other file types are skipped with \"Use .docx, .txt or .md\"."]),
  h2("The status orb"),
  ul([
    "<strong>Blue arc:</strong> how much of the chapter's segments are rendered.",
    "<strong>Green check:</strong> the chapter WAV is rendered and matches the text.",
    "<strong>Gold:</strong> also encoded for the audiobook.",
    "<strong>Orange warning:</strong> the text or a voice changed, or a render was interrupted; it needs a rebuild."]),
  p("Click an orb (when the chapter isn't rendering) for quick actions such as queueing the rest of its segments."),
  h2("Reorder and manage"),
  p("<strong>Drag chapters into order;</strong> the order carries through to assembly. Each chapter's menu can queue it, export a video sample, download its audio, reset its audio, or delete it (with Undo). Word, character and length counts update as you edit."))

page("user-guide/characters-tab",
  "Cast",
  "The narrator and characters, their voices, and voice suggestions.",
  "The Cast tab is the book's call sheet: who speaks, in which voice, and how much.",
  glance(["The narrator first, then a row per character.",
          "Each row: voice, lines, words, chapters, and where its voice comes from.",
          "Suggest voices from your library."]),
  h2("The rows"),
  p("<strong>The narrator is always the first row.</strong> Every character follows, showing its voice, how many lines and words it has, the chapters it speaks in, and a label:"),
  ul([
    "<strong>Own voice:</strong> the character has its own voice.",
    "<strong>Inherited:</strong> it uses the narrator's voice.",
    "<strong>Temp:</strong> a temporary character made for one chapter."]),
  h2("Changing a voice"),
  p("<strong>Click a row to change its voice.</strong> The picker lists the voices your cast already uses first, then your library. Long libraries show 20 voices and a <em>Show all voices</em> row, and every voice has a play button."),
  h2("The row menu"),
  p("<strong>Rename, Suggest voices and Delete.</strong> Deleting a character hides it at once with an Undo."),
  h2("Suggest voices"),
  p("<strong>Studio ranks your library against the character</strong>, using voice tags, and gives a reason for each pick. You choose; it never assigns a voice by itself. Tagged voices get better suggestions. See " + L("../concepts/characters-narrators.html", "Characters &amp; Narrators") + "."))

page("user-guide/assemblies-tab",
  "Publish &amp; Export",
  "Assemble rendered chapters into a finished audiobook.",
  "Publish is the finish line: turn your rendered chapters into one audiobook file.",
  glance(["Pick the rendered chapters to include.",
          "Assemble one M4B with chapters, details and cover.",
          "Download, or delete with Undo."]),
  h2("Assembling"),
  p("<strong>Pick which rendered chapters to include, then assemble.</strong> Studio encodes each chapter once and joins them into an <strong>M4B</strong> with chapter titles, the book's details and its cover. Encodes are kept, so assembling again after a small fix is quick."),
  h2("Past assemblies"),
  p("<strong>Each assembly is listed with its date, length and size.</strong> Download it, or delete it (with Undo)."),
  h2("Cancelling and failures"),
  p("<strong>Cancelling stops the encoder and cleans up</strong> the unfinished file. A book appears in the list only when it's complete, and a failed build says why."))

page("user-guide/backups-tab",
  "Backups",
  "Save ZIP snapshots of a book.",
  "A backup is a ZIP snapshot of a book, for safekeeping or moving it elsewhere.",
  glance(["Save a backup with an optional comment.",
          "Include the rendered chapter audio, or not.",
          "Download, edit the comment, or delete with Undo."]),
  h2("Saving a backup"),
  p("<strong>Save a snapshot with an optional comment</strong> so you remember why. <em>Include audio</em> (on by default) adds the rendered chapter audio, but not the segment files. Large backups are written straight to disk, and titles in any alphabet work."),
  h2("Managing backups"),
  p("<strong>Each saved backup can be downloaded, have its comment edited, or be deleted</strong> (with Undo). See " + L("../operations/backups-recovery.html", "Backups &amp; Recovery") + " for the bigger picture."))

page("user-guide/chapter-editor",
  "Chapter Workspace",
  "Write, cast, revise and listen to a chapter, plus Stage view.",
  "The chapter workspace is where a chapter comes together. Four modes share one toolbar, and each chapter remembers the one you used last.",
  glance(["Write, Cast, Revise, Listen (keys W, V, E, R).",
          "Stage view reads the chapter as a play script.",
          "Autosave that never overwrites newer text.",
          "Failed lines say what broke and what to do."]),
  demo("chapter-editor"),
  h2("The four modes"),
  table(["Mode", "What it does"], [
    ["<strong>Write</strong> (W)", "Edit the chapter's text. In a chapter that is already cast or rendered, Write asks before it unlocks."],
    ["<strong>Cast</strong> (V)", "Pick a voice and paint it onto words, sentences or paragraphs. Add stage directions and performance cues."],
    ["<strong>Revise</strong> (E)", "Fix one line: edit it, split it in two, or render it again. The rest keeps its audio."],
    ["<strong>Listen</strong> (R)", "Play the chapter and follow along in the text. Add notes and session pins, and change the speed."]]),
  h2("Stage view"),
  p("<strong>The chapter as a play script:</strong> speaker names in capitals, variant names when a line isn't using the default, and stage directions in parentheses. It opens with a list of the chapter's voices, each with a play button."),
  h2("Saving"),
  p("<strong>The editor saves 1.5 seconds after you stop typing</strong>, and again when you leave the chapter or close the tab. If the chapter changed in another tab or window, it keeps what you typed, tells you, and offers <em>Load server copy</em> instead of overwriting either version."),
  h2("Editing a rendered chapter"),
  p("<strong>Before your changes apply, a preview lists what they affect:</strong> lines that lose their voice (and which character they had) and lines that need a new render. <em>Commit and Queue</em> saves and queues only those lines; <em>Commit Only</em> saves without rendering."),
  h2("When lines fail"),
  p("<strong>The workspace says how many lines failed and why</strong> (timed out, engine unavailable, the voice can't read the text) and offers the next step: retry only those lines, open the engine's settings, or switch voice. <em>Show failed lines</em> lists them, even after a reload."),
  h2("Pauses"),
  p("A <code>;</code> at the start or end of a line adds a short pause with XTTS (about 0.4 seconds each), so a title ending in <code>;;</code> gets a breath after it. A line that is only punctuation becomes a short silence instead of going to the engine."))

page("user-guide/voice-lab",
  "Voice Lab",
  "Create, build, test, version and share a voice.",
  "The Voice Lab is one page per voice. It's where a voice is born, tuned and, when it's ready, sent out into the world.",
  glance(["Create a voice on any installed engine.",
          "Samples, recordings or an engine's ready-made voices.",
          "Build, test, and keep every version.",
          "Export a bundle or publish to Hugging Face."]),
  demo("voice-lab"),
  h2("Making a voice"),
  ol([
    "On the Voices page, press <strong>New Voice</strong>, name it and pick an engine.",
    "Give it something to sound like: samples or in-app recordings for XTTS, a ready-made voice for ElevenLabs, or reference audio for Voxtral.",
    "<strong>Build</strong> it, then <strong>Test</strong> it on a passage.",
    "Add variants for other moods or styles."]),
  h2("What else is here"),
  ul([
    "Rename the voice, change its picture, edit its tags.",
    "Add, rename, star (default) and delete variants.",
    "Add, reorder and remove samples, or record takes with cue cards.",
    "Change the test passage, or let <em>Suggest from voice qualities</em> offer one.",
    "Per-voice engine settings, when the engine has them.",
    "Set it as the app's default voice.",
    "Export it as a bundle, publish it to Hugging Face, or delete it (with Undo)."]),
  h2("Version history"),
  p("<strong>Every rebuild keeps the previous version.</strong> Compare an older one side by side with the current one and <em>Promote</em> it if it sounds better. Promoting copies files; nothing re-renders."),
  p("Quality depends on samples. See " + L("../engines/voice-quality.html", "Voice Cloning Quality") + "."))

page("user-guide/voice-tags-icons",
  "Voice Icons &amp; Tags",
  "Pictures, tags, search and Hugging Face sharing for voices.",
  "Pictures and tags turn a pile of voices into a library you can actually search.",
  glance(["A square picture for every voice.",
          "Eleven attributes plus free tags.",
          "Search and filter by tag.",
          "Find and publish voices on Hugging Face."]),
  h2("Pictures"),
  p("<strong>Give each voice a square picture.</strong> Studio offers a crop step if yours isn't square. <em>Copy icon prompt</em> copies an image prompt in the house avatar style, with the voice's description filled in."),
  h2("Tags"),
  p("<strong>Eleven attributes, three of them required:</strong> class, gender and age. The others (accent, language, style, tone, timbre, pace, use case and quality) are optional, and you can add free tags such as <code>cowboy</code>. A voice missing a required attribute shows a <em>Not tagged</em> chip. Variants can carry their own performance tags too."),
  h2("Search and suggestions"),
  p("<strong>Filter the Voices page by tag.</strong> Tags also power <em>Suggest voices</em> on the Cast tab."),
  h2("Hugging Face"),
  p("<strong>The Discover tab on the Voices page searches Hugging Face</strong> for voices tagged <code>audiobook-studio-voice</code>. Each shows its licence before you import it; a restrictive licence gets a warning. To publish your own, add a Hugging Face token with write access in Settings, then use <em>Publish to Hugging Face</em> in the Voice Lab."))

page("user-guide/processing-queue",
  "Queue &amp; Activity",
  "Watch and control background rendering and assembly.",
  "The queue is mission control for background work: what's running, what's next, and how long it'll take.",
  glance(["The queue drawer from any page, and the Activity page.",
          "Live progress and time estimates.",
          "Reorder, pause, cancel, retry, remove with Undo.",
          "Recovers after a restart."]),
  demo("processing-queue"),
  h2("Where to look"),
  p("<strong>The queue button in the top bar opens the drawer</strong> from any page: what's processing now, what's up next, and recent history. <strong>Activity</strong> in the left rail is the full page, with stats."),
  h2("What rows say"),
  ul([
    "<strong>Queued</strong> and <strong>Waiting to start</strong> (held until the queue resumes or the voice server is ready).",
    "<strong>Running</strong>, with progress and a time estimate.",
    "<strong>Done</strong> in green, <strong>Failed</strong> in red with the reason, <strong>Cancelled</strong> in grey with where it stopped (\"Stopped at 12 of 40 segments\")."]),
  h2("Controls"),
  ul([
    "Drag rows to reorder, or focus one and press Option+Up or Option+Down.",
    "Pause keeps every waiting chapter; Resume starts them again.",
    "Cancel a job, retry a failed one, or remove a row (with Undo).",
    "Clear completed jobs or the whole history."]),
  h2("Progress"),
  p("<strong>Progress comes from one service</strong>, so every screen agrees. Bars move smoothly between updates, and the clock starts when the engine starts speaking, not while it loads. See " + L("../architecture/progress.html", "Progress Services") + "."),
  h2("After a restart"),
  p("<strong>A chapter that was rendering picks up again</strong> and keeps the lines already done. If the queue was paused, chapters stay parked until you resume."))

page("user-guide/settings",
  "Settings: General, Engines, Outside apps, About",
  "App settings, engine management and the outside API.",
  "Studio keeps its controls in the Settings group at the bottom of the sidebar, laid out like System Settings on a Mac: General for the app, Engines for voice engines, Outside apps for the outside API, and About.",
  glance(["General: theme, defaults, rendering, LAN access, developer mode.",
          "Engines: turn engines on, add, configure, verify and test.",
          "Outside apps: turn on the outside API and manage its key."]),
  h2("General"),
  ul([
    "<strong>Theme:</strong> System, Light or Dark. This is the only place to change it.",
    "<strong>Default engine</strong> and <strong>Default voice:</strong> the last stop when Studio picks a voice.",
    "<strong>Stability mode:</strong> a more careful text cleanup before rendering.",
    "<strong>Parallel rendering:</strong> how many segments render at once, with a comfortable number and a most Studio allows, based on free memory. <em>Use automatic</em> hands the choice back to Studio.",
    "<strong>LAN access:</strong> lets other devices on your network make changes. Only the computer running Studio can turn it on.",
    "<strong>Hugging Face token:</strong> for publishing voices.",
    "<strong>Developer mode:</strong> adds the Developer pane and debug copy buttons."]),
  p("<strong>About</strong> shows the version and loaded engines, the production tally with <em>Reset tally</em>, diagnostics (addresses and the TTS server, with Restart), and the credits and licences."),
  h2("Engines"),
  p("<strong>Your engines come first</strong>, each a row with its status, an on switch and an arrow; click a name for its settings, <em>Verify</em>, <em>Run Test</em>, how many segments it renders at once, calibration reset and Uninstall. When no engine is on, a note at the top offers one button to fix it. <em>Available to add</em> lists the official engines you don't have, with <em>Get</em>, and takes a GitHub link for a community engine. The engine server and its Restart come last. The <em>...</em> menu holds Import plugin file, Refresh plugins (it never stops a render), diagnostics and Module settings. See " + L("../engines/engine-settings.html", "Engine Settings &amp; Verification") + " and " + L("../plugin-sdk/install-import.html", "Installing Engines") + "."),
  h3("Adding an engine from the official list"),
  ol([
    "Under <em>Available to add</em>, press <strong>Get</strong> next to the engine.",
    "Studio fetches the exact version the project has checked. The <em>Trust this plugin?</em> dialog shows its name, source, version and dependencies, marked <strong>Official</strong>.",
    "Press <strong>Install Plugin</strong>."]),
  h3("Adding an engine from a GitHub link"),
  ol([
    "Paste the repository's address into <em>Install from GitHub</em>, such as <code>https://github.com/owner/repo</code>, and press <strong>Install</strong>. Only plain github.com repository links work; a trailing <code>.git</code> is fine.",
    "The same dialog appears, marked <strong>Community</strong>: not reviewed, and it installs the latest code. Pasting an official engine's link still installs its checked version.",
    "Press <strong>Install Plugin</strong>, or <strong>Cancel</strong> to throw the download away."]),
  p("<strong>Then get it ready.</strong> Open the new engine's settings and fill in what it asks for (cloud engines need an API key); press <em>Install Deps</em> if its settings offer it. Press <em>Verify</em>: a new engine can't be turned on until it passes. Then turn on its switch."),
  h2("Outside apps"),
  p("<strong>Turn on <em>Allow outside apps</em> to start the TTS Gateway API.</strong> Turning it on makes an access key (masked, with Show, Copy key and Reset key). A <em>Status</em> row shows what the server answers without your key. See " + L("../api/overview.html", "Gateway Overview") + "."))

page("user-guide/audio-formats",
  "Audio Guidance &amp; Formats",
  "What goes in, what comes out, and how to keep quality high.",
  "What goes in, what comes out, and a few habits that keep the audio clean.",
  glance(["Chapters render as WAV; previews are MP3; books are M4B.",
          "XTTS takes up to 500 characters per segment.",
          "Pause marks and punctuation-only lines."]),
  h2("Formats"),
  p("<strong>Chapters render as WAV, voice previews are saved as MP3, and finished books are M4B</strong> (AAC, mono, 64 kbps). MP3 is only made when you ask for it. See " + L("../reference/file-formats.html", "File Formats") + "."),
  h2("Long sentences"),
  p("<strong>XTTS takes up to 500 characters per segment.</strong> Longer sentences are split at natural breaks. If one comes out garbled or cut off, split it in Revise or add a full stop."),
  h2("Pauses"),
  p("<strong>A <code>;</code> at the start or end of a line adds a short pause</strong> with XTTS. In the middle of a sentence it pauses only when each side has at least three words. A line that is only punctuation becomes about 0.65 seconds of silence."),
  h2("Samples"),
  p("Voice samples are WAV files. See " + L("../engines/voice-quality.html", "Voice Cloning Quality") + "."))

page("user-guide/troubleshooting",
  "Troubleshooting &amp; FAQ",
  "Common problems and how to clear them.",
  "Something acting possessed? Start here.",
  glance(["Failed renders and retries.",
          "Voices that sound off.",
          "Missing cloud engines.",
          "Phones that can look but not touch."]),
  h2("A render failed"),
  p("<strong>Read the row in the " + L("processing-queue.html", "queue") + "</strong>, or the failed-lines note in the chapter, which says why and offers the next step. Common causes: the engine isn't installed or verified, a cloud engine refused the key or ran out of plan, or the disk is full. The full details are in <code>logs/studio.log</code> under the reference code in the message."),
  h2("A voice sounds off"),
  p("<strong>It's usually the samples.</strong> Try cleaner ones, rebuild, and compare with version history. See " + L("../engines/voice-quality.html", "Voice Cloning Quality") + "."),
  h2("No Voxtral or ElevenLabs"),
  p("<strong>Install it from the Plugin Registry on the Engines page, then add your key.</strong> Voices already set to it keep their settings and work again once it's installed. See " + L("../engines/voxtral.html", "Cloud Engines") + "."),
  h2("A phone can look but not change anything"),
  p("<strong>Turn on LAN Access</strong> in Settings, from the computer running Studio."),
  h2("The browser shows a refused-host page"),
  p("<strong>Studio only answers to its own names</strong> (localhost, IP addresses, this computer's name). Add other names to <code>allowed_hosts</code> in your settings, or set <code>AUDIOBOOK_STUDIO_ALLOWED_HOSTS</code>. See " + L("../operations/headless-lan.html", "Headless &amp; LAN Exposure") + "."))

# ============================ PLUGIN SDK =======================================
page("plugin-sdk/overview",
  "Plugin Architecture",
  "How engines plug into Studio through the managed TTS Server.",
  "Every engine is a plugin. Plugins run inside the managed TTS Server behind one small contract, so Studio never needs to know an engine's insides.",
  glance([
    "An engine is a folder under <code>tts_engines/</code>.",
    "It runs in the <strong>TTS Server</strong>, apart from the app.",
    "What it can do is <strong>declared</strong> in its manifest.",
    "The built-in engine uses the same path as everyone else's."]),
  h2("Folders and discovery"),
  p("<strong>An engine is a self-contained folder</strong> named <code>tts_&lt;engine_id&gt;</code>. The TTS Server scans <code>tts_engines/</code> at startup, validates each manifest, and registers what passes. Plugins install as folders only; pip entry points aren't read."),
  h2("Who owns what"),
  p("<strong>Studio owns storage and scheduling; the plugin owns making speech.</strong> A plugin doesn't import Studio's code or write outside its own folder, its plugin-data folder, and the output path it's given. It reaches Studio through a context object instead. See " + L("plugin-context.html", "Plugin Context Contract") + "."),
  h2("Declared, not special-cased"),
  p("<strong>What an engine can do comes from its manifest:</strong> chunk limits, progress patterns, features, resources and settings. Adding an engine never means adding engine-specific branches to Studio. See " + L("manifest.html", "manifest.json Reference") + " and " + L("engine-contract.html", "Engine Contract &amp; Hooks") + "."))

page("plugin-sdk/anatomy",
  "Anatomy of a Plugin",
  "The files that make up a plugin folder.",
  "A plugin is a small folder (often its own repo) with a predictable layout.",
  glance([
    "<code>manifest.json</code> and the engine class.",
    "<code>settings_schema.json</code> for the settings form.",
    "<code>requirements.txt</code> for dependencies.",
    "<code>tests/</code> travels with the plugin."]),
  h2("Layout"),
  pre("tts_<engine_id>/\n"
      "  manifest.json        # identity, versions, capabilities, behavior\n"
      "  interface.py         # the StudioTTSEngine implementation\n"
      "  settings_schema.json # JSON Schema for the settings form\n"
      "  requirements.txt     # runtime dependencies\n"
      "  README.md            # what it is and how to set it up\n"
      "  tests/               # plugin tests and fixtures"),
  h2("Why self-contained"),
  p("<strong>Everything an engine needs lives in its folder</strong>, so it can live in its own GitHub repo and install from there. Voxtral and ElevenLabs work this way. See " + L("template.html", "Using the Template") + " to start one."),
  note("Model weights aren't committed. They download the first time they're needed, which keeps the repo small."))

page("plugin-sdk/manifest",
  "manifest.json Reference",
  "The manifest fields and what they control.",
  "The manifest is the engine's contract with Studio. It is read and validated before any of the plugin's code runs.",
  glance([
    "Identity: <code>engine_id</code>, <code>display_name</code>, <code>version</code>, <code>entry_class</code>.",
    "Version gates: <code>min_studio</code>, <code>sdk_version</code> and the contract versions.",
    "Capabilities, languages and resources.",
    "A <code>behavior</code> block that drives Studio's handling."]),
  h2("Core fields"),
  table(["Field", "Purpose"], [
    ["<code>engine_id</code>", "Stable id; the folder is <code>tts_&lt;engine_id&gt;</code>."],
    ["<code>display_name</code>", "The name shown in Studio."],
    ["<code>version</code>", "The plugin's own version."],
    ["<code>entry_class</code>", "Where the engine class lives, such as <code>interface:MyEngine</code>."],
    ["<code>min_studio</code>", "The oldest Studio it runs on. A newer requirement is refused with a clear message."],
    ["<code>studio_tts_manifest</code>, <code>contract_version</code>, <code>sdk_version</code>, <code>settings_schema_version</code>, <code>event_envelope_version</code>", "The versions of each contract it was written against, checked at load."],
    ["<code>capabilities</code>", "Must include <code>synthesis</code>; may add <code>preview</code>, <code>voice_cloning</code>."],
    ["<code>languages</code>", "Languages it speaks."],
    ["<code>resource</code>", "<code>gpu</code>, <code>vram_mb</code>, <code>cpu_heavy</code>, for scheduling."],
    ["<code>local</code>, <code>cloud</code>, <code>network</code>", "Whether it runs locally and whether it calls out."]]),
  h2("Behavior block"),
  p("<strong><code>behavior</code> holds what Studio would otherwise special-case:</strong> <code>text_chunk_limit</code> and <code>text_split_target</code>, a <code>progress_pattern</code>, <code>features</code> (such as <code>stock_voices</code>), <code>sanitize_categories</code> and more. See " + L("behavior-metadata.html", "Behavior Metadata") + "."),
  h2("Optional blocks"),
  p("<strong><code>distribution</code></strong> names the plugin's repository. <strong><code>dependency_check</code></strong> set to <code>external</code> tells Studio the engine manages its own environment, as XTTS does."))

page("plugin-sdk/engine-contract",
  "Engine Contract &amp; Hooks",
  "The methods Studio expects an engine to implement.",
  "An engine implements a small, published contract: five required methods and a few optional ones.",
  glance([
    "<code>info / check_env / check_request / synthesize / settings_schema</code>.",
    "Optional: <code>preview</code>, <code>check_output</code>, <code>shutdown</code>.",
    "Signatures are checked when the plugin loads."]),
  h2("The five required methods"),
  pre("class MyEngine(StudioTTSEngine):\n"
      "    def info(self): ...             # metadata for the registry\n"
      "    def check_env(self): ...        # can this engine run here?\n"
      "    def check_request(self, req): ...  # check a request before running it\n"
      "    def synthesize(self, req): ...  # write audio to req.output_path\n"
      "    def settings_schema(self): ...  # JSON Schema for the settings form"),
  h2("Optional overrides"),
  ul([
    "<code>preview(req)</code>: a quick preview (defaults to <code>synthesize</code>).",
    "<code>check_output(req, result)</code>: reject bad audio with a reason (defaults to accepting it).",
    "<code>shutdown()</code>: clean up on unload (defaults to doing nothing)."]),
  p("An engine with ready-made voices declares the <code>stock_voices</code> feature and lists them with <code>list_voices(settings)</code>."),
  h2("Rules"),
  p("<strong>Engines run in the TTS Server, not the app.</strong> Don't import app modules, start background threads at import, or write outside the plugin's folders and the output path. Voice building goes through the same contract."))

page("plugin-sdk/behavior-metadata",
  "Behavior Metadata",
  "Driving Studio's handling of an engine from manifest data.",
  "Instead of Studio special-casing each engine, engines describe their behavior as data. Studio reads it and adapts.",
  glance([
    "Chunk limit and split target.",
    "Progress parsed from a declared pattern.",
    "Features, text cleanup and per-voice settings.",
    "Settings forms drawn from JSON Schema."]),
  h2("Text chunks"),
  p("<strong><code>text_chunk_limit</code> and <code>text_split_target</code></strong> tell Studio how long a segment may be for this engine. XTTS declares 500 and 450."),
  h2("Progress"),
  p("<strong>A <code>progress_pattern</code> turns engine output into progress.</strong> Timing markers tell Studio when the model starts loading and when speech actually starts, so estimates don't count load time."),
  h2("Features and cleanup"),
  p("<strong><code>features</code> lists what the engine supports</strong> (segment rendering, voice cloning, stock voices and so on), and <code>sanitize_categories</code> picks which text cleanups apply."),
  h2("Settings"),
  p("<strong>The settings form is drawn from <code>settings_schema.json</code></strong>. A property marked <code>secret</code> is masked everywhere Studio shows it. The schema can add help links with <code>x-ui.links</code>. See " + L("manifest.html", "manifest.json Reference") + "."))

page("plugin-sdk/compatibility",
  "Compatibility &amp; Versioning",
  "How Studio checks a plugin matches what it supports before loading it.",
  "Studio checks a plugin's versions and method signatures when it loads, so an incompatible plugin fails early with a clear reason instead of halfway through a chapter.",
  glance([
    "<code>min_studio</code> against this Studio's version.",
    "<code>sdk_version</code>: same major, minor no newer than installed.",
    "Contract versions must match.",
    "Required method signatures are checked."]),
  h2("What's checked"),
  ul([
    "<strong><code>min_studio</code>:</strong> a plugin that needs a newer Studio is refused; the engine card names both versions.",
    "<strong><code>sdk_version</code>:</strong> the major must match the installed SDK; the minor must be the same or older.",
    "<strong>Contract versions</strong> (<code>studio_tts_manifest</code>, <code>contract_version</code>, <code>settings_schema_version</code>, <code>event_envelope_version</code>) must be a version Studio knows.",
    "<strong>Methods:</strong> the five required methods (and any optional ones the plugin overrides) must have the expected signatures."]),
  h2("When"),
  p("<strong>At load, and before install.</strong> A zip or GitHub install is checked the same way before anything is unpacked into place."))

page("plugin-sdk/plugin-context",
  "Plugin Context Contract",
  "How a plugin reaches Studio's services without importing Studio.",
  "A plugin gets what it needs from Studio through a context object, never by importing Studio's internals.",
  glance([
    "Plugin code imports <code>studio_plugin_sdk</code>, not <code>app</code>.",
    "The context offers progress, voice, settings and bridge helpers.",
    "Storage stays Studio's job."]),
  h2("Why"),
  p("<strong>An engine that doesn't import Studio can live in its own repo</strong> and be tested on its own. Shipped plugins have no <code>app.*</code> imports, and a check in CI keeps it that way."),
  h2("What the context offers"),
  ul([
    "Progress and queue updates (job progress, segment started and saved).",
    "Voice lookups (a profile's samples, folder and settings).",
    "Chapter segments and chunk groups.",
    "A read of one host setting, the book's lexicon, and the plugin's own data folder.",
    "A way to render through the VoiceBridge.",
    "A cancel check."]),
  p("The SDK also ships a <strong>fake context</strong>, so handlers can be tested without Studio. See " + L("testing.html", "Testing Your Plugin") + "."))

page("plugin-sdk/standalone-repos",
  "Standalone Engine Repos",
  "Engines that live in their own repositories.",
  "An engine can live in its own repository and install into Studio from there. The official cloud engines do.",
  glance([
    "Voxtral and ElevenLabs live in their own repos.",
    "Official installs are pinned to a checked commit.",
    "The same folder works in Studio and in its own tests."]),
  h2("Official engines"),
  p("<strong>Voxtral and ElevenLabs live in their own <code>senigami/studio-tts-*</code> repositories.</strong> Studio's official registry names each one and pins the exact commit the project has checked, and CI checks those pins."),
  h2("Your own"),
  p("<strong>Put your engine folder in its own repo</strong> and anyone can install it from the Engines page by pasting the link. It installs as a community plugin, at the latest code."),
  note("Step by step, including the manifest, <code>built_in</code> and how a registry pin works: <code>docs/plugin-sdk/publishing-a-plugin.md</code>."))

page("plugin-sdk/dev-mode",
  "Studio Dev Mode Preview",
  "Previewing a plugin inside Studio while you build it.",
  "Developer Mode adds a dev panel to engine cards, so you can see and drive a plugin inside Studio while you build it.",
  glance([
    "Turn on Developer Mode in Settings.",
    "Engine cards gain a dev panel.",
    "Run the plugin's scenario fixtures."]),
  h2("Turning it on"),
  p("<strong>Settings &gt; General &gt; Developer Mode.</strong> It also shows the Developer tab and debug copy buttons."),
  h2("The dev panel"),
  p("<strong>On the Engines page, an engine card shows a dev console</strong> that lists the plugin's scenarios and runs them, so you can check behavior without a full render."))

page("plugin-sdk/install-import",
  "Installing Engines",
  "Installing engines from the registry, a GitHub link, or a zip.",
  "Engines install from the Engines page in three ways. Each shows you what you're installing before any code runs.",
  glance([
    "<strong>Available to add:</strong> official engines with <em>Get</em>, pinned.",
    "<strong>Install from GitHub:</strong> paste a repo link.",
    "<strong>Import plugin file</strong> (in the <em>...</em> menu) for a zip, offline or private.",
    "Refresh picks up changes without stopping a render."]),
  h2("Available to add"),
  p("<strong>Official engines install at the exact commit the project has checked.</strong> Press <em>Get</em>. Engines you already have are listed with your installed engines instead."),
  h2("Install from GitHub"),
  p("<strong>Paste a <code>https://github.com/&lt;owner&gt;/&lt;repo&gt;</code> link.</strong> Studio accepts only plain github.com repository links, clones the repo into a staging folder, refuses it if it contains symlinks, and validates the manifest. A community plugin isn't reviewed and installs the latest code. Pasting an official engine's link still installs its pinned commit."),
  h2("Import a zip"),
  p("<strong>Choose <em>Import plugin file</em> from the <em>...</em> menu and pick a plugin zip.</strong> Names are checked before anything is unpacked, and the manifest is validated the same way."),
  h2("The confirmation"),
  p("<strong>Before install, the <em>Trust this plugin?</em> dialog shows the engine's name, version, source and every dependency.</strong> A GitHub install is marked Official or Community. Dependencies that download from a web address are marked REMOTE. Nothing is installed until you press <em>Install Plugin</em>."),
  warn("plugins aren't sandboxed. They run with Studio's access to your files and network. Only install plugins from sources you trust."),
  h2("Refresh and uninstall"),
  p("<strong>Refresh plugins</strong> (in the <em>...</em> menu) loads new plugins and drops deleted ones; engines that stay installed keep running. <strong>Uninstall</strong> removes an engine and its test result; voices assigned to it keep their settings."))

page("plugin-sdk/template",
  "Using the Template",
  "Start from the bundled engine template.",
  "Don't start from a blank page. Copy the template and fill in the gaps.",
  glance([
    "Copy the engine template.",
    "Edit the manifest and settings schema.",
    "Implement the five methods and run the contract test."]),
  h2("Steps"),
  ol([
    "Copy the template (<code>docs/plugin-sdk/plugin-template/</code>, or <code>design-docs/specs/engine-bundle-template/</code>) into a <code>tts_&lt;id&gt;</code> folder.",
    "Edit <code>manifest.json</code>: id, entry class, versions, capabilities, behavior.",
    "Describe options in <code>settings_schema.json</code> and dependencies in <code>requirements.txt</code>.",
    "Implement <code>info</code>, <code>check_env</code>, <code>check_request</code>, <code>synthesize</code> and <code>settings_schema</code>.",
    "Run the contract test, then put the folder in its own repo to share it."]),
  p("See " + L("engine-contract.html", "Engine Contract &amp; Hooks") + " and " + L("testing.html", "Testing Your Plugin") + "."))

page("plugin-sdk/testing",
  "Testing Your Plugin",
  "Keeping tests and fixtures with the plugin.",
  "Tests travel with the plugin, so an engine proves itself wherever it lives.",
  glance([
    "Tests live in the plugin's <code>tests/</code> folder.",
    "A contract test checks the required methods.",
    "A fake context stands in for Studio."]),
  h2("Plugin tests"),
  p("<strong>Keep tests in the plugin folder.</strong> pytest picks them up with the app's tests, so the engine is checked in place."),
  h2("The contract test"),
  p("<strong>A contract test confirms the engine has the required methods</strong> and behaves as the contract says. It's the quickest way to catch a broken plugin."),
  h2("Without Studio"),
  p("<strong>The SDK's fake context</strong> lets you test handlers that report progress or look up voices, without running Studio."))

page("plugin-sdk/submission",
  "Submission Guidelines",
  "What a plugin needs before it's shared.",
  "Sharing an engine? Here's the bar it should clear.",
  glance([
    "Safe: stays in its lane and says what it sends.",
    "Stable and honest about resources.",
    "Self-contained and licensed."]),
  h2("Safety"),
  p("<strong>Engines run code, so safety comes first.</strong> No app imports, no writes outside the allowed folders, and a clear note of any network use."),
  h2("Stability"),
  p("<strong>It should work reliably and not hog the machine.</strong> Declare an honest resource profile so scheduling can plan around it."),
  h2("Self-contained and licensed"),
  p("<strong>Everything in the repo, with a clear licence.</strong> Tests included, weights downloaded on first use, licence named in the manifest."),
  note("Full guidelines: <code>docs/plugin-sdk/plugin-submission-guidelines.md</code>."))

# ============================ TTS GATEWAY API ==================================
page("api/overview",
  "Gateway Overview &amp; Enabling",
  "Use Studio as a local text-to-speech backend over HTTP.",
  "The gateway turns Studio into a local text-to-speech backend your own tools can call over HTTP, through the engines you've installed.",
  glance([
    "A local HTTP API under <code>/api/v1/tts</code>.",
    "Off until you turn it on in Settings, Outside apps.",
    "OpenAPI docs at <code>/api/v1/tts/docs</code>, behind the same key."]),
  h2("What it is"),
  p("<strong>It exposes rendering over HTTP</strong>, so scripts and apps can make speech through Studio's engines. API jobs share the queue with Studio's own work."),
  h2("Turning it on"),
  p("<strong>Open Settings, Outside apps and turn on <em>Allow outside apps</em>.</strong> That makes an access key. The key is masked until you press Show; <em>Reset key</em> makes a new one and stops the old one. Only the computer running Studio can show or change it."),
  p("The interactive docs are at <code>/api/v1/tts/docs</code> and the schema at <code>/api/v1/tts/openapi</code>. Both need the key, like every other route."),
  note("The endpoint pages are precise enough to hand to your own assistant to build an integration."))

page("api/auth",
  "Authentication &amp; Rate Limiting",
  "The key, the rate limit, and using the API from other machines.",
  "Every gateway route needs the key, and every caller is rate-limited.",
  glance([
    "Bearer key on every request.",
    "A per-address rate limit (429 when exceeded).",
    "No keyless mode."]),
  h2("The key"),
  p("<strong>Send <code>Authorization: Bearer &lt;key&gt;</code> on every call.</strong> There's no keyless mode."),
  pre("curl -H \"Authorization: Bearer $STUDIO_API_KEY\" \\\n     http://127.0.0.1:8123/api/v1/tts/engines"),
  h2("Rate limit"),
  p("<strong>Each caller address gets 30 requests a minute.</strong> More than that and the gateway answers 429."),
  h2("From other machines"),
  p("<strong>Studio listens on your network by default</strong>, so other machines can reach the gateway with the key. Consider a reverse proxy with TLS for anything beyond your own network. See " + L("../operations/headless-lan.html", "Headless &amp; LAN Exposure") + "."))

page("api/endpoints",
  "Endpoints Reference",
  "The routes under /api/v1/tts.",
  "The gateway is small. These are the routes.",
  glance([
    "List engines.",
    "Synthesize and preview.",
    "Poll a job and fetch its audio."]),
  h2("Routes"),
  table(["Method and path", "Purpose"], [
    ["<code>GET /api/v1/tts/engines</code>", "List installed engines."],
    ["<code>GET /api/v1/tts/engines/{id}</code>", "Details for one engine."],
    ["<code>POST /api/v1/tts/synthesize</code>", "Render text (inline or queued)."],
    ["<code>POST /api/v1/tts/preview</code>", "A quick preview; always inline, under 500 characters."],
    ["<code>GET /api/v1/tts/jobs/{id}</code>", "A queued job's status and progress."],
    ["<code>GET /api/v1/tts/jobs/{id}/audio</code>", "Download a finished job's audio."]]),
  h2("Synthesize body"),
  table(["Field", "Meaning"], [
    ["<code>engine_id</code>", "Required. Which engine, such as <code>xtts</code>."],
    ["<code>text</code>", "Required. Up to 100,000 characters."],
    ["<code>voice_ref</code>", "A voice profile name (or reference audio)."],
    ["<code>language</code>", "Defaults to <code>en</code>."],
    ["<code>output_format</code>", "<code>wav</code> (default), <code>mp3</code>, <code>ogg</code> or <code>flac</code>."],
    ["<code>settings</code>", "Engine-specific overrides."]]),
  p("See " + L("sync-vs-queued.html", "Inline vs Queued + Polling") + " and " + L("examples.html", "Examples") + "."))

page("api/sync-vs-queued",
  "Inline vs Queued + Polling",
  "Short text comes back inline; long text becomes a job you poll.",
  "Length decides: short text comes straight back as audio, long text becomes a job you poll.",
  glance([
    "Under 500 characters: audio in the response.",
    "500 or more: a job id and a poll URL.",
    "Poll until done, then download."]),
  h2("Inline"),
  p("<strong>Under 500 characters, the response is the audio file.</strong> If the queue is paused, an inline request gets 503 with a note to resume; if it takes too long, 504."),
  h2("Queued"),
  p("<strong>At 500 characters or more, you get a job.</strong> Poll it until <code>status</code> is <code>done</code>, then download from <code>download_url</code>."),
  pre("POST /api/v1/tts/synthesize    -> {\"job_id\": \"api_ab12cd34\", \"status\": \"queued\", \"poll_url\": \"/api/v1/tts/jobs/api_ab12cd34\"}\n"
      "GET  /api/v1/tts/jobs/{id}      -> {\"job_id\": \"...\", \"status\": \"running\", \"progress\": 0.4, ...}\n"
      "GET  /api/v1/tts/jobs/{id}      -> {\"status\": \"done\", \"download_url\": \"/api/v1/tts/jobs/{id}/audio\", ...}\n"
      "GET  /api/v1/tts/jobs/{id}/audio -> the audio file"))

page("api/priority",
  "Priority Policies",
  "How API jobs share the queue with Studio's own work.",
  "When your renders and API callers both want an engine, a priority setting decides who goes first.",
  glance([
    "<code>api_priority_mode</code> in Studio's settings sets the mode.",
    "<code>studio_first</code> (default), <code>equal</code>, <code>api_first</code>.",
    "The order is strict."]),
  h2("The modes"),
  table(["Mode", "Behavior"], [
    ["<code>studio_first</code>", "Your own renders go first (the default)."],
    ["<code>equal</code>", "First come, first served."],
    ["<code>api_first</code>", "API jobs go first, for backend-style use."]]),
  h2("Setting it"),
  p("<strong>The mode is <code>api_priority_mode</code> in Studio's settings</strong>, stored in <code>state.json</code>. There's no control for it in the app. The order is strict: under <code>studio_first</code>, a gateway job waits until no Studio job is waiting."))

page("api/examples",
  "Examples",
  "curl calls to copy and paste.",
  "Calls you can copy, paste, or hand to your own assistant to wire up.",
  glance([
    "List engines.",
    "Render a short line.",
    "Queue, poll and download a long one."]),
  h2("List engines"),
  pre("curl -H \"Authorization: Bearer $KEY\" \\\n     http://127.0.0.1:8123/api/v1/tts/engines"),
  h2("A short line"),
  pre("curl -X POST http://127.0.0.1:8123/api/v1/tts/synthesize \\\n  -H \"Authorization: Bearer $KEY\" -H \"Content-Type: application/json\" \\\n  -d '{\"engine_id\": \"xtts\", \"text\": \"Chapter one.\", \"voice_ref\": \"Gravel Road\"}' \\\n  -o chapter-one.wav"),
  h2("A long passage"),
  pre("# 500+ characters returns {\"job_id\": \"api_ab12cd34\", \"status\": \"queued\", \"poll_url\": \"/api/v1/tts/jobs/api_ab12cd34\"}\n"
      "curl -H \"Authorization: Bearer $KEY\" http://127.0.0.1:8123/api/v1/tts/jobs/api_ab12cd34\n"
      "curl -H \"Authorization: Bearer $KEY\" -o passage.wav \\\n     http://127.0.0.1:8123/api/v1/tts/jobs/api_ab12cd34/audio"))

# ============================ ARCHITECTURE =====================================
page("architecture/overview",
  "Architecture Overview",
  "The map of Studio 2.0's subsystems and who owns what.",
  "A map of the parts of Studio 2.0, who owns what, and how a request travels.",
  glance([
    "The orchestrator owns jobs; the watchdog owns the TTS Server; the VoiceBridge owns engine routing.",
    "A request goes app → VoiceBridge → TTS Server → engine.",
    "Importing a module has no side effects."]),
  h2("Who owns what"),
  ul([
    "<strong>Orchestrator:</strong> schedules, cancels and recovers work.",
    "<strong>Watchdog:</strong> starts, checks and restarts the TTS Server.",
    "<strong>VoiceBridge:</strong> the only route from a request to an engine."]),
  h2("A request's journey"),
  p("<strong>App → VoiceBridge → TTS Server → engine</strong>, with validated audio and progress coming back. See " + L("voice-bridge.html", "VoiceBridge") + " and " + L("tts-server.html", "TTS Server &amp; Watchdog") + "."),
  h2("No import-time side effects"),
  p("<strong>Importing a module never starts threads, loads models or touches state.</strong> Startup happens in one place. See " + L("boot.html", "Boot Sequence") + "."))

page("architecture/tts-server",
  "TTS Server &amp; Watchdog",
  "The long-lived TTS Server process and its supervisor.",
  "Engines run in a separate, supervised process. If it falls over, the watchdog picks it up.",
  glance([
    "A long-lived process hosts every engine.",
    "A watchdog starts it, checks it and restarts it.",
    "A circuit breaker stops a crash loop.",
    "Stopping Studio stops the server and its workers."]),
  h2("The server"),
  p("<strong>The TTS Server hosts the engines and manages GPU memory.</strong> It says when it's ready, and Studio talks to it over HTTP through the VoiceBridge."),
  h2("The watchdog"),
  p("<strong>Studio starts the server and keeps an eye on it.</strong> It checks health, restarts the server when it stops answering, and uses a circuit breaker so a broken engine doesn't restart forever. <em>Restart server</em> on the Engines page brings it back on demand, and closing Studio stops it and every worker it started."))

page("architecture/voice-bridge",
  "VoiceBridge",
  "The single route from a voice request to an engine.",
  "Every render goes through one place, the VoiceBridge. That keeps engine details out of the rest of the app.",
  glance([
    "Resolves the voice and checks the engine is ready.",
    "Talks to the TTS Server over HTTP.",
    "Queue code, routes and UI never branch on engine ids."]),
  h2("Routing"),
  p("<strong>The bridge resolves the voice, checks the engine is ready, builds the request and normalizes the result.</strong> Nothing else calls an engine directly."),
  h2("Remote client"),
  p("<strong>A client in the bridge speaks to the TTS Server over HTTP.</strong> Studio caches engine information from the server instead of importing engine code. See " + L("../plugin-sdk/overview.html", "Plugin Architecture") + "."))

page("architecture/orchestration",
  "Task Orchestration",
  "How background work is scheduled and run.",
  "The orchestrator owns background work: it submits, schedules, cancels and recovers tasks.",
  glance([
    "Tasks with explicit types.",
    "Submit, cancel and recover.",
    "Scheduling that respects engine resources and limits.",
    "A handler registry maps job kinds to handlers."]),
  h2("Tasks and jobs"),
  p("<strong>Work is modeled as typed tasks.</strong> The orchestrator turns them into queued jobs and runs them under policies that respect each engine's resources, its concurrent-render limit and the API priority setting."),
  h2("Cancel and recovery"),
  p("<strong>Cancel is scoped to one attempt</strong>, so a retry isn't stopped by an old cancel, and cancelling a render also stops its retry. After a restart, the orchestrator compares what's done with what's expected and resumes, keeping finished lines. See " + L("progress.html", "Progress Services") + " and " + L("../concepts/artifacts-recovery.html", "Artifacts, Reuse &amp; Recovery") + "."))

page("architecture/progress",
  "Progress Services",
  "Progress math, time estimates and broadcasting in one place.",
  "Progress is worked out in one place and broadcast, so every screen shows the same numbers.",
  glance([
    "One source for progress math.",
    "Broadcast only on meaningful change.",
    "Estimates from measured speed; validated audio wins."]),
  h2("One source"),
  p("<strong>Progress is calculated centrally</strong> and broadcast only when it changes meaningfully, to avoid noisy updates."),
  h2("Estimates and truth"),
  p("<strong>Estimates come from measured characters per second</strong>, starting when the engine starts speaking. When live state and validated audio disagree, the validated audio wins. A finished job can't be put back to running by a late update."))

page("architecture/boot",
  "Boot Sequence",
  "The one place startup side effects happen.",
  "Startup is deliberate, repeatable, and the only place side effects live.",
  glance([
    "<code>boot_studio()</code> and <code>boot_tts_server()</code> in <code>app/core/boot.py</code>.",
    "Migrations, then recovery, then the watchdog.",
    "Safe to run more than once."]),
  h2("Explicit startup"),
  p("<strong>The boot functions own every startup side effect.</strong> Schema migrations and the 1.x layout move run first, then task recovery, then the watchdog brings up the TTS Server. Importing a module never triggers any of it."),
  h2("Repeatable"),
  p("<strong>Boot can run more than once safely</strong> and never runs as part of handling a request, which keeps requests fast and predictable."))

page("architecture/state",
  "State: state.json + SQLite",
  "Live state in a JSON file, durable data in SQLite.",
  "Studio keeps fast-changing state in a JSON file and lasting data in SQLite. Validated audio on disk outranks both.",
  glance([
    "<code>state.json</code>: live jobs and settings.",
    "SQLite: books, chapters, segments, queue history.",
    "Validated artifacts are the final word."]),
  h2("Live and lasting"),
  p("<strong><code>state.json</code> holds live state</strong> (jobs in flight, settings). <strong>SQLite holds lasting data</strong> (books, chapters, segments, queue history). <code>state.json</code> is never trusted as the truth after a restart."),
  h2("The source of truth"),
  p("<strong>A file on disk counts only when a database row validates it.</strong> A file nobody references is an orphan, and reconciliation cleans it up. See " + L("../operations/storage-layout.html", "Storage Layout") + "."))

page("architecture/web-api",
  "Web &amp; API Layer",
  "The FastAPI app, its routers, the live-update socket and the gateway.",
  "The web layer is a FastAPI app: routers behind the UI, a websocket for live updates, and the gateway API alongside.",
  glance([
    "Domain routers behind the UI.",
    "A websocket for live updates, split into topics.",
    "The gateway under <code>/api/v1/tts</code>.",
    "Requests from other sites are refused."]),
  h2("App and routers"),
  p("<strong>FastAPI hosts routers for each area</strong> (projects, chapters, voices, queue, engines and more) plus the external gateway. See " + L("internal-api.html", "Internal HTTP API Reference") + " and " + L("../api/overview.html", "TTS Gateway API") + "."),
  h2("Live updates"),
  p("<strong>A websocket broadcasts progress and state</strong> on named topics, so each piece of state has one owner and the UI never polls for it. The contract is in <code>design-docs/specs/live-events.md</code>."),
  h2("Who may call"),
  p("<strong>Studio refuses a change a browser says came from another site</strong>, and requests addressed to a host name that isn't this computer. Changes from other devices also need LAN Access."))

page("architecture/paths-security",
  "Paths &amp; Security",
  "Treating file paths as untrusted input.",
  "Any path that comes from a request, the database, an upload or a name you typed is treated as hostile until proven otherwise.",
  glance([
    "<code>safe_join</code>, <code>secure_join_flat</code>, <code>find_secure_file</code>.",
    "Traversal is rejected, never quietly fixed.",
    "Kept in line with CodeQL."]),
  h2("Containment"),
  p("<strong>Never join outside input into a path directly.</strong> The secure-join helpers keep every resolved path inside its intended folder and reject anything that tries to climb out."),
  h2("Why it matters"),
  p("<strong>Paths are an attack surface.</strong> Handling them the same way everywhere, and keeping CodeQL clean, closes off a whole class of bugs. Error messages never include file paths either."))

page("architecture/frontend",
  "Frontend Architecture",
  "How the React app is organized.",
  "The UI is a React app that keeps server data and live overlays apart.",
  glance([
    "pages, components, hooks, store, theme.",
    "Server data versus live overlays.",
    "Tests under <code>frontend/tests</code>."]),
  h2("Layout"),
  p("<strong>The app is organized into pages, components, hooks, a store and theme.</strong> The store holds UI state; it isn't a second copy of the server's data."),
  h2("Server data and overlays"),
  p("<strong>Lasting data comes from the backend; live overlays show work in flight.</strong> Keeping them apart stops the UI drifting from the server. Editor drafts never blindly overwrite the server's copy."))

page("architecture/internal-api",
  "Internal HTTP API Reference",
  "The internal routes behind the UI.",
  "The UI is backed by internal routes, grouped by area.",
  glance([
    "Content: projects, chapters, voices.",
    "Work: generation, jobs, queue.",
    "System: settings, engines, analysis, migration."]),
  h2("Route groups"),
  ul([
    "<strong>Content:</strong> projects, chapters, voices.",
    "<strong>Work:</strong> generation, jobs, queue.",
    "<strong>System:</strong> settings, system, engines, analysis, migration."]),
  note("These are internal and may change. For the documented outside surface, see the " + L("../api/overview.html", "TTS Gateway API") + "."))

# ============================ OPERATIONS =======================================
page("operations/launcher-options",
  "Launcher Options",
  "Every launcher option.",
  "The launchers cover everyday running, plus a few special cases.",
  glance([
    "<code>run.sh</code> and <code>run.ps1</code> options.",
    "Port, host and reload.",
    "Setup without starting."]),
  h2("Options"),
  ul([
    "<code>--setup-only</code>: install and build without starting. Stops with an error if setup fails.",
    "<code>--reload</code> / <code>--no-reload</code>: turn auto-reload on (also <code>AUDIOBOOK_STUDIO_RELOAD=1</code>) or leave it off (the default).",
    "<code>--port &lt;n&gt;</code>: the port (default 8123).",
    "<code>--host &lt;address&gt;</code>: the address to listen on. The default is every interface; use <code>127.0.0.1</code> to keep Studio to this computer.",
    "<code>--help</code>: list them."]),
  p("On Windows: <code>-SetupOnly</code>, <code>-Reload</code>, <code>-NoReload</code>, <code>-Port</code>, <code>-BindHost</code>. See " + L("../getting-started/launchers.html", "Launcher Scripts") + "."))

page("operations/env-vars",
  "Environment Variables",
  "Environment variables Studio reads.",
  "A handful of environment variables move Studio's folders or change its behavior.",
  glance([
    "Storage roots.",
    "Plugin locations.",
    "The XTTS environment, hosts and priority."]),
  table(["Variable", "Purpose"], [
    ["<code>AUDIOBOOK_BASE_DIR</code>", "The app's own folder."],
    ["<code>AUDIOBOOK_STUDIO_DATA_DIR</code>", "One folder for your whole library: books, voices, engine settings, logs and the database files. Unset, the library sits in the app's folder. The Pinokio launcher sets it so Reset keeps your work."],
    ["<code>PROJECTS_DIR</code> / <code>VOICES_DIR</code>", "Where books and voices live."],
    ["<code>PLUGINS_DIR</code> / <code>PLUGIN_DATA_DIR</code>", "Where engines and their data live."],
    ["<code>XTTS_ENV_DIR</code> / <code>TTS_ENV_DIR</code>", "Where the XTTS environment lives."],
    ["<code>AUDIOBOOK_STUDIO_ALLOWED_HOSTS</code>", "Extra host names Studio answers to (comma-separated)."],
    ["<code>AUDIOBOOK_STUDIO_HOST</code> / <code>AUDIOBOOK_STUDIO_PORT</code>", "The launcher's default address and port."],
    ["<code>AUDIOBOOK_STUDIO_RELOAD</code>", "Turn on auto-reload."],
    ["<code>AUDIOBOOK_STUDIO_DEMO_ZIP</code>", "A different demo library zip."],
    ["<code>AUDIOBOOK_STUDIO_INSTALL_DEMO</code>", "Set to <code>0</code> to skip the demo library offer."]]),
  note("<code>app/core/config.py</code> has the full list."))

page("operations/storage-layout",
  "Storage Layout",
  "Where Studio keeps books, voices, plugins and temporary files.",
  "Everything Studio writes has a place. Here's the map.",
  glance([
    "One folder per book, one per chapter.",
    "Voices, plugins and plugin data have their own roots.",
    "Temporary files and trash are kept apart."]),
  h2("A book"),
  pre("projects/<id>/\n  chapters/<chapter-id>/   # text and audio for one chapter\n  m4b/                     # assembled audiobooks\n  cover/   backups/   trash/"),
  h2("Shared folders"),
  pre("voices/        # voices, variants, samples\n"
      "tts_engines/   # installed engine plugins\n"
      "plugin_data/   # engine settings and data Studio keeps for plugins\n"
      "transient/     # short-lived files (cleaned after a week)\n"
      "trash/  logs/"),
  p("See " + L("../architecture/state.html", "State: state.json + SQLite") + "."))

page("operations/xtts-env",
  "The XTTS Environment",
  "Looking after XTTS's separate environment.",
  "XTTS lives in its own Python environment. Now and then you'll update or rebuild it.",
  glance([
    "<code>~/xtts-env</code> by default.",
    "The launcher keeps it current.",
    "Rebuild it if its packages go bad."]),
  h2("What lives there"),
  p("<strong>XTTS and its heavy packages</strong>, kept apart from the app. See " + L("../getting-started/environments.html", "The Two Environments") + "."),
  h2("Updating and rebuilding"),
  p("<strong>The launcher updates it each time it runs</strong>, with package versions capped at the ones tested together. <code>scripts/update_xtts.sh</code> does the same on its own. If it gets into a bad state, delete the folder and run the launcher to rebuild it without touching the app."))

page("operations/scripts",
  "Maintenance Scripts",
  "The helper scripts in scripts/.",
  "A few scripts help with stats, recovery and development.",
  glance([
    "Backfill stats.",
    "Recover books from disk.",
    "Hooks, dev helper and checks."]),
  h2("Data"),
  ul([
    "<strong><code>backfill_stats.py</code>:</strong> recompute stats and durations.",
    "<strong><code>recover_projects_from_disk.py</code>:</strong> rebuild book records from the files on disk.",
    "<strong><code>repair_voice_engine_drift.py</code>:</strong> fix voices whose engine setting drifted."]),
  h2("Development"),
  ul([
    "<strong><code>install_hooks.sh</code></strong> and <strong><code>dev.sh</code></strong> for local development.",
    "<strong><code>validate_plugin_manifests.py</code></strong> checks plugin manifests the same way the loader does."]),
  p("See " + L("../contributing/testing-verification.html", "Testing &amp; Verification") + "."))

page("operations/backups-recovery",
  "Backups &amp; Recovery",
  "Protecting and restoring book data.",
  "Two things protect your work: backups you save, and the checks Studio runs every time it starts.",
  glance([
    "Book backups, with or without audio.",
    "Rebuilding book records from disk.",
    "Startup reconciliation and render recovery."]),
  h2("Backups"),
  p("<strong>Save a ZIP snapshot of a book.</strong> See " + L("../user-guide/backups-tab.html", "Backups") + " for the in-app steps. Restoring a backup is refused while one of its chapters is rendering, and each chapter is either fully restored or left as it was."),
  h2("Recovery"),
  p("<strong>Studio reconciles its records on startup</strong> and resumes interrupted renders, so a crash doesn't lose validated work. <code>scripts/recover_projects_from_disk.py</code> can rebuild book records from the files. See " + L("../concepts/artifacts-recovery.html", "Artifacts, Reuse &amp; Recovery") + "."))

page("operations/headless-lan",
  "Headless &amp; LAN Exposure",
  "Reaching Studio from other devices, safely.",
  "You can run Studio on one machine and use it from another. It lets other devices look by default; changing things takes a switch only the host can flip.",
  glance([
    "Listens on your network by default.",
    "Changes from other devices need LAN Access.",
    "Only known host names are answered."]),
  h2("Reaching it"),
  p("<strong>The launcher listens on every interface by default</strong>, so other devices can open <code>http://&lt;this-computer&gt;:8123</code>. Start it with <code>--host 127.0.0.1</code> to keep it to this computer."),
  h2("Looking versus changing"),
  p("<strong>Other devices can browse without help.</strong> Creating, editing, deleting or rendering from another device needs <strong>LAN Access</strong> on (Settings &gt; General), and it can only be turned on from the computer running Studio."),
  h2("Host names"),
  p("<strong>Studio answers to <code>localhost</code>, <code>.localhost</code> names, IP addresses and this computer's own names.</strong> For anything else (a router DNS name, say), add it to <code>allowed_hosts</code> in the settings or set <code>AUDIOBOOK_STUDIO_ALLOWED_HOSTS</code>. A refused name gets a page explaining which setting to change."),
  h2("The gateway"),
  p("<strong>The API always needs its key and is rate-limited.</strong> Put a reverse proxy with TLS in front for anything beyond your own network. See " + L("../api/auth.html", "Authentication &amp; Rate Limiting") + "."))

page("operations/performance",
  "Performance &amp; GPU Tuning",
  "Getting the most out of local rendering.",
  "A few levers make local rendering faster and steadier.",
  glance([
    "GPU and memory.",
    "Parallel segment rendering.",
    "Speed estimates that tune themselves."]),
  h2("GPU and memory"),
  p("<strong>An NVIDIA GPU with CUDA makes XTTS much faster</strong> (on a Mac, Apple Silicon). Each XTTS worker needs a good chunk of memory, which is what limits parallel rendering."),
  h2("Parallel rendering"),
  p("<strong>Parallel Segment Rendering</strong> in Settings, and <strong>Concurrent Renders</strong> per engine, set how many segments render at once. Studio shows a comfortable number and a most, based on free memory, and won't save a number above the most. <em>Use automatic</em> lets Studio choose."),
  h2("Estimates"),
  p("<strong>Studio measures each engine's speed</strong> to keep time estimates honest, and you can reset that calibration on the Engines page. Declare an honest resource profile in a plugin's manifest so scheduling can plan around it."))

# ============================ CONTRIBUTING =====================================
page("contributing/workflow",
  "Contribution Workflow",
  "How to propose a change.",
  "Contributions follow a simple branch-and-pull-request flow, one focused change at a time.",
  glance([
    "Fork or branch, then open a pull request.",
    "One focused change per PR; squash-merged.",
    "Development happens on the <code>studio-2.0</code> branch."]),
  h2("The flow"),
  p("<strong>Fork, branch from <code>studio-2.0</code>, and open a pull request against it.</strong> Keep each PR to one change; they're squash-merged to keep history clean."),
  h2("Review"),
  p("<strong>Expect review on correctness, scope and tests.</strong> A change to behavior updates its spec in <code>design-docs/specs/</code> in the same PR. See " + L("testing-verification.html", "Testing &amp; Verification") + " and " + L("agent-rules.html", "Engineering Rules") + "."))

page("contributing/agent-rules",
  "Engineering Rules",
  "The rules every change follows.",
  "The repo writes its conventions down, so every contributor (human or otherwise) works to the same rules.",
  glance([
    "Specs in <code>design-docs/specs/</code> are the source of truth.",
    "Clear module boundaries.",
    "Work isn't done until it's verified."]),
  h2("Where they live"),
  p("<strong>The rules are in <code>design-docs/engineering-rules/</code></strong>; its <code>README.md</code> points each kind of task to the right rule set (backend boundaries, paths, progress, frontend and more). The specs are in <code>design-docs/specs/</code>."),
  h2("A few that matter most"),
  ul([
    "Engine logic stays behind the engine registry and VoiceBridge; nothing else branches on engine ids.",
    "Importing a module has no side effects.",
    "Paths from outside are untrusted and go through the secure-join helpers.",
    "Completion comes from validated artifacts, never from a file existing.",
    "Every contract and manifest carries a version that's checked at load."]))

page("contributing/testing-verification",
  "Testing &amp; Verification",
  "How to check a change before calling it done.",
  "A change is done when it's verified: backend, lint and frontend.",
  glance([
    "pytest for the backend and plugins.",
    "ruff for Python lint.",
    "vitest and the build for the frontend.",
    "Bug fixes come with a test that fails without the fix."]),
  h2("What to run"),
  ul([
    "<strong>pytest:</strong> backend and plugin tests.",
    "<strong>ruff:</strong> Python lint.",
    "<strong>vitest and the build:</strong> frontend tests (run the files you touched, not the whole suite at once)."]),
  h2("The bar"),
  p("<strong>Changes ship with tests.</strong> A bug-fix test must fail when the fix is reverted. Mock only at boundaries, and never wait on fixed sleeps. The full standard is in <code>design-docs/specs/testing-standards.md</code>. Plugin tests live with their plugin; see " + L("../plugin-sdk/testing.html", "Testing Your Plugin") + "."))

page("contributing/security",
  "Security Policy",
  "How to report a vulnerability.",
  "Found a security problem? Report it privately so it can be fixed before anyone else finds it.",
  glance([
    "Report privately, not in a public issue.",
    "Paths, plugins and the network are the usual suspects."]),
  h2("Reporting"),
  p("<strong>Use GitHub's private vulnerability reporting</strong> (the repository's Security tab, then <em>Report a vulnerability</em>) rather than a public issue. <code>SECURITY.md</code> has the details."),
  h2("What's in scope"),
  p("<strong>Path handling, plugin installs and requests from other sites or devices are treated as security surfaces.</strong> See " + L("../architecture/paths-security.html", "Paths &amp; Security") + "."))

page("contributing/license",
  "License",
  "How Audiobook Studio and the things it uses are licensed.",
  "Audiobook Studio is open source under the Apache License 2.0. Engines, models and voices carry their own terms.",
  glance([
    "Studio's code: Apache License 2.0.",
    "Engines, models and voices: their own licences.",
    "The XTTS model is for non-commercial use only."]),
  h2("Studio"),
  p("<strong>Studio's code is licensed under the Apache License 2.0.</strong> The terms are in <code>LICENSE.txt</code>, <code>NOTICE.txt</code> and <code>TRADEMARKS.md</code>. Audiobook Studio is published by Bright Oddity Press."),
  h2("Engines, models and voices"),
  p("<strong>Each engine, model and voice has its own licence</strong>, and Studio doesn't override it. The XTTS model allows non-commercial use only, so audio made with it can't be sold. The Studio Narrator voice has its own Studio Voice Licence. Settings &gt; About has the credits and links."))

# ---- render: emit unstyled content JSON; the SPA shell + CSS own all design ----
def resolve(section, target):
    """Turn an in-handbook relative link into a #route the SPA router uses."""
    t = target[:-5] if target.endswith(".html") else target
    t = t[3:] if t.startswith("../") else f"{section}/{t}"  # ../sec/slug | same-section
    return "#" + t

def render():
    def strip(s):
        s = re.sub(r"<[^>]+>", " ", s)
        return re.sub(r"\s+", " ", html.unescape(s)).strip()
    n = 0
    index = []
    for key, (title, desc, lede, body) in C.items():
        section, slug = key.split("/", 1)
        sub = lambda s: re.sub(r"@@(.*?)@@", lambda m: resolve(section, m.group(1)), s)
        led, bod = sub(lede), sub(body)
        obj = {"title": title, "desc": desc, "lede": led, "body": bod}
        out = ROOT / "content" / section / f"{slug}.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
        index.append({"r": f"{section}/{slug}", "t": strip(title), "d": strip(led), "x": strip(bod)})
        n += 1
    (ROOT / "content" / "search-index.json").write_text(
        json.dumps(index, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {n} content JSON files + search index.")

if __name__ == "__main__":
    render()
