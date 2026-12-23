# Settings

Studio keeps its knobs in three places: **Settings** for the app, **Engines** for voice engines, and **Integrations** for the outside API. Settings is the small one on purpose.

## Settings (MANAGE > Settings)

Settings has a **General** tab, an **About** tab, and a **Developer** tab when Developer Mode is on.

### General

- **Theme:** System, Light or Dark. System follows your computer and switches when it does. See [[Theming and Responsive]].
- **LAN Access:** lets other devices on your network (a phone, another computer) make changes: edit books, start renders, change voices. Without it they can still open and browse Studio. It's off by default and can only be turned on from the computer running Studio.
- **Developer Mode:** shows the Developer tab and the debug copy buttons in the chapter toolbar and queue rows. Off by default; meant for plugin authors and bug hunts.
- **Stability Mode:** a more careful text cleanup before rendering. Engines that use it tidy quotes, dashes, unusual characters and other things that trip up speech engines.
- **Default Engine** and **Default Voice:** the last stop when Studio picks a voice. A line uses its character's voice, then the chapter's, then the book's, then these.
- **Parallel Segment Rendering:** how many segments Studio renders at once (see below).
- **Hugging Face Access Token:** needed to publish voices to Hugging Face from the Voice Lab. Make a token with write access on Hugging Face.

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
- A number higher than an engine can ever run (8 overall, or an engine's own limit) is not saved; Studio tells you the highest one.

### About

Shows the Studio version, whether the TTS server is running, the health of each engine, and a **Credits** card: the licence, a reminder that each voice engine has its own terms (check them before selling audio made with it), the Studio Narrator credit with a **Copy Credit** button, and the maker credit.

### Developer (when Developer Mode is on)

Links to the progress-bar test, the live event stream, the interactive demo, and the TTS API docs.

## Engines (PLATFORM > Engines)

Everything about voice engines:

- **Plugin Registry:** install the official engines (Voxtral, ElevenLabs) at the exact version the project has checked. An engine you have shows **Installed**.
- **Install from GitHub:** paste a repository link to install a community plugin. Community plugins aren't reviewed and install the latest code.
- **Import Plugin (.zip):** install a plugin from a zip file.
- **Engine cards:** settings (each engine supplies its own form), **Verify**, **Run Test**, diagnostics and logs, enable or disable, and **Uninstall**. An official engine shows a **Website** link.
- **Concurrent Renders:** how many segments one engine may render at once. The same comfortable and most numbers apply.
- **Reset calibration** for an engine's speed estimates.
- **Refresh Plugins:** picks up newly added plugins and drops deleted ones. Engines that stay installed keep running, so a render isn't interrupted.
- **Restart server:** restarts the voice server.

On an Intel Mac or a PC without an NVIDIA card, the page explains that XTTS is a poor fit there and that cloud engines still work.

If an engine you turned on needs verifying again (it was updated, or its settings changed), a notice at the top of the app names it and offers **Verify now**.

### Plugin trust

**Plugins aren't sandboxed.** They run with the same access as Studio, including your files and the network. Installing one means running someone else's Python code.

Before anything installs, Studio shows the engine's name, version, where it comes from, and every dependency. Dependencies that download from a web address (`git+`, `http://`, `https://`) are marked **REMOTE**. A plugin that needs a newer Studio is refused with a message naming both versions.

Only install plugins from sources you trust.

## Integrations (PLATFORM > Integrations)

The outside TTS API (`/api/v1/tts`) lets your own scripts and apps use Studio's engines.

- **Allow outside apps:** the API is off until you turn this on. Turning it on makes an access key.
- **Access key:** hidden until you press **Show**, with **Copy**. **Regenerate** makes a new key and stops the old one working. There's no keyless mode, and only the computer running Studio can show or change the key.
- **Try it:** asks the server without your key and shows the answer: "Off · 403" while the switch is off, "On · key needed" when it's on.
- The page also covers rate limiting and the endpoints. Queue priority is the `api_priority_mode` setting (see [[Queue and Jobs]]).

## What gets rendered

Chapter audio renders as WAV. MP3 is made only when you ask (an export, an assembly, or an API request). Voice samples and previews are the exception: they render as WAV and are saved as MP3 so voice bundles stay small and portable.

## Privacy

A cloud engine sends the text it reads, and any reference audio it needs, to its provider (Mistral for Voxtral, ElevenLabs for ElevenLabs). For a fully local workflow, keep your voices on XTTS.

## Where your files live

Inside the Studio folder:

- `projects/`: your books, their text, audio and assembled audiobooks
- `voices/`: your voices and their samples
- `tts_engines/`: installed engine plugins
- `plugin_data/`: engine settings and data Studio keeps for plugins
- `logs/studio.log`: a rolling log (about 30 MB at most, oldest trimmed). If Studio crashes or freezes, attach this to the bug report; passwords and API keys are masked.

---

[[Home]] | [[File Formats and Audio Guidance]]
