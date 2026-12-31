---
title: Chapter Workspace
summary: The chapter workspace is where a chapter comes together. Four modes share one toolbar, and each chapter remembers the one you used last.
screen: chapter
---

![Cast a chapter](scene:cast-chapter)

> At a glance
> - Write, Cast, Revise, Listen (keys W, V, E, R).
> - Stage view reads the chapter as a play script.
> - Autosave that never overwrites newer text.
> - Failed lines say what broke and what to do.

## The four modes

| Mode | What it does |
|---|---|
| **Write** (W) | Edit the chapter's text, and hear the paragraph you are in with **Play**. |
| **Cast** (V) | Pick a voice and paint it onto words, sentences or paragraphs. Add stage directions and performance cues. |
| **Revise** (E) | Fix one line: edit it, hear it with **Play** (or Option+Space), split it in two, or render it again. The rest keeps its audio. |
| **Listen** (R) | Play the chapter and follow along in the text. Add notes and session pins, and change the speed. |

## Text width

**Drag the Text width slider to make the text as wide as you like.** The button is in the toolbar, next to the More menu. 0% is a narrow column like a printed page, and 100% uses all the space. Studio remembers it for every book and mode. The button is dimmed when the window has no room for wider text.

## Playing one line

**In Revise every line has a Play button, and in Write it sits beside the paragraph your cursor is in or you point at** (Option+Space does the same). A line with audio plays at once. A changed or missing one is saved and rendered first, then played. Press again to stop. A cloud voice uses credits for each line it renders this way.

## Stage view

**The chapter as a play script:** speaker names in capitals, variant names when a line isn't using the default, and stage directions in parentheses. It opens with a list of the chapter's voices, each with a play button.

## Saving

**The editor saves 1.5 seconds after you stop typing**, and again when you leave the chapter or close the tab. If the chapter changed in another tab or window, it keeps what you typed, tells you, and offers *Load server copy* instead of overwriting either version.

## Editing a rendered chapter

![Listen and fix a line](scene:fix-line)

**Write opens ready to type.** Press *Commit changes* when you are done. **Before your changes apply, a preview lists what they affect:** lines that lose their voice (and which character they had) and lines that need a new render. *Commit and Queue* saves and queues only those lines; *Commit Only* saves without rendering. Pressing Play on a changed paragraph shows this preview only when a voice would be lost.

## When lines fail

**The workspace says how many lines failed and why** (timed out, engine unavailable, the voice can't read the text) and offers the next step: retry only those lines, open the engine's settings, or switch voice. *Show failed lines* lists them, even after a reload.

## Pauses

A `;` at the start or end of a line adds a short pause with XTTS (about 0.4 seconds each), so a title ending in `;;` gets a breath after it. A line that is only punctuation becomes a short silence instead of going to the engine.
