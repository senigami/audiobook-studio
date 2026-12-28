---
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

**Read the row in the [queue](user-guide/processing-queue)**, or the failed-lines note in the chapter, which says why and offers the next step. Common causes: the engine isn't installed or verified, a cloud engine refused the key or ran out of plan, or the disk is full. The full details are in `logs/studio.log` under the reference code in the message.

## A voice sounds off

**It's usually the samples.** Try cleaner ones, rebuild, and compare with version history. See [Voice Cloning Quality](engines/voice-quality).

## No Voxtral or ElevenLabs

**Install it from the Plugin Registry on the Engines page, then add your key.** Voices already set to it keep their settings and work again once it's installed. See [Cloud Engines](engines/voxtral).

## A phone can look but not change anything

**Turn on LAN Access** in Settings, from the computer running Studio.

## The browser shows a refused-host page

**Studio only answers to its own names** (localhost, IP addresses, this computer's name). Add other names to `allowed_hosts` in your settings, or set `AUDIOBOOK_STUDIO_ALLOWED_HOSTS`. See [Headless & LAN Exposure](operations/headless-lan).
