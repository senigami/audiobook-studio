# Library and Projects

Everything about a book, from the shelf to the finished file. Open **Library** in the left rail to start.

## The Library

- **Browse:** books show as a grid of covers or as a list. In the grid the cover is the book: its title, author and a status label (No chapters, Drafting, Casting or Ready to publish) sit under it. Square and portrait covers both show whole. A book with no cover gets a plain cover with its title.
- **One toolbar:** at the top of the window, next to the Library title: grid or list, **Sort** (Recent, Date added, Series, Title, Title Z to A), **In progress** (only books still being drafted or cast), a search box that matches title, author or series, and **New book**. In a narrow window or on a phone these sit at the top of the page.
- **Continue:** up to two books you're partway through, with how many chapters are rendered. Click one to open it.
- **New book:** the Series field suggests series you already have and the next number in it, so book four doesn't need you to remember how you spelled book three.
- **Start from a template:** once you have saved a template (see **Book** below), the New book sheet offers **Start from**. The new book gets the template's chapter titles as empty chapters, its cast with their voices, and its settings.
- **Play and More:** point at a cover (or tab to it) to show a play button and a **...** menu with Open, **Book details** (opens the book's **Book** tab) and Delete.
- **Delete:** the book disappears at once and an **Undo** appears. Deleting a book removes its text and audio.

An empty library shows a three-step checklist to get you going.

## The book stages

Opening a book takes you to `/book/<id>/<stage>`. It reopens on the stage you used last. Switch stages from the bar at the top of the window; Backups is in its **...** (More) menu.

| Stage | Route | What it's for |
|-----|-------|---------------|
| Book | `book` | Title, author, series, description, cover, and Continue listening |
| Contents | `contents` | Add, import, reorder and open chapters |
| Cast | `cast` | The narrator and characters, with their voices |
| Pronunciation | `pronunciation` | Pronunciation fixes for this book (old `lexicon` links still work) |
| Publish | `publish` | Assemble and download the audiobook |
| Backups | `backups` | ZIP snapshots of the book (in the More menu) |

Old `/project/<id>` and `/chapter/<id>` links still work and land on the matching book stage or chapter.

## Book

Edit the book's title, author, series, description and cover here. These become the audiobook's metadata when you assemble it. **Continue listening** picks up playback where you left off.

**Templates** sits under the book card. **Save this book as a template** keeps the chapter titles, the cast with their voices, the book's voice and its export settings, so the next book in the series starts set up. A template never holds chapter text or audio. Delete a template from the same list.

## Contents

- **New chapter:** suggests the next chapter number and gives you three ways in: **Start blank** (opens the chapter in Write), **Upload**, or **Paste**.
- **Add chapters from files:** drop several `.docx`, `.txt` or `.md` files on the Add chapters sheet or the import bar. Each file gets a row marked Ready, Reading or Not supported, and one button adds them all. Word files come in as plain paragraphs. Markdown marks such as `#` and `**` are left out so the narrator doesn't read them aloud.
- **Add a whole book from an EPUB:** choose **Upload** on the New chapter sheet and drop an `.epub` file. Studio reads the book's own contents list and shows one row per chapter, with its title and word count. Remove the rows you don't want (front matter, for example), then add the rest in one go. Copy-protected EPUBs can't be read.
- **Reorder:** drag a chapter's row into place.
- **Chapter menu:** rename the chapter, render it, export a video sample, download its audio, reset its audio, or delete it (with Undo). While it renders, the menu offers only Rename.

### The chapter list

Click anywhere on a row to open the chapter. Each row shows the title, its word count and, once rendered, its length, with its status:

- **Rendered:** the audio matches the text.
- **Changed:** the text or a voice changed since the last render.
- **Error:** the last render failed.
- **Not rendered:** there is no finished chapter audio yet.

The circle beside the chapter number shows how far along it is. A partial blue ring means only some of its segments are finished. Hover over it for the percentage. During a render, follow the progress bar instead: the ring catches up when the render ends.

While a chapter renders, a progress bar takes the place of its status. When every chapter is rendered, **Book ready** at the top opens Publish.

## Cast

The Cast tab lists the narrator first, then one row per character. Each row shows the character's voice, how many lines and words it has, which chapters it speaks in, and where its voice comes from:

- **Own voice:** the character has its own voice.
- **Inherited:** it uses the narrator's voice.
- **Temp:** a temporary character made for one chapter.

Click a row to change its voice. The row's menu has **Rename**, **Suggest voices** and **Delete**. Suggest voices is an early version: it can't rank voices for a character yet, and it never assigns one without you (see [[Voices and Voice Profiles]]).

Voice pickers list the voices your cast already uses first, then the rest of your library. Long libraries show 20 voices and a **Show all voices** row. Each voice has a play button.

## The chapter workspace

Open a chapter from Contents to get its workspace at `/book/<id>/chapter/<chapterId>`. The toolbar switches between four modes, and each chapter remembers the one you used last (Write is the default):

| Mode | Shortcut | What it does |
|------|----------|--------------|
| **Cast** | V | Pick a voice and paint it onto words, sentences or paragraphs. Add stage directions and performance cues as you go. The cue editor says whether the line's voice will act the cue. |
| **Listen** | R | Play the chapter and follow along in the text. Add notes and session pins, and change the speed. A note keeps its line and the time you wrote it at, and sits in the margin beside that line (under the text on a narrow screen). Click a note to mark its sentence; **Render again** sends that one line to the queue and **Done** removes the note, with **Undo** offered for a few seconds. |
| **Revise** | E | Fix one line: edit it, hear it with **Play** (or Option+Space), split it in two, or render it again. The rest of the chapter keeps its audio. |
| **Write** | W | Edit the chapter's text, and hear the paragraph you are in with **Play**. |

The toolbar at the top of the window holds, from left to right: a back button to Contents, the chapter's title (click it for the chapter menu), the four modes, **Play**, **...** (More) and the button that shows or hides the panel on the right.

- **Chapter menu:** Previous chapter, Next chapter, Next unrendered chapter, Bookmark this chapter, your Bookmarks, Rename chapter, and the list of chapters.
- **More (...):** export, save and next, the **View** choices (Book, Screenplay, Stage, Safe text, Section numbers), Open full reader and **Pronunciation**.
- **Audition** (under Tools in **...**, on a computer): hear one line in two to four voices before you choose. Pick the line, tick the voices, press **Audition**, then **Play** each take and press **Use** on the one you like; that line gets the voice. Takes are previews and are never added to the chapter. If a voice uses a cloud engine, Studio asks before sending the line, because the service may charge for it.
- **Fix pronunciation:** select a word or a name in the chapter's text, then choose **Fix pronunciation of "word"** in **...**. The Pronunciation panel opens with the word filled in. Type how it should sound, press **Hear it** to test the respelling in the book's voice, choose whether it applies to **This book**, **This series** or **All books**, and add it. Every place the word appears changes the next time it renders. When the same word has more than one entry, the closest wins: the book's, then the series', then the one for all books.
- **Render changes:** after you edit a chapter that was already rendered, **...** offers **Render changes** (so does the chapter's menu on Contents). It renders only the lines you edited and keeps the rest of the audio.
- **Casting Call** (under Tools in **...**): suggests who is speaking from the dialogue tags in the chapter, such as "said Marcus". Each suggestion is marked on its quotation in the text, in the speaker's colour. Click a quotation to choose someone else: the likely speakers come first, then **No one** and **Other…** for anyone in your cast or a new name. A guess from "he said" or "she said" has a dashed outline and the word **Unsure**, and is left out until you choose; **Next unsure line** steps through them. Nothing changes in the book until you press **Accept**. New characters are added to your cast then, and lines you already cast are left alone. A quotation with no tag gets no suggestion.
- **Brush size** (Word, Sentence, Paragraph) is the small menu under the cast list in Cast.
- **Part of a sentence:** pick a voice, drag across the words you want, then choose **Assign**. Use this when a quote and its narration share one sentence.
- When a chapter can't render yet, **Render chapter** stays greyed out and a note above the text says why, with an **Open Engines** button.

**Stage view** shows the chapter as a play script: speaker names in capitals, variant names when a line isn't using the default, and stage directions in parentheses. Outside Cast it opens with a list of the chapter's voices, each with a play button.

On a phone, the four modes sit in a bar at the bottom of the screen, the panel becomes a sheet above it (in Cast it shows your voices as buttons; drag or tap the handle for the full list), and **Render chapter** is in **...**.

### Playing one line

In **Revise**, every line has a **Play** button. In **Write**, the button sits beside the paragraph your cursor is in, and beside the one you point at. If several paragraphs are saved as one piece, the button says so and plays them together. A line that already has audio plays at once. A changed or missing one is saved and rendered first, then played, and Render chapter does not render it again. Press the button again to stop. A cloud voice uses credits for each line it renders this way.

### Saving and conflicts

The editor saves 1.5 seconds after you stop typing, and again when you leave the chapter or close the tab. If the chapter changed in another tab or window, the editor keeps what you typed, tells you, and offers **Load server copy** rather than overwriting either version.

### Editing a rendered chapter

When you change the text of a chapter that already has audio, a preview lists what changes: lines that lose their voice (and which character they had) and lines that need a new render. **Commit and Queue** renders only those lines; **Commit Only** saves without rendering.

### When lines fail

If lines fail to render, the workspace says how many and why, in plain words (timed out, engine unavailable, the voice can't read the text). From there you can retry only those lines, open the engine's settings, or switch voice. **Show failed lines** lists them, even after a reload.

### Read along

**Open full reader** in the chapter's **...** menu opens the chapter at `/book/<id>/chapter/<chapterId>/reader`, filling the window. Press play and the passage being read sits in the middle, with the one before and the one after shown faintly. The text moves on by itself as the audio plays (there's nothing to scroll), and scrubbing the player moves it too. Click the current passage to jump back to its start. The fullscreen button takes it to the whole screen, and the close button takes you back.

The reader needs the chapter's timing, which Studio saves when it renders. If a chapter says read-along is unavailable, render it again.

## Publish

Pick which chapters go into the book, then assemble. If you changed a chapter after rendering it, you can tick it to use its old audio, or render it again first. Studio encodes each chapter once and joins the encodes into one `.m4b`, so later assemblies after a small fix are quick. Under **Export preset** you can make MP3 files instead (see [File Formats](File-Formats-and-Audio-Guidance.md#export-presets)). Past assemblies are listed with their date, length and size, and can be downloaded or deleted (with Undo).

Cancelling an assembly stops it and cleans up the half-built file. A book appears in the list only when it is complete.

## Backups

Save a ZIP snapshot of the book, with an optional comment. **Include audio** (on by default) adds the rendered chapter audio but not the segment files. Each saved backup can be downloaded, have its comment edited, or be deleted (with Undo).

---

[[Home]] | [[Queue and Jobs]] | [[Voices and Voice Profiles]]
