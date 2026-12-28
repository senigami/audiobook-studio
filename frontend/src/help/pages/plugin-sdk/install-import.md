---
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

**Paste a `https://github.com/<owner>/<repo>` link.** Studio accepts only plain github.com repository links, clones the repo into a staging folder, refuses it if it contains symlinks, and validates the manifest. A community plugin isn't reviewed and installs the latest code. Pasting an official engine's link still installs its pinned commit.

## Import a zip

**Choose *Import plugin file* from the *...* menu and pick a plugin zip.** Names are checked before anything is unpacked, and the manifest is validated the same way.

## The confirmation

**Before install, the *Trust this plugin?* dialog shows the engine's name, version, source and every dependency.** A GitHub install is marked Official or Community. Dependencies that download from a web address are marked REMOTE. Nothing is installed until you press *Install Plugin*.

> Heads up
> plugins aren't sandboxed. They run with Studio's access to your files and network. Only install plugins from sources you trust.

## Refresh and uninstall

**Refresh plugins** (in the *...* menu) loads new plugins and drops deleted ones; engines that stay installed keep running. **Uninstall** removes an engine and its test result; voices assigned to it keep their settings.
