---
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
