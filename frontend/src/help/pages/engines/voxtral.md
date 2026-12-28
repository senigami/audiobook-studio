---
title: Cloud Engines (Voxtral, ElevenLabs)
summary: Cloud engines are optional. None come with Studio; you install one from the Engines page and give it your API key. The official ones are Voxtral (from Mistral) and ElevenLabs.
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

## Plain errors

**A wrong key, an empty plan, billing not set up, or too many requests at once** each say so in plain words, followed by the provider's own message.

## What leaves your computer

**The text of each line it renders, and any reference audio that voice uses,** go to the provider. See [Local-First & Privacy](overview/privacy-model).

> Heads up
> check the provider's terms before using its audio. Studio shows you the facts; it isn't a legal review.

## If you uninstall one

Voices assigned to it keep their settings and say the engine isn't installed. Install it again and they work.
