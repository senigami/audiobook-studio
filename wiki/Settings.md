# Settings

Studio's settings live in the **Settings** group at the bottom of the sidebar, laid out like System Settings on a Mac: **General** for the app, **Engines** for voice engines, **Outside apps** for the outside API, **Insights** and **About**. Each one is a single column of grouped rows.

## General

- **Theme** (Appearance): System, Light or Dark. System follows your computer and switches when it does. See [[Theming and Responsive]]. This is the only place to change it; the sidebar has no theme button.
- **Default engine** and **Default voice** (Rendering): the last stop when Studio picks a voice. A line uses its character's voice, then the chapter's, then the book's, then these.
- **Stability mode:** a more careful text cleanup before rendering. Engines that use it tidy quotes, dashes, unusual characters and other things that trip up speech engines.
- **Ask before resuming jobs:** when on, Studio asks after a restart whether to resume or discard the jobs that were cut off. When off (the default), it picks them up by itself.
- **Parallel rendering:** how many segments Studio renders at once (see below).
- **LAN access** (Network): lets other devices on your network (a phone, another computer) make changes: edit books, start renders, change voices. Without it they can still open and browse Studio. It's off by default and can only be turned on from the computer running Studio.
- **Hugging Face token** (Publishing): needed to publish voices to Hugging Face from the voice page. Make a token with write access on Hugging Face. A saved token shows **Configured**. Studio keeps it on your computer, as plain text in `state.json` in its data folder, and never shows it again.
- **Developer mode:** adds a **Developer** pane to the Settings group, the Developer links in the sidebar, and the debug copy buttons in the chapter toolbar and queue rows. Off by default; meant for plugin authors and bug hunts.

Changes save as you make them.

### Parallel Segment Rendering

More segments at once can finish a chapter sooner, but every voice engine needs a lot of memory, and too many can freeze your computer. So Studio shows two numbers next to the setting:

- Comfortable: what your computer can handle without strain.
- Most: the highest it will allow. Between the two is allowed, but your computer may feel slow while rendering.

How it behaves:

- Until you choose a number, Studio uses the comfortable number or 2, whichever is lower.
- Above the most, Studio won't save the number and tells you the highest one to use.
- One at a time is always allowed, and lowering the number always works.
- The numbers change from visit to visit as other apps use memory. Closing other apps can raise them.
- **Use automatic** appears once you've saved a number. It hands the choice back to Studio.
- If Studio can't check free memory, it holds every engine to one at a time and keeps the number you saved.
- Studio never changes a number you saved. If free memory drops below what that number needs, new renders start at the most your computer can take right now, and the setting says so. Renders already going are not stopped.
- The controls stop at the highest number that can ever apply: 8 overall, or an engine's own limit.

## Insights

What this install has made: the audio, words and chapters in your library, how fast each engine renders (seconds of audio per second of rendering), and how much each voice has been used. Speed and voice figures cover renders from the last 180 days. Everything is worked out on your computer from what Studio already stores; nothing is sent anywhere.

## About

- **Audiobook Studio:** the version and which engines are loaded.
- **Production tally:** how much audio, how many words and characters Studio has rendered, counted since the date shown. **Reset tally** starts a new count from now; past renders stay.
- **Diagnostics:** the addresses Studio answers on (this computer, and your network) and whether the TTS server is running, with **Restart**.
- **Credits:** the licence, a reminder that each voice engine has its own terms (check them before selling audio made with it), the Studio Narrator credit with a **Copy Credit** button (the voice is free to use, and crediting it is optional), and the maker credit.

## Developer (when Developer mode is on)

Links to the progress-bar test, the live event stream, the interactive demo, and the TTS API docs.

## Engines

The pane lists, top to bottom:

- **No engine is on:** if no engine that can speak is on, a note says so and offers one button to fix it, such as **Turn on XTTS**. If that engine was never checked, Studio checks it first and turns it on only when the check passes.
- **Installed:** one row per engine with its status (Ready, Not checked, Needs verification, Needs setup), a switch to turn it on or off, and an arrow. Click the engine's name to open its settings (each engine supplies its own form), **Verify**, **Run Test**, **Concurrent renders**, calibration reset, **Install Deps** when it needs them, and **Uninstall**. An official engine shows a **Website** link.
- **Available to add:** the official engines you don't have yet (Voxtral, ElevenLabs, Fish Audio, Amazon Polly, Azure AI Speech, Google Cloud Text-to-Speech), each with **Get**, installed at the exact version the project has checked. An engine marked **(Beta)** hasn't been fully tested yet. An engine made for one system, such as a Mac-only one, is listed only when Studio runs on that system. **Install from GitHub** takes a repository link for a community plugin; community plugins aren't reviewed and install the latest code.
- **Engine server:** whether the voice server is running and when it was last checked, and **Restart engine server**.

The **...** menu in the window's toolbar holds the rest:

- **Import plugin file:** install a plugin from a zip file.
- **Updates available:** when an engine you added has a newer checked version, it shows at the top of the page with the version you have and the new one. Press **Update** on one, or **Update All**. Your voices, settings and API keys are kept, and if a new version won't start, Studio puts back the one you had. Updates wait until no render is running. Studio looks for new versions once a day when you open this page; **Check now** under the Installed list looks right away. XTTS and Mixed update with Studio itself.
- **Refresh plugins:** picks up newly added plugins and drops deleted ones. Engines that stay installed keep running, so a render isn't interrupted. During a render it says why it can't refresh yet.
- **Show diagnostics:** the voice server's log, live.
- **Module settings:** every engine's settings in one list. **Done** goes back.

**Concurrent renders** is how many segments one engine may render at once. The same comfortable and most numbers apply as for Parallel rendering.

On an Intel Mac or a PC without an NVIDIA card, the pane explains that XTTS is a poor fit there and that cloud engines still work.

If an engine you turned on needs verifying again (it was updated, or its settings changed), a notice at the top of the app names it and offers **Verify now**.

### Adding an engine

**From the official list:**

1. Under **Available to add**, find the engine and press **Get**.
2. Studio fetches the exact version the project has checked. A **Trust this plugin?** dialog shows the engine's name, where it comes from, its version and its dependencies, marked **Official**.
3. Press **Install Plugin**. The engine appears under your installed engines.

**From a GitHub link** (a community engine, or one you're building):

1. Paste the repository's address into **Install from GitHub**, such as `https://github.com/owner/repo`, and press **Install**. Only plain `https://github.com/<owner>/<repo>` links work; a trailing `.git` is fine.
2. The same dialog appears, marked **Community**: nobody has reviewed it, and it installs the latest code in the repository. If you paste the link of an official engine, Studio still installs its checked version and marks it **Official**.
3. Press **Install Plugin**, or **Cancel** to throw the download away.

Studio refuses a repository that has no `manifest.json` at its top level, contains symlinks, fails the manifest checks, or uses an engine id you already have installed.

**Then get it ready:**

1. Click the new engine's name to open its settings and fill in what it asks for (the cloud engines need an API key). If its settings offer **Install Deps**, press it and confirm to install the Python packages it lists.
2. Press **Verify**. A new engine can't be turned on until it passes.
3. Turn on its switch. **Run Test** renders a short sample so you can hear it.

To install a plugin from a zip file instead, use **Import plugin file** in the **...** menu. Writing your own engine? See [Publishing a TTS plugin](https://github.com/senigami/audiobook-studio/blob/studio-2.0/docs/plugin-sdk/publishing-a-plugin.md).

### Plugin trust

**Plugins aren't sandboxed.** They run with the same access as Studio, including your files and the network. Installing one means running someone else's Python code.

Before anything installs, Studio shows the engine's name, version, where it comes from, and every dependency. Dependencies that download from a web address (`git+`, `http://`, `https://`) are marked **REMOTE**. A plugin that needs a newer Studio is refused with a message naming both versions.

Only install plugins from sources you trust.

## Outside apps

The outside TTS API (`/api/v1/tts`) lets your own scripts and apps use Studio's engines. It is the way in for other apps: use it with the key from this page, so you can see what they ask for and switch them off. Studio's voice server (port 7862) answers only Studio and refuses everything else. A program running as you on this computer could still go through Studio's own pages, which ask for no key.

- **Allow outside apps:** the API is off until you turn this on. Turning it on makes an access key.
- **Access key:** hidden until you press **Show**, with **Copy key**. **Reset key** makes a new key and stops the old one working (it asks first). There's no keyless mode, and only the computer running Studio can show or change the key.
- **Status:** asks the server without your key and shows the answer: "Off · 403" while the switch is off, "On · key needed" when it's on. With the switch on, a note shows a `curl` line to try it from a terminal.
- **Recent requests:** the last 50 requests other apps made since Studio started: which app, what it asked for, how long it took and what Studio answered (Answered, Wrong key, Refused, Too many, Bad request or Failed). Use it to see why a connection is failing. The text an app sent and the key are never kept, and the list is cleared when Studio restarts.
- **Documentation:** the **Developer guide** (endpoints, security and examples, on the docs site) and the **API reference** served by your Studio. Queue priority is the `api_priority_mode` setting (see [[Queue and Jobs]]).

## What gets rendered

Chapter audio renders as WAV. MP3 is made only when you ask (an export, an assembly, or an API request). Voice samples and previews are the exception: they render as WAV and are saved as MP3 so voice bundles stay small and portable.

## Privacy

A cloud engine sends the text it reads, and any reference audio it needs, to its provider (Mistral for Voxtral, Microsoft for Azure AI Speech, and so on). For a fully local workflow, keep your voices on XTTS.

## Where your files live

Inside the Studio folder:

- `projects/`: your books, their text, audio and assembled audiobooks
- `voices/`: your voices and their samples
- `tts_engines/`: installed engine plugins
- `plugin_data/`: engine settings and data Studio keeps for plugins
- `logs/studio.log`: a rolling log (about 30 MB at most, oldest trimmed). If Studio crashes or freezes, attach this to the bug report; passwords and API keys are masked.

---

[[Home]] | [[File Formats and Audio Guidance]]
