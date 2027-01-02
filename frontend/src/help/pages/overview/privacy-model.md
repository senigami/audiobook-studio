---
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
