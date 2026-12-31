---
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

**Uses an AWS access key ID, its secret and a region.** The key needs permission for `polly:SynthesizeSpeech` and `polly:DescribeVoices`. It starts on Neural voices; change **Voice Engine** to use the others.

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
