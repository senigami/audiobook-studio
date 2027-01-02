---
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
- **Hugging Face token:** for publishing voices. It is kept on your computer, as plain text in `state.json` in Studio's data folder.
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

1. Paste the repository's address into *Install from GitHub*, such as `https://github.com/owner/repo`, and press **Install**. Only plain github.com repository links work; a trailing `.git` is fine.
2. The same dialog appears, marked **Community**: not reviewed, and it installs the latest code. Pasting an official engine's link still installs its checked version.
3. Press **Install Plugin**, or **Cancel** to throw the download away.

**Then get it ready.** Open the new engine's settings and fill in what it asks for (cloud engines need an API key); press *Install Deps* if its settings offer it. Press *Verify*: a new engine can't be turned on until it passes. Then turn on its switch.

## Outside apps

**Turn on *Allow outside apps* to start the TTS Gateway API.** Turning it on makes an access key (masked, with Show, Copy key and Reset key). A *Status* row shows what the server answers without your key. See [Gateway Overview](api/overview).
