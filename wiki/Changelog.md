# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### [Fixed] - 2027-01-02 (third pass on the release review fixes)

- **An engine no longer stops working because an installed package is a little older or newer than it asks for.** Studio writes a warning to the log; updating the engine is still refused.
- **Updating and removing engines works when the engine folder holds read-only files,** as it does on Windows.
- **A half-deleted copy of an old engine version is never put back.**
- **Accepting a large Casting Call no longer freezes the rest of Studio** while it saves.
- **If resuming interrupted jobs fails part way, only the ones not yet started are asked about again.**
- **Accepting a Casting Call in two windows at once no longer clears a speaker** the other window just saved.
- **A removed engine no longer comes back after a restart,** and an interrupted job that can't be restarted now shows as failed.
- **A silent or very short chapter no longer stops an export** when loudness normalization is on.
- **Refresh plugins waits for an engine update to finish,** so an engine is not listed twice.

### [Fixed] - 2027-01-02 (second pass on the release review fixes)

- **Closing Studio part way through undoing a failed engine update no longer loses the engine.**
- **Painting words next to a blank stretch keeps the same lines apart as before,** so a later choice in the same save is not lost.
- **Saving the cast while the chapter is busy says so** and asks you to try again.
- **The resume question no longer comes back after you answer it,** and it keeps jobs through a failed save. Jobs for deleted chapters are left out.
- **A failed voice list or engine setup check no longer writes the engine's error text to the log.**

### [Fixed] - 2027-01-02 (fixes from the release review)

- **Jobs waiting for your Resume or Discard survive another restart,** and the question also appears when Studio is still starting.
- **A failed engine update keeps the version you had.** Updates that need a newer package, are for another computer, or don't hold the promised version are refused. An engine that keeps its packages in its own environment is not refused for them.
- **A speaker you chose is harder to overwrite.** Editing only a cue no longer marks a guess as your choice, and an engine that changes a line's speaker no longer shows it as yours.
- **Audition plays what you asked for** when you change the line or voices while it is working.
- **Casting Call accepts a whole long chapter** at once, in seconds, and if anything goes wrong nothing is half assigned.
- **EPUB files with a broken link now import,** and pages outside the reading order are left out.
- **A failed allowance check no longer writes the engine's error text to the log.**

### [Fixed] - 2027-01-02 (the speaker you chose stays)

- **Casting Call skips a suggestion whose dialogue tag changed** in another window, instead of assigning the new name.
- **Another app can't replace a speaker you chose** unless it says a person made the change.

### [Fixed] - 2027-01-02 (publishing a voice with no sample)

- **Publishing makes one voice sample, not several.** While the sample was being made, Studio started another every few seconds, which a cloud engine could charge for.

### [Fixed] - 2027-01-02 (notes and audio when lines are joined)

- **A listening note follows its words** when its line is joined to the one before it. It used to read "Line removed".
- **Recording how a line's speaker was decided never joins it to the next line,** which threw away the audio of both.

### [Changed] - 2027-01-02 (undo a finished note)

- **Done on a listening note can be undone.** The note leaves at once, and **Undo** brings back the same note on the same line.

### [Changed] - 2027-01-02 (the end of a render)

- **A time estimate that arrives partway through a render now counts down**, instead of reading "ETA: 0:00" until the job ends.
- **The last moment of a render reads "Finishing..."** instead of "ETA: 0:00" once the bar shows 100%. The queue total says it only for the last job left, and no longer while a bar is still under 100%.

### [Changed] - 2027-01-01 (notes in the margin)

- **Listening notes sit beside their lines.** Click one and a red curve joins it to its sentence, which is highlighted. **Render again** and **Done** are on the note. On a narrow screen the notes are listed under the text.

### [Changed] - 2027-01-01 (Casting Call in the chapter text)

- **Casting Call shows its suggestions inside the chapter.** Each quotation is marked in its speaker's colour, and clicking it offers the likely speakers, **No one** and **Other…**. The tick boxes are gone. It now works on a phone too.
- **Unsure lines are yours to decide.** They have a dashed outline and are left out of **Accept** until you choose a speaker.

### [Fixed] - 2027-01-01 (voice server and proxies)

- **A proxy set on your computer no longer sees Studio's calls to its voice server.** Those calls, and the private token they carry, now stay on your computer. Calls to the internet still use your proxy.

### [Changed] - 2027-01-01 (publishing a voice)

- **A new Hugging Face repo is private unless you choose Public.**
- **What is uploaded is what you reviewed.** If the voice or the repo changes before you press **Publish**, nothing is sent and the new list is shown.
- **An imported voice keeps its licence** when you publish it again.

### [Added] - 2027-01-01 (Mac voices)

- **Mac voices (Beta)** is on the Engines page under **Available to add**, on a Mac. It speaks with the voices already on your computer: no account, and nothing leaves the computer. It sounds plainer than XTTS or cloud voices, so it suits drafts and previews.

### [Added] - 2027-01-01 (voice languages)

- **Pick voices by language.** When an engine says what language each voice speaks, the voice list has a **Language** menu with plain names such as "English (United Kingdom)" and an **All languages** choice, and groups the voices under language headings. It starts on your browser's language when the list has it.

### [Added] - 2027-01-01 (allowance bar)

- **The allowance is drawn as a bar.** The bar fills with the share used, with the percentage beside it. When the service says how long its period is, a thin mark shows where today falls between the start and the reset. ElevenLabs needs the next update of its plugin, which needs Studio 2.1.0.

### [Changed] - 2027-01-01 (voice server)

- **The voice server answers only Studio.** Any program on your computer could use it without a key, paid cloud voices included. It now refuses every request except Studio's own. If you built an app that called port 7862 directly, switch it to the outside TTS API (`/api/v1/tts`) with the key from Settings, on Integrations. Studio's own pages still ask for no key on your computer, so a program running as you could still go through those.

### [Changed] - 2027-01-01 (Hugging Face sharing)

- **Publishing asks first.** Before anything is uploaded, Studio shows the destination repo, whether it is public or private, and every file that would be sent, including whether a voice sample is among them. Nothing leaves your computer until you press **Publish**.
- **Voices show where they came from.** An imported or published voice lists the repo, the exact revision and the licence on its page.
- **Your token stays out of logs and error messages,** and Settings says where it is kept.
- **Search shows each voice's author,** lists up to 50 voices and says when more match.

### [Added] - 2027-01-01 (casting call)

- **Casting Call.** In a chapter, **...** then **Casting Call** reads the dialogue tags ("said Marcus", "Jane replied") and suggests who is speaking each quotation, grouped by character. Tick the ones you agree with and press **Accept**; nothing is assigned before that, and lines you already cast are never changed. A guess from "he said" or "she said" is marked **Unsure** and starts unticked. It works on your computer by rules alone, with no AI model and nothing sent anywhere.

### [Added] - 2027-01-01 (listening notes)

- **Notes keep their line and time, and can render a line again.** A note written in **Listen** is now saved with the book instead of in the browser, with the line it is about and the time in the audio. Each note has **Render again**, which sends just that line to the queue. A line can hold more than one note. Notes you wrote before move over by themselves the first time you open the chapter in Listen.

### [Fixed] - 2027-01-01 (new voice window)

- **The player no longer covers the Create Voice button.** Playing a voice preview in Create New Voice used to put the player bar over the window's buttons on a small screen. The window now stays above the bar and scrolls if it has to.

### [Added] - 2027-01-01 (cloud allowance)

- **The Engines page shows how much of a cloud account's allowance is left.** An engine that can tell (ElevenLabs, once its plugin is updated) shows a line such as "2,500 of 10,000 characters used · resets 14 January" on its row and in its settings, with a **Refresh** link. It warns when under a tenth is left and says "Your characters for this period are used up" when nothing is. Studio asks only when you open the page or press Refresh.
- **Running out of allowance no longer looks like a wrong key.** A render or preview that fails because the account has nothing left says the allowance for this period is used up.

### [Added] - 2027-01-01 (engines for one system)

- **Available to add shows only engines that work on your computer.** An engine made for one system, such as a Mac-only one, is listed only when Studio runs on that system.

### [Added] - 2027-01-01 (engine logos)

- **Engine logos.** On the Engines page, ElevenLabs and Voxtral (Mistral AI) show their logo in place of a letter, whether installed or still in **Available to add**. Engines whose owners do not allow their logo to be shown this way keep the letter.

### [Added] - 2027-01-01 (render changes)

- **Render changes.** When you have edited a chapter that was already rendered, its menu on Contents and the chapter's **...** menu offer **Render changes**, which renders only the lines you edited and keeps the rest. **Render chapter** still renders everything again.

### [Added] - 2027-01-01 (pronunciation)

- **Fix a word from the text.** Select a word in a chapter and choose **Fix pronunciation** in **...** to start an entry with it. **Hear it** plays your respelling before you save.
- **Pronunciation for a series or every book.** An entry can apply to this book, its series or all books. The closest entry wins.

### [Added] - 2027-01-01 (audition)

- **Audition a line.** In a chapter, **...** then **Audition** lets you hear one line in two to four voices side by side and give the line the one you like. The takes are previews and never become chapter audio. Studio asks first before a line goes to a cloud voice.

### [Added] - 2027-01-01 (outside apps)

- **Recent requests.** The Outside apps pane lists the last 50 requests other apps made, with the app, the route, the time taken and the answer, so you can see why a connection fails. The text sent and the key are never kept.

### [Added] - 2027-01-01 (book templates)

- **Templates for a series.** On a book's **Book** tab, **Save this book as a template** keeps its chapter titles, cast with their voices and settings. The New book sheet then offers **Start from**, so the next book begins set up. A template never holds your text or audio.

### [Added] - 2027-01-01 (insights)

- **Insights.** A new pane in Settings shows how much audio and how many words your library holds, how fast each engine renders, and which voices you use most. It is worked out on your computer from what Studio already stores; nothing is sent anywhere.

### [Added] - 2027-01-01 (EPUB import)

- **Import an EPUB.** Drop an `.epub` on the New chapter sheet's Upload tab. Studio splits it into chapters from the book's own contents list and shows them for review before anything is added. Every row in that list now has a Remove button.

### [Added] - 2027-01-01 (resume or discard after a restart)

- **Ask before resuming jobs.** A new switch in Settings. When it is on, Studio asks after a restart whether to resume or discard the jobs that were cut off, and shows how far each had got. It is off by default, so Studio still picks up by itself.

### [Added] - 2027-01-01 (audio finishing and export)

- **Export presets.** When you assemble a book, choose **M4B audiobook** (as before), **ACX** (one MP3 per chapter in a zip), **Podcast** (one MP3) or **Custom**. Studio remembers the choice for each book. Books you never change still make the same `.m4b`.
- **Trim silence.** A new assembly option shortens long pauses in the finished book: Light, Medium or Strong, chosen per book. It is off by default and never changes your rendered chapters.
- **ACX loudness check.** Each rendered chapter in the assembly list shows whether it meets ACX's loudness, peak and noise floor limits. Press the label to see the numbers. **Normalize loudness** (off by default, per book) brings each chapter to the ACX level as the book is assembled, without changing your rendered chapters.

### [Fixed] - 2027-01-01 (progress and queue)

- **A rendering chapter reads "Processing..." on Contents,** as it does in the queue, in place of the word "running".
- **A chapter whose lines are all rendered reads "Ready to stitch" on Contents** when only its finished file is missing. It used to read "Not rendered" beside a full ring.
- **The ring on a Contents row fills as lines finish.** It used to wait for the whole chapter.
- **A line that failed because a cloud engine's allowance ran out says so in the chapter editor,** and offers engine settings. It used to read "the render did not finish".
- **No countdown while a voice model loads for the first time.** A chapter no longer reads 100% with an ETA of 0:00 before its first line is done. That chapter shows its percent with no countdown; the countdown is back from the next one.

### [Fixed] - 2027-01-01 (small fixes after 2.0.1)

- **Switching books quickly always lands on the book you clicked.** Clicking another book in the sidebar and then the first one again could leave an empty page.
- **Progress reaches the end when a line is only punctuation,** a failed line you turn into a stage direction no longer keeps its chapter on Error, and XTTS goes back to retrying made-up words once a slow voice reads a line at normal length.
- **The production tally starts at zero.** An engine's own check no longer counts as words you rendered.
- **Cast with a chapter open in two tabs:** a change to a repeated word can no longer land on another copy of it, and Undo says "Nothing to undo" when the other tab already removed the cue.
- **Words you were offered back in Write stay on offer** when you type something else and leave before answering.

### [Changed] - 2027-01-01 (engines and plugins)

- **Engine updates.** The Engines page now shows each engine's version before you add it, lists the engines that have a newer version, and updates them all with one button. Studio checks once a day when you open the page, or when you press **Check now**.
- **You can dismiss "XTTS (Local) couldn't get ready".** If you only use cloud voices, press **Leave it off** beside **Try again** on the Engines page. The message stays away, and you can still switch XTTS on later.
- **An engine's test audio is kept with its data, not in its program folder.** Run Test now saves its sound in `plugin_data/<engine>/`, so reinstalling or updating an engine never loses or overwrites anything inside the engine's own folder. For plugin authors: write the test audio to `self.test_output_path()` (plugin SDK 1.7).

## [2.0.1] - 2026-12-31

Bug fixes for 2.0, and four more cloud engines to try, in beta. No change to your library.

### [Fixed] - 2026-12-31 (2.0.1 bug fixes)

- **Listen keeps up with the voice:** the highlighted line now moves when that line is really spoken. It used to fall up to 2 seconds behind in chapters with several voices or short lines.
- **A voice's default variant stays the one you chose** after a restart, even when the voice also has a variant called Default.
- **Unsaved words in Write are kept.** If you go back, close the tab, or Studio stops while you type, your words are there when you open the chapter again. If the chapter changed meanwhile, Studio offers them instead of replacing anything. Edits to a chapter you left are sent as soon as Studio answers.
- **Cancel means cancel in Write.** After you cancel a save that would drop a line's voice, leaving the page no longer saves it anyway.
- **The status line tells the truth in Write,** and Listen and Revise say they are waiting when Studio is down, not that the chapter is empty.
- **A chapter can be edited right after a crash.** If Studio was closed in the middle of a save, that chapter used to refuse edits for up to 15 minutes.
- **Rebuilding a chapter no longer holds up the queue** for minutes when the engine server has stopped answering.
- **"Mr." and other titles no longer split a line** when you paint its words with one voice.
- **Painting a whole sentence back to one voice makes it one line again,** so it renders in one piece.
- **Leaving Cast renders the right lines** in three rare cases: a line painted while a render was starting, words painted into the line beside them, and a cue brought back with Undo.
- **Your browser asks before closing the page** while voices you painted are still saving.
- **The Assign button is no longer cut off** when you select words on a chapter's first line.
- **Changing an engine's settings waits for its lines.** Saving a new model in the middle of a render used to fail the lines still waiting. Studio now asks you to let them finish first.
- **A refused engine setting says why,** right under the settings.
- **"No voice engine is on" no longer flashes** while an engine restarts after a crash.
- **"Voices can't speak yet" names the engine that failed** when your other engines still work.
- **A render with no audio is reported as failed,** not finished.
- **XTTS makes up far fewer words.** When a short line comes back much longer than anyone could say it, Studio renders it again and keeps the best take.
- **Time left is right from the first render.** Downloading or loading the voice model no longer counts as rendering, which used to show about ten times too long.
- **XTTS works right after an update** without a manual Verify, if it was already on.
- **Rendering chosen lines shows real progress.** The On Air percent now counts the lines you asked for, instead of sitting at 0% and jumping to 100%.
- **A chapter with failed lines says Error** in Contents, and a chapter changed since its render no longer counts as rendered in the header.
- **New characters get clearly different colors,** wherever you add them.
- **Keyboard users can skip the sidebar:** the first press of Tab offers "Skip to content".
- **Dragging in the queue works with Reduce Motion on.**
- **A new chapter no longer shows its internal id** for a moment, and deleting a book no longer says it cannot be undone when it can.
- **Only the newest message shows on a phone,** and an open cue editor no longer jumps when a message arrives.
- **The player names a single line** ("Line 8") instead of calling it by the chapter.
- **Screen readers get headings in the right order** on Book, Cast, Listen and Publish.
- **Your text stays put when a line can't play.** The message in Write and Revise used to push every line down, so the Play button flickered under the mouse.
- **The player goes back to Play** when a file can't be played, instead of staying on Pause.
- **The online demo has real voices:** Play, Listen and voice previews now speak its lines. Lines you change there say they have no audio.
- **Finished chapters leave "Processing now"** within a couple of seconds, without a cancel button, and the heading counts the cards under it.
- **Queue Remaining works right after you remove a chapter** from the queue, and says so when there is nothing left to queue.
- **A forced re-render started through the API** shows its time left and starts at 0%.

### [Added] - 2026-12-31 (four more cloud engines, in beta)

- **Fish Audio, Amazon Polly, Azure AI Speech and Google Cloud Text-to-Speech** are on the Engines page under **Available to add**. They are marked **Beta** because they haven't been fully tested yet. Each needs your own key, and each company bills you separately.

### [Changed] - 2026-12-31 (publisher links)

- **Bright Oddity Press links open the Audiobook Studio page** instead of the publisher's home page, on About, the website and the online handbook.

## [2.0.0] - 2026-12-31

The biggest update Studio has had, almost nine months in the making. Work started in April 2026, two days after 1.8.5.

- **A chapter workspace built for repair:** write, cast, revise and listen in one place, and render only the lines you change.
- **A voice for part of a sentence,** so a quote and its narration can differ.
- **Performance cues** that ElevenLabs voices act on Eleven v3 and v4 models.
- **Voices with variants,** each with its own samples and history.
- **Engines as plugins:** XTTS comes with Studio. Voxtral and ElevenLabs install from the Engines page.
- **A new queue** with live progress, pause, stop, reorder and recovery after a restart.
- **Publishing, backups, offline Help** and light and dark themes.

Coming from 1.x: your voices, books and finished chapter audio move to the new layout the first time 2.0 starts, and the database is backed up first.

Everything below, down to 1.8.5, went into 2.0. The dates and build numbers are when each change was made, not separate releases.

### [Added] - 2026-12-30 (text width)

- **Set how wide the chapter text is:** the new **Text width** button in the chapter toolbar opens a slider, from a narrow column to the full space. It applies to every book and mode, and Studio remembers it.
- **The text starts wider** than before, and **Write** fills the height of the page.

### [Fixed] - 2026-12-30 (release check fixes)

- **A new install says what it is doing:** Welcome, Engines, Cast, Contents, Voices and the voice lists say XTTS (Local) is getting ready, change by themselves when it is on, and offer **Try again** on Engines if it fails. A slow download is no longer cut off after five minutes.
- **The same words everywhere while voices get ready:** the chapter editor, voice pages, tooltips and error messages say the engine is getting ready or could not get ready, instead of asking you to turn it on. A passed **Verify** clears a failed first check, and a voice on an engine with no key says it needs one.
- **Voice lists use words:** an unusable voice says why under its name.
- **Phone:** **Download** and **Delete** on Publish and **Add** on Cast are on screen.
- **After a crash:** a failed job no longer shows as finalizing, the bar left by a finished retry goes away, and a refused retry gives the real reason.

### [Fixed] - 2026-12-30 (saving in Write)

- **A chapter opened while Studio restarts can be saved again.** Write, Cast, Listen and Revise load the chapter by themselves once Studio answers.
- **A failed autosave in Write is sent again by itself,** without another key press.

### [Fixed] - 2026-12-30 (chapter status circle)

- **After a cancelled or failed render,** the circle shows what was finished right away, without reloading the page.
- **See how much of a chapter is done:** the status circle is back on every row of the chapter list, with its ring for finished segments.

### [Changed] - 2026-12-29 (small fixes before 2.0)

- **Failed chapters are easy to find:** the **Queue** page lists them under **Needs attention**, and each row opens the chapter.
- **Retry stays in view:** the failed-lines bar now sits above the status bar. After the last failed line works, the chapter no longer shows an error.
- **Switches that are off are easier to see.**
- **Phone:** each chapter row says its status after the word count.
- **Plainer words** on Welcome, **Publish** and **Cast**, and every "render again" question now reads the same.

### [Fixed] - 2026-12-29 (small fixes before 2.0)

- Typing right after adding a chapter no longer switches modes or loses letters.
- Painting words very quickly in **Cast** no longer drops any.
- A voice in **Cast** that cannot be saved now says which words to paint again, and the page shows what was really saved.
- Adding or removing a cue changes only the cue, even while another paint is still saving.
- Painting quickly in **Cast** no longer puts a voice on the wrong word or misses one.
- A cue or selection now lands on the words you picked, even if the lines change while the editor is open.
- **Undo** stays when only part of a cue removal fails to save.
- A click in **Cast** is no longer lost when a save redraws the page during it.
- **Cast** shows Saving until every paint has been saved.
- Switching mode or chapter right after painting no longer throws away paints that were still saving.
- If you change the text in **Write** while paints are still saving, **Cast** names the words to paint again.
- Leaving **Cast** renders only the lines you painted there, not ones whose paint failed or that you changed in **Write**.
- Text you delete from a chapter in **Write** stays deleted when you come back.
- When several paints fail to save, the message names each lost paint by its first few words, five at most. A cue that could not be removed no longer offers Undo.
- If a chapter was changed somewhere else, **Cast** shows the newest version and asks you to paint the named words again.
- If Undo cannot bring every removed cue back, Studio says some words were left as they are.
- **Render error** stays until every failed line has rendered again.
- Typing in a new chapter is kept even when Studio is slow to add it.
- The failed-lines bar counts lines the same way **Needs attention** does, and stays until none is failed.
- **Settings** no longer shows an engine that cannot speak by itself as the default.
- Retrying failed lines waits while the chapter is already rendering.
- The header and the **Contents** page now agree on how many chapters are rendered.
- Queueing just after startup says the engines are still starting.
- **New voice** no longer offers an engine that cannot speak by itself, and a voice with a missing default version still works.

### [Changed] - 2026-12-29 (performance cues)

- **Cues change how a cloud voice reads, where the voice can act them:** with a current ElevenLabs engine plugin on Eleven v4, v4 Turbo or v3, Whisper, Shout, Scared and the other cues are sent as audio tags. Volume is now a menu with Whisper and Shout. The cue editor says whether the line's voice will act the cue, offers to switch the model when that helps, names any part it will ignore, and an ignored cue shows in amber. If the new model does not work with your key, Studio goes back to the old one. XTTS does not act cues.
- **The note follows each voice:** a voice with its own model in Voice Lab is judged by that model, and **Use Eleven v4 for this voice** changes only that voice. The editor also names a pace, note or intensity that would send nothing, and after a switch says that rendered lines keep their old sound until you render them again.
- **No switching in the middle of a render:** changing the model for every voice waits until the renders in the queue have finished, so waiting lines do not fail.
- **Space works on buttons again:** in the chapter editor, Space now presses the button you reached with the keyboard. Before, it always started playback.

### [Changed] - 2026-12-29 (chapter list and editing)

- **Click anywhere on a chapter to open it:** the title no longer starts a rename. **Rename** is in the row's menu.
- **A simpler chapter list:** each row shows the title, its word count and length, and whether it is rendered or changed. **Book ready** is now a quiet line at the top.
- **Hear a line while you fix it:** **Revise** has a **Play** button beside every line, and **Write** has one beside the paragraph you are in. If the words changed, Studio saves and renders just that part, then plays it. **Option+Space** does the same. A cloud voice uses credits for each changed line you play, the same as a render.
- **Write opens ready to type:** no more **Edit text** or **Edit anyway**. A new blank chapter starts with the cursor in the text.
- **Dragging a chapter sticks:** the dragged chapter stays where you drop it. It used to jump back until you reloaded.
- **A calmer Render button:** it stands out only when there is something new to render.
- **Clearer refusals:** when Studio cannot apply an edit in **Revise** or **Cast**, it now says why.
- The chapter menu's **Queue Chapter** is now **Render chapter**.
- **Leaving Write while Play is asking keeps your words:** if a line loses its character that way, a message names it so you can set it again in **Cast**.

### [Fixed] - 2026-12-29 (saving and editing text)

- **Saving text during a render no longer freezes the app:** saving a chapter while a render was reporting progress could leave every screen waiting until you restarted Studio.
- **Saving text no longer fails after you gave part of a sentence its own voice:** the save could be refused, or leave lines that could no longer be edited. Each line now keeps its own part of the sentence.
- **Editing a line no longer damages the chapter:** after saving in **Write**, the next edit in **Revise** could cut words in the wrong place, or fail with "Save failed". Chapters affected only by line breaks or spacing are repaired the next time you edit them, and lines you didn't change keep their voice and audio. If a line's words no longer match the chapter text, Studio now changes nothing instead of guessing; open **Write**, check the text and save it.

### [Fixed] - 2026-12-29 (plugin authors)

- **The plugin template passes Verify:** a plugin copied from the template can now be verified, tested and turned on. Before, it installed but its switch stayed off. It also no longer uses Studio's internal code.
- **Clearer engine test errors:** when an engine's test fails, the message gives the reason instead of "None".

### [Fixed] - 2026-12-29

- **Part of a sentence can have its own voice:** in **Cast**, drag across the words you want, such as only the quote in "The character voice," said the narrator, then choose **Assign**. The button used to do nothing.
- **Hugging Face search works again:** the Discover tab and importing a voice failed with an error, because Hugging Face's own library had changed.
- **Repeated lines keep their voice:** when the same short line appears more than once, such as "Yes.", adding or removing a sentence above it no longer loses that line's voice or finished audio.
- **Words painted one at a time read as one phrase:** each word used to be recorded on its own, which sounded choppy.
- **No made-up countdown on a new engine:** the first time you rendered with an engine Studio hadn't timed yet, a line could show a countdown based on a guess. It now waits until there is real progress.
- **XTTS turns on even if you quit early:** closing Studio during the first voice check, while the model was still downloading, used to leave XTTS off for good. Studio now checks again the next time it starts.
- **Steadier line countdowns:** on engines you've used before, a line's countdown now starts from how fast that engine really runs on your computer, not a built-in average.
- **Plugin checks:** Studio refuses a plugin whose text split size is larger than its text limit, and says which numbers to fix.
- **Tips are readable in dark mode:** the tip under **New voice**, the backup form and lines waiting to render no longer show as a bright box.
- **Buttons are readable in dark mode:** **Show failed lines**, **Clear filters** and the buttons that fix a switched-off engine had black text on a dark page.
- **Clearer names for screen readers:** the New book and voice dialogs, the voice picker in **Cast** and the player now say what they are.
- **Finished audio stays when you render again:** if a line was stuck from an interrupted render, queueing the chapter used to delete its finished audio right away. It now stays until the new render is done.
- **Exporting a voice you made:** it works now. Before, Studio refused every voice you had made yourself. If Class, Gender, Age or Language is missing, Studio says which one to fill in.
- **Voice icons travel:** an exported voice keeps its icon when you import it.

### [Changed] - 2026-12-28

- **Help is inside Studio:** it is the last row under **Settings** and works with no internet. It opens on the topic for the screen you were on, you can search it, and many topics show a short scene doing the task. **Open this screen** takes you there.
- **The online handbook shows the same pages:** old links to it still land on the right topic.

### [Fixed] - 2026-12-28

- **Leaving Cast keeps your finished chapter:** if you cast lines, rendered the chapter and then left **Cast**, Studio rendered those lines again and the chapter lost its finished audio. It now renders only lines you changed after that render.

### [Changed] - 2026-12-27

- **The online demo is now Studio itself:** it opens the real screens with a small sample library. Cast lines, render chapters and use the queue; nothing is saved. Fourteen short scenes play common tasks for you.
- **You can assemble a book with a changed chapter's old audio:** if you edited a chapter after rendering it, it now appears in the chapter list on **Publish**. Tick it to use the audio you already have. If a chapter changes while the list is open, Studio asks before using its old audio.
- **Assembling a restored book works the first time:** the demo book used to fail because its output folder was missing, and **Publish** still said it had succeeded. Publish now tells you when an assembly fails.
- **Studio tells you why a book can't be assembled:** the reason now shows on screen, for example a missing audio file, and your chapter choices stay as they were.

### [Fixed] - 2026-12-27

- **Chapters that use only a cloud engine render again:** a chapter whose voices all came from an engine such as ElevenLabs failed. It now renders line by line, each line in its own voice.
- **Rebuild on the Contents page makes new audio:** confirming the rebuild used to reuse the old audio. It now renders every line again.
- **A refused rebuild keeps your audio:** if an engine is off or a voice is missing, the rebuild is refused and nothing is deleted.
- **Renders resumed after a restart keep their voices:** lines that rely on the book or global default voice now resume with it.
- **Progress holds while the queue is paused:** the progress bar, countdown and text highlight no longer run on while nothing is rendering, and they carry on from where they stopped when you resume.
- **The handbook loads:** the online handbook stayed on "Loading".
- **Text highlighting keeps an even pace while a section renders:** in the chapter editor, the highlight used to race to the end of a long section and then wait there. It now follows the same time estimate as the section's progress bar.
- **Menus work properly from the keyboard:** the arrow keys no longer stop on a blank line in a "More actions" menu, and closing a dialog you opened from a menu puts you back on that menu's button.
- **Render chapter waits until the chapter has loaded:** a very quick click used to skip the warning for long chapters and the question before a rebuild.
- **Pages fill a small window:** at tablet width and below, some pages stopped short and left a blank strip on the right.

### [Changed] - 2026-12-26

- **Uninstalling an engine can also delete its downloaded models and caches:** the Uninstall Plugin dialog now includes an "Also delete downloaded models and caches" checkbox (ticked by default) with the reclaimable size (for example, `1.7 GB` for XTTS). Your settings and API keys are always kept so reinstalling the engine picks them back up.

### [Changed] - 2026-12-25

- **XTTS keeps its model and voice cache in its own plugin data folder:** the 2 GB XTTS model and the speaker cache now live in `plugin_data/xtts/` instead of your user folders (`~/Library/Application Support/tts` and `~/.cache/audiobook-studio`). If you already have the model, Studio moves that one model folder across the next time XTTS starts, with no new download; other models in that folder (Bark, for example) are left where they are, and if the move fails nothing is deleted and XTTS downloads as before. Removing the XTTS engine does not delete `plugin_data/xtts/`; delete that folder yourself to reclaim the space.

- **Open the queue from the keyboard:** press **Option+Q** (Mac) or **Alt+Q** to open or close the queue panel from any page. It does nothing while you are typing in a text field. The shortcut shows when you hover the Queue item in the sidebar.
- **The Queue item shows when the panel is open:** while the queue panel is open, the sidebar's Queue item is drawn as pressed, so it no longer looks like the page you are on. The count badge keeps its digits steady, shows 99+ for a long queue, and has a ring around it when the sidebar is collapsed.
- **The text commit dialog says "commit":** after you edit the text of a chapter that has audio, the preview asks "Commit These Changes?" with **Commit Only** (saves the text) and **Commit and Queue** (saves it and renders only the changed lines). What the buttons do has not changed.

### [Fixed] - 2026-12-25

- **Install finds Python 3.11 on its own:** with no Python 3.11 on the machine, the launcher now asks `uv` to fetch one first, then falls back to `conda`, and retries `conda` with its classic solver when the default one cannot load (the Pinokio failure on some Macs).
- **The demo library never replaces your database:** the demo is restored only on a true first run. Deleting every book and voice while keeping your settings, engines or queue history no longer lets the next start overwrite your database.
- **A faster, steadier install:** the launchers use `npm ci`, so the lock file is never rewritten and Update no longer stops on a changed file; the test and lint tools (pytest, ruff, coverage) moved to `requirements-dev.txt`, so a normal install is smaller; and if XTTS cannot be installed on a platform or Python it does not support, setup now finishes and Studio starts with XTTS marked unavailable. The supported platforms are listed in the README and Getting Started.
- **A voice with no samples says so:** rendering with an XTTS voice variant whose folder has no audio samples now fails with a message naming that folder, instead of an FFmpeg library error. Add samples to the variant, or pick one that has them.
- **Large chapters ask before rendering in every mode:** pressing **Render chapter** in Write, Revise or Listen on a chapter over 50,000 characters now asks "Large Chapter Warning" first, the same question Cast already asked.
- **"Edit in Write" opens Write:** the link under the long-sentence warning in Cast used to point at a Manuscript page that no longer exists. It now reads **Edit in Write** and switches the chapter to Write (asking first if Cast has unsaved changes).
- **The cue editor keeps your Other value:** in a performance cue, moving through Pace, Pitch or Volume with the arrow keys (or clicking a preset) and back to **Other** brings back the value you typed, instead of clearing it.
- **XTTS Verify follows your Keep Model Loaded setting:** with **Keep Model Loaded** off, Verify no longer keeps the model in memory, and with it on Verify uses your idle time. A **Model Idle Timeout** of 0 now keeps the model loaded until Studio restarts, as its description says; before, 0 reloaded the model for every render. The **Verify now** banner and the **No engine is on** callout now say "Loading the voice model, this can take about a minute." while they wait on a model load.
- **Queue Remaining no longer fails quietly:** pressing **Queue Remaining** while a job from a live update was running could stop with an error and queue nothing. It now queues the remaining chapters.
- **Engine speed history stays for idle engines:** Studio's cleanup of old render timings now keeps each engine's own newest 100, so an engine you have not used for a month (ElevenLabs, say) keeps its calibrated speed after long XTTS renders.

- **XTTS is ready after a fresh install or an upgrade:** the first time Studio starts, it checks XTTS in the background and turns it on when the check passes, so you can render without visiting the Engines page first. If the check fails, XTTS stays off and the Engines page shows why. If you turn XTTS off yourself, it stays off.
- **Upgrading a v1 library keeps your voices working:** voices made in v1 that never recorded an engine now come across as XTTS voices (v1 had only XTTS), so they render instead of failing. A voice like "Studio Narrator" keeps its variant name ("Dramatic") instead of becoming "Default". Your voice folders move to the 2.0 layout as the app starts, characters and the book point at the voice names you see in the Voices list, and lines that only carried their character's voice follow the character instead of showing as one-line overrides. Line voices you set yourself are kept.
- **A cleaner first start:** the launcher no longer prints a stray "restore-needed" or "library-present" line, a brand-new install no longer makes a backup of its empty database, and installing the demo library clears out leftover database files from an earlier install first.
- **A new demo library for 2.0:** the demo book opens straight away with no upgrade step. It uses only XTTS voices, the book has its narrator voice set, and chapter 2 is rendered with its line audio so you can play it and fix a single line.

### [Changed] - 2026-12-25

- **Every install gets the same tested package versions:** `run.sh` and `run.ps1` (and so the Pinokio launcher) now install Studio's and XTTS's Python packages at the exact versions pinned in `requirements.lock`, instead of whatever was newest that day. The one exception is the NVIDIA (CUDA) libraries under XTTS, which follow the PyTorch download for your graphics card. The first launch after this update reinstalls the packages once to match the pins.
- **Pinokio keeps your library when you Reset:** the Pinokio launcher now stores your projects, voices, engine settings and database in a `data` folder next to the app instead of inside it, and moves an existing library there the first time it starts. Reset still reinstalls the app from scratch but no longer deletes your work. If you install with `run.sh` or `run.ps1` yourself, nothing changes: set `AUDIOBOOK_STUDIO_DATA_DIR` to a folder if you want the same separation (move your existing `projects`, `voices`, `plugin_data` and `.db` files there first, with Studio stopped).

### [Changed] - 2026-12-24

- **For plugin authors, a smaller app adapter (plugin SDK 1.5):** an engine's app adapter no longer needs `validate_environment` or `build_voice_asset`. Nothing ever called them, so every engine had them only to raise an error. Engines that still have them keep loading and working with no change, and you can delete them whenever you like once you test against SDK 1.5 or later.

- **Guides for adding and publishing engines:** the Engines part of [[Settings]] now walks through adding an engine with **Get** from the official list or by pasting a GitHub link, and what to do before turning it on. Plugin authors get a new page, Publishing a TTS plugin for Audiobook Studio, covering the template, the manifest, sharing a repository link, and how the official list pins each engine to a checked commit.

- **Text sizes tidied:** text across the app now uses the same small set of sizes. Most labels and captions moved by less than a pixel and a few headings by a little more, so text lines up more evenly from page to page.

- **The queue slide-out is back:** clicking **Queue** in the sidebar (or in the phone menu) slides the full queue in over the page you are on again, inside a book and in the chapter editor too. It shows every job with its progress bar and segments, Pause, and the cancel buttons, so you can stop a render without leaving the book. **Show all** at its top opens the Queue page. The small Queue popover is gone.

- **Stopping a running render asks first, then stops at once:** cancelling a render that has started (on the Queue page, or with **Stop All** or **...** > **Stop rendering** in a chapter) now asks "Stop Rendering?" and stops it as soon as you confirm. Before, it kept rendering through the 10 second Undo window. Rows still waiting to start keep their Undo.

- **Mixed chapters show a countdown again:** a chapter that mixes engines (for example XTTS and ElevenLabs) now shows how long is left, worked out from each line's own engine speed (XTTS lines from past XTTS renders, ElevenLabs lines from past ElevenLabs renders). If one of those engines hasn't rendered anything yet, there is no countdown until it has, rather than a guess.

- **Verify says when it is loading the voice model:** on the Engines page, pressing **Verify** on XTTS's row when its model isn't loaded yet now shows "Loading the voice model, this can take about a minute." under the timer, so the wait has a reason. When the model is already loaded (after a recent render, with **Keep Model Loaded** on), verifying reuses it and finishes in seconds.

- **One page fade:** opening the Library or a book's Cast stage plays the same short fade as every other page. Before, those pages added a second, slower fade on top.

### [Fixed] - 2026-12-24

- **Render chapter does something in Write mode:** on a chapter whose audio is already done, the button at the bottom of the chapter editor now reads **Re-render chapter** in every mode, as it already did in Cast. Pressing it asks before rebuilding, then queues the render. Before, Write showed **Render chapter** and pressing it did nothing.

- **Write, Revise and Listen always open the chapter you picked:** they no longer start on the first chapter for a moment and then switch.

- **Engine calibration text stays in its card:** on the Queue page, "not calibrated" and "confidence unavailable" now wrap inside the card on a phone and on a narrow laptop window, instead of running off the edge and making the page scroll sideways.

- **Keyboard fixes:** on a book's Contents page, Tab no longer stops on an invisible file field before **Import manuscript**. In the New chapter sheet, the arrow keys pick Start blank, Upload or Paste straight away (no need to press Space). Closing the queue slide-out with Escape after **Queue Remaining** puts you back on that button, and **Assemble Project** moves you into the chapter list (Cancel brings you back). Screen readers now name each assembly's Download and Delete buttons with the assembly's title.

- **Busy renders stay responsive:** while several lines render at once, saving a long chapter, opening a book's chapter list and checking the queue no longer wait behind each other. Nothing changes in how progress or the countdown look.

- **A line you edit while it renders keeps your edit:** when you changed a line in a mixed-voice selection while it was rendering, the finished audio could be saved over your change. That line now reports "The line changed while it was rendering" so you can render it again.

- **Mixed chapters get their countdown after one render:** lines a mixed chapter sent to ElevenLabs (or another cloud engine) never counted toward that engine's speed, so a mixed chapter never showed how long was left. Each line now counts toward its own engine, and each engine's speed is read from its own renders, so a long XTTS render no longer makes ElevenLabs look new again. A mixed chapter now shows a countdown once each of its engines has rendered a line or been verified on the Engines page. Single-engine XTTS chapters count down as before.

- **Deleting a character marks its chapters out of date:** the character's lines were reset, but the chapter still looked finished and could be assembled with audio in the deleted character's voice. Those chapters now show as needing a re-render, the same as after a voice change. The old chapter audio stays until you re-render.

- **A rebuild stays a rebuild after a restart:** if the app restarted in the middle of rebuilding a chapter, the rebuild carried on as a normal render and kept lines it was meant to redo. It now redoes the lines it had not reached and keeps the ones it already rebuilt.

- **Stop catches a chapter that is starting or finishing:** stopping a chapter from the chapter editor while it was getting ready or wrapping up could leave its queue row looking active. Those rows are now stopped too.

- **Mixed chapters keep every voice at its real speed:** in a chapter that mixes engines, lines from an engine that records at a different sample rate (ElevenLabs at 22050 Hz next to XTTS at 24000 Hz) used to play about 9% fast and a little higher in the finished chapter. The chapter build now converts those lines to the chapter's rate first, so every line keeps its real speed and the chapter's length matches its lines. Chapters from one engine build exactly as before.

- **Screen readers find every page and control:** the empty Library and the Reader page now have a page heading, the play button in the variant editor says which variant it plays, and a voice's variant list no longer puts buttons inside buttons, so screen readers read each control on its own. Keyboard use and the look are unchanged.

- **A stopped rebuild no longer says "Stopped at 40 of 40":** when you stop a rebuild of a chapter that was already fully rendered, the Queue history now counts only the lines the rebuild rendered again. The queue remembers which jobs were rebuilds, so this holds for older history rows too (rows from before this update keep the old count).

### [Changed] - 2026-12-23

- **Settings looks like System Settings:** the bottom of the sidebar is now a **Settings** group with General, Engines, Outside apps (the new name for Integrations) and About, and each one is a single column of grouped rows. The big header card, the "Platform" banner and the tabs across the top of Settings are gone. Theme moved from the sidebar into General.
- **Engines, simpler:** your engines come first as rows with a plain status ("Not checked", "Ready"), a switch and an arrow; click a name for its settings. Engines you can add are listed under **Available to add** with **Get**, and the engine server is last. When no engine is on, a note at the top offers one button to fix it, such as **Turn on XTTS**. Import a plugin file, Refresh plugins, diagnostics and Module settings are in the **...** menu.
- **Outside apps, shorter:** the page is the switch, the key (Show, Copy key, Reset key), its status and two links: the developer guide on the docs site and the API reference. The long guide on the page is gone; it lives in the docs. "Regenerate" is now "Reset key".
- **About, grouped:** version and engines, the production tally with its own **Reset tally**, and diagnostics each have their own section, followed by the credits.
- **Voices is a list beside the voice:** the Voices page lists every voice on the left and opens the one you pick beside it, as in Contacts. Search and one **Filter** menu (engine, class, gender, age, tags) sit above the list; **My voices / Discover**, import, **...** and **New voice** are in the window's toolbar. The cards and the separate Voice Lab page are gone; old `/voices/<id>` links open that voice.
- **Voices whose engine is off stay in the list:** "All" now shows every voice. A voice that can't speak has an **Engine off** label, and a note at the top says why and offers the fix, such as **Turn on XTTS**. The old Disabled filter is now "Engine off" in the Filter menu.
- **A clearer voice page:** the top shows the voice's name, how many books use it and **Play sample**; everything else is in **...**. Below it are Sound (engine and whether it is on, samples, variants), About and Details as simple label and value rows, and the variant editor. Language is picked by name instead of typed as a code, and empty fields say "None" instead of showing an empty box.
- **Library looks like a bookshelf:** each book is its cover, with the title, author and a small status label under it, and no card around it. Covers keep their own shape. View, Sort, In progress, a new search box and **New book** share one row in the window's toolbar, beside the plain title "Library"; the card-size slider, the A to Z button and the "Good morning" greeting are gone. "New Project" is now "New book". Details for a book is in the cover's **...** menu.
- **One place for a book's stages:** inside a book, the bar at the top shows the title, how many chapters are rendered, and the stages (Book, Contents, Cast, Pronunciation, Publish) as one control. The breadcrumb, the tab bar on the page and the stage list in the sidebar are gone. On a phone the stages are a menu. Backups moved into the **...** (More) menu, and Lexicon is now called Pronunciation; old links still work. The book's runtime is on the Book page.
- **Queue in the sidebar:** the sidebar now has Studio (Library, Voices, Queue), your recent books, and the Settings group at the bottom. Click Queue for what is rendering now, Pause, how many finished today and Show all. The Activity page is now the Queue page; old Activity links open it, and the queue drawer is gone.
- **Cast rows say where each voice comes from:** on the Cast tab each character is one row with its real voice, how many lines it has, which chapters it speaks in, and a label: Inherited, Own voice or Temp. Click a row to change its voice; rename, suggest voices and delete are in the row's menu.
- **Voice picker groups:** the voice lists show the voices your cast already uses first (when choosing the narrator's voice in a chapter, the ones used in that chapter come first), then your library. Long libraries show 20 voices and a Show all voices row.
- **Hear voices from the Stage view:** Stage view opens with a list of the voices in the chapter, each with a play button for its sample.
- **New chapter: Start blank, Upload or Paste:** the New chapter sheet suggests the next chapter number and lets you start blank (it opens in Write), upload files, or paste text.
- **Add chapters from Word and Markdown files:** the Add chapters sheet and the import bar take .docx, .txt and .md files. Word files are read as plain paragraphs; Markdown marks such as # and ** are left out so they are not read aloud. Any other file type is skipped with "Use .docx, .txt or .md".
- **Cancelled renders say where they stopped:** in the Queue history, a cancelled chapter shows a grey Cancelled label and a line such as "Stopped at 12 of 40 segments", instead of the last progress message in red. Done and Failed are labelled the same way, in green and red.
- **See what the outside API answers:** Integrations has a "Try it" row under Allow outside apps. It shows "Off · 403" while the switch is off and "On · key needed" when it is on, by asking the server without your key.
- **A calmer chapter workspace:** the chapter's toolbar is now the window's toolbar: back, the chapter title, the four modes, Play, **...** and the panel button. Previous, next, jump to the next unrendered chapter, bookmarks and Rename are in the menu under the chapter title; the View choices are in **...**, where Lexicon is now Pronunciation. The panel on the right runs the full height of the window, brush size is a small menu, Revise shows the line you picked, and only lines with a voice colour are underlined. Write uses the same book typeface as the other modes, without a box around it. Cast's Stage view no longer repeats the voice list. The unfinished tools (Casting Call, Script Supervisor, Plugin) show only in developer mode.
- **Chapter workspace on a phone:** all four modes are in a bar at the bottom, the panel is a sheet above it (Cast shows your voices as buttons), and Render chapter is in **...**.
- **Wiki and handbook brought up to date:** the wiki pages and the online handbook now describe the book tabs, the chapter workspace modes, Stage view, cloud engines and their voice lists, Undo, and queue recovery as they work today.

### [Fixed] - 2026-12-23

#### Engines

- **A just-enabled engine can be used at once:** turning an engine on (or verifying or testing it) and then queueing a chapter straight away no longer says the engine is disabled for a few seconds.
- **Saving engine settings verifies the engine again:** when a saved change needs a new verification (for example a different ElevenLabs model), the engine card now verifies right away and shows its progress and the result. The settings stay on screen while it is unverified, so you can still see and change them.
- **The Engines page says when an engine needs verifying:** the same notice the rest of Studio shows now appears on the Engines page too, with the reason, and each unverified engine's card says "Needs verification".
- **Turning an engine on no longer costs its verification:** an engine that was verified and then turned on stayed verified only until Studio restarted; after that it showed as unverified (this is why XTTS asked to be verified again). Turning an engine on or off now keeps its verification.
- **Refresh Plugins during a render says why:** the server waits until the render ends before refreshing plugins, and the page now says so instead of showing "Plugin refresh failed."

#### Chapter editor

- **Renaming a chapter in Cast no longer saves its text again:** a rename used to send the chapter text along with the title, which could put back older text over edits made in Write or another window. Every chapter text save now names the version it was edited from, and Studio refuses one made from an older version. If that happens you see "This chapter changed somewhere else" with **Load server copy**, your edits stay on screen, and the status bar says Save failed until you choose.
- **Cast always opens the chapter you picked:** Cast takes the chapter from the address, so it no longer opens chapter 1 for a moment and then switches, and voice assignments can't reach the chapter you just left.
- **Render chapter says why it can't run:** when no voice engine is on and ready, or the engine for the chapter's voice is off, the button keeps its name and is greyed out, and a note above the text gives the reason with an **Open Engines** button. It used to read "Disabled" with no reason.

- **Assigning a voice to selected words after an emoji picks the right words:** selecting words in the book view, or painting a word with the word brush, no longer lands one word off for each emoji or rare CJK character earlier in the line.
- **No mis-assigned selections in safe text:** while safe text is shown and a line reads differently from its source, selecting part of that line no longer offers Assign (it could assign the wrong words). Turn safe text off to assign part of the line, or use the word brush, which still maps words correctly.

#### Playback

- **Space starts at the top of the chapter:** in the chapter view, pressing Space with nothing playing starts at the first block in the chapter, not at the first rendered group further down. In a partly rendered chapter, Next and the end of a clip now move on to the rendered group that follows instead of stopping.
- **No flash of the last waveform:** when the player moves to a new clip, the waveform no longer shows the previous clip's shape for a moment before the new one loads.
- **Clearer messages when the server answers oddly:** if the server or something in front of it answers with a web page instead of data, Studio says the request failed instead of showing a "not valid JSON" parser message.

#### Rendering and voices

- **The Queue bar follows a mixed chapter to the end:** a chapter that mixes engines (for example XTTS and ElevenLabs) no longer fills its bar to 100% after the first few segments and waits there. Verifying Mixed had saved a made-up speed for it, which gave every mixed chapter a countdown of a few seconds; that speed is now ignored and no longer saved, and the bar shows the chapter's real progress.
- **Queueing from the book page says when it is refused:** if Studio refuses to queue a chapter from the Contents page (for example its voice's engine is off), you now see the reason, as on the chapter page, instead of nothing.
- **Queue remaining keeps each chapter's own voice:** a chapter that has its own voice is queued with that voice, not the book's.
- **API priority is the setting alone:** the old `TTS_API_PRIORITY` environment variable only applied when the settings could not be read, so it is gone; `api_priority_mode` decides who goes first.
- **Stock voices render in a whole chapter too:** a line voiced by an ElevenLabs stock voice no longer fails in a chapter render with "Choose an ElevenLabs voice for this voice profile in Voice Lab." when the same line generates fine on its own. A chapter render now uses each voice's own settings, including its speed.
- **A finished line stops pulsing:** after a render ends, a line that rendered fine no longer keeps pulsing as if it were still being prepared, and it stays still after a reload.
- **Queue progress holds when you reopen it:** closing and reopening the Queue in the sidebar, or going back to the Queue page, shows the render where it was instead of starting again at 0%.
- **A removed render leaves every queue view at once:** when you remove a render on the Queue page, it also leaves the sidebar Queue and its count right away. Undo still brings it back within 10 seconds, and the render stops when that window ends.
- **A finished job stays finished:** once a render is done, failed or cancelled, a late message can no longer flip it to another state (a cancelled render can't turn into a red failure afterwards), and a job you removed from the queue can't reappear. If you cancel a chapter in the moment after it finished, it shows Done instead of staying stuck as running.
- **Outside API jobs name their engine:** in the Queue history, jobs sent through the outside API show the engine that rendered them (for example "XTTS Synthesis") and still sit under the API filter.
- **A saved parallel-render number can't overload a short-on-memory computer:** new renders start at the most your computer can take right now, even when the saved number is higher (for example one saved before the limit existed). Settings and the engine card say when that happens. Renders already going are not stopped, and the saved number is kept.
- **Lowering the parallel-render number frees XTTS memory without a restart:** XTTS now closes the extra voice workers it no longer needs about a minute after you lower the number, instead of keeping them loaded until the whole render ends.
- **Clearing every per-engine number really clears it:** an empty per-engine list now means no per-engine numbers, even when the server was started with `TTS_ENGINE_CAPS`.
- **Numbers that could never apply are refused:** a parallel-render number above 8, or an engine number above that engine's own limit, sent to Studio's settings API is refused with the highest allowed number instead of being saved and quietly lowered. The Settings controls already stop at those numbers.

- **The ";" pause character pauses again:** a line ending in ";;", such as a chapter title, now gets a pause after it with XTTS. Each ";" is a short pause (about 0.4 seconds) at the start or end of a line. In the middle of a sentence it pauses when each side has at least three words; shorter pieces are read straight through, as before.
- **Baked chapters use the same file name however they finish:** a bake that resumes after a restart now writes the same chapter file a bake started from the editor does.
- **Cancelling a render stops its retry too:** if a slow attempt finished after you pressed cancel, a retry of the same line could keep rendering. It now stops.
- **Edits made while a chapter waits in the queue are rendered:** a chapter now reads its lines when its render starts, not when it was queued. If a line changes while the chapter is rendering, that line's old audio is not saved and the render stops with "The chapter changed while it was rendering. Render it again to include the changes."
- **Lines voiced through their character save their audio:** a line that gets its voice from its character (rather than its own voice setting) no longer has its new audio thrown away as out of date.
- **Cancel stops lines already rendering:** cancelling a chapter now stops the lines that are mid-render too, and their results are no longer saved after the cancel.
- **Cancel all leaves no chapter stuck as processing:** cancelling everything, or clearing the queue, ends running renders properly, and their chapters no longer stay marked as processing.
- **Queueing a chapter can't cancel it:** a chapter could be cancelled by the queue's own refresh in the moment it was being added. It now stays queued.
- **A cancelled full re-render says where it really stopped:** a re-render cancelled early no longer shows "Stopped at 40 of 40"; it counts only the lines it rendered again.
- **Finished lines are kept when the book's folder can't be reached:** opening a chapter while its folder is missing or can't be read (for example an unplugged drive) no longer marks every finished line as needing a render.
- **Changing a voice keeps the chapter's audio:** changing one line's voice, or editing a line, no longer deletes the chapter's finished audio at once. The chapter is marked as changed since it was rendered, and the old audio stays until a new render replaces it.
- **Assemble warns about changed chapters:** building the audiobook now stops and names any chapter whose lines changed after its audio was rendered, instead of quietly using the old audio. Render those chapters again first. (The option to assemble with the old audio anyway exists on the server but has no button yet.)
- **Restart recovery agrees with the queue:** after a restart, a render that recovery finished, could not resume, or ended now shows the same state in the queue as everywhere else, instead of staying cancelled.

#### Engines

- **Engine test results stay out of the engine folder:** the result of an engine's "Test" button is saved with the app's plugin data instead of inside the installed engine's folder. Uninstalling an engine clears its test result. A result saved before this update is not shown until the engine is tested again.
- **Engine settings can show more than one link:** a plugin's settings panel can now show extra links beside its help link, so Voxtral can offer "Open Mistral console" next to its key instructions once its plugin ships the link.

#### Voices

- **New Voice takes WAV samples only:** Studio builds a voice from WAV samples, so the New Voice drop area now takes WAV files and says which other files it skipped. Before, MP3 and other files were accepted and then quietly ignored.
- **Test voice and Rebuild make real audio for ElevenLabs voices:** for an ElevenLabs voice that already has a sample, Test voice and Rebuild now go through ElevenLabs instead of a handler that could report done without making any audio.
- **A clearer copy error in the voice details:** when a prompt can't be copied, the message is easier to read and says what to do: "Could not copy. Allow clipboard access and try again."

#### Library and books

- **Deleting a chapter says you can undo it:** the delete confirmation now says "You can undo for a few seconds." to match the Undo button that follows, instead of "This action cannot be undone."
- **The old project details screen is gone:** Details in the library now opens the book's Book page (title, author, cover). An old bookmark to `/project/<id>/details` opens the same Book page.

#### Accessibility

- **Every "more" menu names its row:** screen readers hear "More actions for Chapter 3" (or the book, voice, variant or cast member) instead of the same "More actions" on every row.
- **Chapter buttons name their chapter:** previous, next, jump to next unrendered, bookmark and play now say which chapter they act on, for example "Previous chapter: Chapter 3".

### [Fixed] - 2026-12-22

#### Chapter editor

- **Autosave no longer overwrites newer text:** if a chapter changed in another tab or window, the editor keeps what you typed, says the chapter changed somewhere else, and offers Load server copy instead of silently replacing the newer text.
- **Closing the tab keeps your last edits:** a pause under 1.5 seconds before closing no longer loses typing. Very long chapters (roughly 64 KB of text) can still miss that last save, because browsers cap what a closing page may send.
- **Deleted chapters forget their remembered mode.**
- **Splitting a line with emoji cuts in the right place:** Revise's "Split in two" no longer lands a few characters off when the line has emoji before the cut.
- **Word and character counts follow line edits:** editing a line's text in the chapter editor now updates the chapter's word count, character count and estimated length, and the book header and Contents show the new numbers without a reload. Chapters pasted or imported with Windows line endings no longer count an extra character per line.

#### Rendering and voices

- **A finished render can no longer be put back to "in progress" by a late progress update:** before, one stray update arriving after a render finished could mark it running again until the app restarted. This guards against one possible cause of a finished chapter showing "in progress" again; that report is still being looked into.
- **Chapters no longer stall on lines with only punctuation:** a line that is just "…" or a bullet is no longer sent to the voice engine (which made the render fail). It becomes a short silent pause (about 0.65 seconds) in the chapter audio, and the chapter finishes and stitches as normal.
- **Failed lines stay listed:** when a line fails for good, it is remembered. After a reload the chapter editor still says how many lines failed and "Show failed lines" lists them.
- **The book's default voice shows correctly:** the chapter editor and the Cast page now agree on the book default (the book's own voice, then your app-wide default speaker). The Cast page selects "Default Speaker" when the book has no voice of its own, and the narrator row says "Chapter voice" when the chapter has its own.
- **Voice engine errors reach the log:** errors and warnings from the voice server are now written to the app log at their real level, with the error's details, so a failed render can be traced.
- **Resuming a render skips finished lines:** a chapter render that picks up again after a stop or a restart keeps the lines whose audio is already done and renders only the rest. A full re-render still redoes everything.
- **A retried line is no longer stopped by an old cancel:** when a line times out and Studio tries it again, the new try runs instead of being stopped by the cancel left over from the first one.
- **Recovered chapters keep their usual file names:** a chapter finished after a restart saves its audio under the same name as any other render of that chapter.

#### Keyboard

- **Escape closes dialogs, one at a time:** the voice dialogs, Edit Project, the cover viewer, Add Chapter and Create Project now close on Escape, and when one dialog sits on top of another, Escape closes only the top one. Focus goes back to the button that opened the dialog, and Tab stays inside the open dialog.

### [Changed] - 2026-12-22

#### Chapter editor

- **One way to voice lines:** the script view no longer has a voice menu on each line (use Cast to give lines a voice), and Studio no longer makes an `uploads` folder. Leftover code for an older editor that could no longer be opened is gone.

#### Chapters

- **Drop files onto Add Chapter:** the Add Chapter sheet on a book's Contents page now has a drop zone. Drop several .txt files at once (or use "or browse"), see each one listed with a Ready, Reading or Not supported label, and add them all as chapters with one button. Files of the wrong type are skipped, not blocking.

#### Deletes

- **Undo instead of confirm for more deletes:** deleting a character, a saved backup, a finished audiobook or a voice sample now hides it at once and shows an Undo for 10 seconds, instead of asking first. If the delete fails, the item comes back with a Try again.

### [Changed] - 2026-12-21

#### Accessibility

- **Accessibility checks now block releases:** the automated axe scan covers the home, Voices, chapter and queue screens in light and dark and has no known issues left. Text is never smaller than 11px, the Studio wordmark and the Ready to go chip are easier to read, every page has a heading screen readers can find, and icon-only buttons are labelled.

#### Chapter editor and casting

- **Failed lines say what broke and how to fix it:** when lines fail to render, the chapter editor shows how many failed and why in plain words (timed out, engine unavailable, voice can't read the text), with one click to retry only those lines, open the engine's settings, or switch voice.
- **Resync shows what changes and renders only that:** before you apply edited text on a rendered chapter, the preview lists the lines that lose their voice (with the old character) and the lines that get a new render. Apply and render re-renders only those lines; the rest keep their audio. Apply saves without rendering.
- **Autosave waits for you to stop typing:** the chapter text saved on every key press after the first; it now saves once, 1.5 seconds after you pause, and when you leave the chapter.
- **New chapters can start blank:** Add Chapter has a Start blank button that opens the empty chapter in Write.
- **Chapters reopen on the mode you left them in:** Write is the default, and each chapter remembers its own last mode.
- **One voice picker everywhere:** the plain voice dropdowns on the Cast screen, the Narrator row and the temp character box are now a searchable list with this book's cast first and a play button on each voice.
- **Cast shows line and word counts:** every character, and the Narrator, shows how many lines and words it speaks across the book, and where its voice comes from.
- **Hear a voice in the Stage view:** each speaker in the Stage view has a play button for that voice's sample.

#### Front-end fixes

- **Removing a job from the queue hides it at once:** Undo brings it back, the removal still happens if you leave the page, and a refusal shows a red message and restores the row. Deleting a book or chapter works the same way, and its book totals leave it out while you can still undo.
- **Deleting a voice, a variant or a lexicon entry can be undone:** the row hides at once (a voice takes its variants with it, and an Unassigned group deletes all of its loose variants), Undo brings it back, and a refusal shows a red message and restores it. These no longer ask first. Deleting from Voice Lab takes you back to Voices straight away with the same Undo.
- **Messages stack:** up to three show at once, newest on top, so a second message no longer hides an Undo or an error.
- **Failed saves say so:** the Hugging Face token, voice sample uploads, tags and variant renames now show a red message and keep what was really saved.
- **Clear All** closes and tells you when nothing was removed. A cancelled job shows where it stopped, not a red error.
- **The queue recovers** if it fails to load the first time, instead of staying empty.
- **Exporting several voices** downloads them one after another.
- **Engines page:** an expanded official plugin shows a Website link.
- **Smaller fixes:** leaving a chapter stops playback, the microphone is released if you leave mid-prompt, a failed reload no longer blanks the book, and the app tour links point at real repositories.

#### Polish

- **Startup shows the shape of the app:** while Studio starts, the library outline appears with placeholder rows and a small note instead of a blank cover.
- **A first-run checklist:** an empty library shows three steps (pick a voice, add a manuscript, render your first chapter).
- **Reorder the queue with the keyboard:** focus a row and press Option+Up or Option+Down; the new position is announced.
- **Plainer resync dialog:** the preview now asks "Apply these changes?" with Apply and Cancel.

#### Integrations

- **Turn on the outside API from the Integrations page:** the external TTS API is off until you switch it on, and switching it on makes an access key for you (masked, with Show, Copy and Regenerate). An install that already had a key keeps it and stays on.

#### Plugins and the TTS Server

- **The Engines page explains when this computer is a poor fit for XTTS:** an Intel Mac or a PC with no NVIDIA graphics card now shows a short note at the top, and says cloud engines like ElevenLabs still work.
- **The plugin install prompt names the repo:** installing from GitHub now shows where the code comes from next to the Community or Official label.
- **Refresh no longer interrupts a render:** Refresh plugins now loads only newly added plugins and removes deleted ones. Engines that stay installed are left running.
- **Plugins that need a newer Studio are refused with a clear message:** the engine card names the version it needs and the version you have. Zip uploads are checked the same way before anything is unpacked, so a bad engine id or manifest is rejected up front.
- **Engine settings are safer:** settings save all-or-nothing, a damaged settings file is backed up before it is replaced, and files holding API keys are readable only by you.
- **Steadier TTS Server stop and start:** stopping Studio no longer risks leaving a stray voice server running.
- **Upgrade note:** engines installed with pip are no longer discovered. Reinstall them from the Engines page or as a folder plugin.
- **For plugin authors:** plugins install as folders only (pip entry points are gone), and the SDK ships a fake context so handlers can be tested without Studio.

### [Changed] - 2026-12-19

#### Chapter editor

- **A clearer workspace:** switch between Cast, Listen, Revise and Write from one toolbar, with your chapter in the center and tools on the right.
- **Cast voices on the page:** choose a voice and paint words, sentences or paragraphs. Add voices, stage directions and performance cues as you work.
- **Listen and revise in place:** follow playback in the text, add notes and session pins, adjust speed, and edit or split lines. Write mode offers a focused view and warns before unlocking a cast or rendered chapter.
- **Stage view:** read and cast chapters in BBC stage-play format with uppercase speaker names, non-default variation labels and parenthesized stage directions.

### [Changed] - 2026-12-18

#### Installing engines

- **The install dialog says where a plugin comes from:** an official engine installs the reviewed version; a pasted GitHub link is a community plugin that is not reviewed and installs the latest code.
- **Installed engines say so:** the Plugin Registry shows Installed for an engine you already have, instead of an Install button.

### [Fixed] - 2026-12-18

#### Creating an ElevenLabs voice

- **New voices appear right away:** a voice you create now shows in the list without a page refresh, and always keeps the engine you picked.
- **Pick the ElevenLabs voice when you create it:** for an engine with a voice list, New Voice and Add Variant show the voice picker in place of sample upload. A variant of that engine shows the picker directly, with no Samples or Build steps.
- **Empty engine is clear:** a profile with no engine shows "Choose an engine" in the Script panel instead of silently showing the first engine.

### [Changed] - 2026-12-17

#### Voxtral and ElevenLabs install from the Engines page

- **Voxtral and ElevenLabs are separate installs:** open Engines, find them in the Plugin Registry and press Install. Studio installs the exact version the project has checked.
- **Your voices and settings are kept:** a voice assigned to Voxtral or ElevenLabs, and the settings and key you saved for either, are not touched. Until you install the engine the voice says it is not installed and points you to the Engines page; once it is installed the voice works again.

### [Added] - 2026-12-17

#### ElevenLabs

- **ElevenLabs engine:** add an ElevenLabs API key on the Engines page and Studio can read chapters in ElevenLabs voices. Verify checks the key and shows how many characters your plan has left. The test line uses the first ready-made voice on your account, so no sample file is needed.
- **Plain ElevenLabs errors:** a wrong key, a used-up plan or too many requests at once now say so in plain words, with ElevenLabs' own message after it. Your key is never shown in a message.
- **Voice picker:** for an engine that offers a voice list, Voice Lab now shows a searchable list with a play button to hear each voice before you pick it. You can still paste a voice id.

### [Fixed] - 2026-12-17

#### Voxtral key hidden

- **Voxtral key hidden:** the Voxtral API key is now masked in settings, like other engine keys.

#### Voxtral error messages

- **Clear Voxtral errors:** when Mistral refuses a request because billing is not set up, the key is wrong, or the key is rate limited, verify and rendering now say so plainly instead of showing "HTTP 422".

### [Fixed] - 2026-12-17

#### Engines

- **Voxtral can be verified:** Voxtral now comes with a short sample voice, so pressing Verify works without any voice in your library.
- **Told when an engine needs verifying again:** if an engine you turned on lost its verification (it was updated, or its settings changed), a notice at the top of the app names it, says why, and has a Verify now button that runs the check right there.
- **Messages point to the Engines page:** when an engine is turned off, needs setup or needs verifying, the message now sends you to the Engines page instead of Settings.

### [Fixed] - 2026-12-15

#### Keeping your audio safe

- **Re-rendering a chapter:** your old audio stays until the new one is ready. If the new render fails or you cancel it, the old audio is still there and the chapter shows as done again on the next refresh.
- **Edited text:** audio for sentences you removed is now cleaned up even if the first attempt to delete it failed.
- **Leftover temporary files:** temporary audio files from API requests and voice previews are cleaned up after a week.
- **Rejected renders:** a chapter that is turned away when you queue it no longer leaves an empty entry in the queue.

#### Paused and queued chapters

- **One clear status:** A paused chapter now shows one clear status and no spinning icon. The sidebar says "1 queued" instead of "1 rendering" while nothing is running, and a chapter waiting for the voice server says "Waiting to start" in the queue.

### [Fixed] - 2026-12-15

#### Recovery after a restart and cancelling a render

- **Recovered chapters:** chapters that were rendering when Studio closed now rebuild correctly after a restart, including segment re-renders and chapters on the Voxtral voice. Some used to fail on restart with an internal error.
- **Cancelling at the wrong instant:** cancelling a render in the moment it was being queued no longer leaves a ghost render that runs anyway.
- **Cancelled renders stay cancelled:** a cancelled chapter no longer flips back to "rendering" in the queue and gets stuck there.
- **Cancelled chapters free the queue:** a chapter that is cancelled or fails while waiting no longer holds up the one behind it, and a render that hits an unexpected error gives its slot back.
- **Mixed voices:** cancelling a chapter that uses mixed voices now tells the voice server to stop right away.
- **Parallel renders:** a low render limit on one voice no longer holds back another voice that shares its slots.

### [Fixed] - 2026-12-15

#### Queue pause, reorder and long queues

- **Pause and resume:** pausing the queue now keeps the chapters that were waiting. Resume starts them again and they finish. They used to be dropped and never ran.
- **Reordering the queue:** moving a chapter up or down now changes which one renders next.
- **Long queues:** a long queue of waiting chapters no longer slows the rest of the app.

### [Fixed] - 2026-12-15

#### Voice server restarts, shutdown and plugin refresh

- **Restart voice server:** restarting the voice server from Settings now brings it back. It used to stop it and leave it off until you restarted Studio.
- **Closing the app:** closing Studio now stops the voice server too, and the voice workers it started exit with it.
- **Refreshing plugins:** a refresh is refused with a clear message while a render is in progress, and your loaded plugins stay as they were. A plugin that hangs while loading is skipped after two minutes instead of freezing startup.
- **Paused queue after a restart:** if the queue was paused when Studio closed, chapters that were mid-render stay parked until you resume. They no longer start on their own.

### [Changed] - 2026-12-14

#### Licence and credits

- **Apache License 2.0:** Audiobook Studio is open source under the Apache License 2.0. The terms are in `LICENSE.txt`, `NOTICE.txt` and `TRADEMARKS.md`. The Studio Narrator voice that comes with it is free to use (CC0 1.0); credit is appreciated, not required.
- **Credits in Settings > About:** a Credits card links the licence, reminds you that each voice engine has its own terms (check them before using its audio commercially), shows the Studio Narrator credit line with a Copy Credit button, and shows the maker credit.

#### Writes from other machines need LAN access turned on

- **LAN access:** when Studio is reached from another device on your network (a phone, another computer), every change (creating, editing, deleting, rendering) now needs **LAN Access** turned on under Settings > General > Network. Browsing still works without it, and the switch can only be turned on from the machine running Studio. On that machine nothing changes.

### [Changed] - 2026-12-14

#### Voice Lab icon prompt uses the new avatar style

- **Copy icon prompt:** the copied text is now the same style prompt used for the new avatar art (vector portrait, charcoal background, studio light from the upper left), with the voice's description on its `Character:` line. An untagged voice gets its name there, and the line reads `[CHARACTER_DESCRIPTION]` to fill in when the prompt is built with no voice.

### [Fixed] - 2026-12-09

#### Legacy cover route retirement, path validation, and initial job-history refresh

- **Migrated book covers:** migrated project covers are served from their project URL (`/projects/{project_id}/cover/{filename}`), and the retired `/out/covers/{filename}` route now returns 404 while preserving the shared source file on disk.
- **Audiobook deletion:** deleting an audiobook applies the same filename validation whether or not a project is specified, and removes only the selected `.m4b`, its `<filename>.description`, and its associated cover sidecars.
- **Saved backup validation:** saved-backup download, comment update, delete, and restore reject non-basename or invalid-extension filenames with 400 before lookup.
- **Plugin ZIP staging:** plugin ZIP preview and direct import reject Windows-qualified member names (drive letters, backslashes, NUL bytes) before writing staging files, and startup cleans up abandoned `.import_<32 hex>` scratch directories.
- **Job completion refreshes:** opening the app no longer fires a completion refresh for historical completed jobs in the first snapshot, while live completions and reconnect catch-up completions continue to refresh once per batch.

#### Safer upgrades, backups and deletes

- **Upgrading from version 1:** projects stored in the old flat folders are moved into the new layout when the app starts. The app begins serving once the move finishes, and the log shows how many projects need it. A file is only removed from the old place once the new copy is in place, and anything that could not be moved stays where it was. A chapter's recorded audio file is updated when it moves, so it still shows as rendered. A project whose settings file cannot be read is skipped instead of being treated as a version 1 project, and any file the move did not recognise stays where it was and is named in the log.
- **Backups:** a project with a title in Japanese, Russian, Greek or other non-Latin letters can now be downloaded as a backup. Large backups are written to disk instead of being held in memory, and two saves in the same second end as two separate backups.
- **Restore:** restoring a backup is refused while one of its chapters is rendering or cancelling. Each chapter is either fully restored (audio, timing and chapter state) or keeps what it had. If a restore stops part way, the error lists the chapters already restored and the one that failed.
- **Deleting:** deleting a project or chapter now stops its running render first.
- **Old settings and speed calibration:** your version 1 speed calibration is kept, render history from early 2.0 builds is imported once (the usual 180-day retention then applies), and jobs queued while that happens are kept.

#### Cancelling an audiobook assembly now stops it and cleans up

- **Before:** cancelling while an audiobook was being assembled did not stop the encoder, and a half-written audiobook file could be left behind.
- **Now:** cancelling stops the encoder and removes the unfinished audiobook and its temporary audio files. Sending a malformed chapter list to the assemble request now returns a clear error instead of quietly assembling every chapter.
- **Mixed voices:** a book whose chapters were made at different sample rates now comes out at the right speed and pitch. Before, some chapters played slowed down.
- **Titles:** book and chapter titles containing `=`, `;`, `#` or a line break keep their full text instead of being cut short.
- **Failed or stopped builds:** a build that fails or is stopped no longer leaves a half-finished audiobook in your library. A book appears only when it is complete.
- **After a restart:** a build that was running when the app stopped is marked as interrupted with a message saying you can start it again, and its leftover temporary files are cleaned up.
- **Failures say why:** when the audio tool printed an error with a plain reason (for example "Invalid data found when processing input"), the failed message now includes that reason. File and folder names are never included.

#### Studio now refuses requests that did not come from its own pages

- **Before:** a web page open in another browser tab could send changes to Studio running on your computer, such as installing a plugin or deleting a project.
- **Now:** Studio refuses a change that a browser says came from a different site, and refuses requests addressed to a name that is not this computer. Opening Studio by `localhost`, a name ending in `.localhost`, an IP address, or this computer's own name (its short name, its `.local` name or its full name) still works. For any other name (a router DNS name, for example), the browser shows a page that names the refused host and the setting to change: add the name to the `allowed_hosts` list in your settings (a list of plain host names, saved with `POST /api/settings`; there is no button for it yet), or start Studio with `AUDIOBOOK_STUDIO_ALLOWED_HOSTS` set to a comma-separated list. The plugin engine server and the live-update connection apply the same checks.
- Voice bundle import now checks the upload size, file names and version before it writes anything, and copies large files in pieces, and the Plugin Registry list is empty until official plugin repositories are published.

#### Moving to the next chapter from the Cast tool no longer carries edits across

- **Before:** renaming a chapter and then using Next or Previous in the Cast tool could rename the next chapter to the same title, and the chapter header kept showing the old chapter.
- **Now:** the next chapter opens with its own title and text, and the header and its arrows follow along.

### [Fixed] - 2026-12-08

#### Render errors no longer show file paths or engine text

- **Before:** a render that failed because a voice sample had been deleted could show the sample's full file path (including your username) in the job message.
- **Now:** you see a short fixed sentence ("The voice sample for this request could not be found.") and a short reference code. Any other failed render or task shows "The task failed unexpectedly." with a reference code instead of raw error text. The full details stay in the app's log under the same code.

### [Added] - 2026-12-08

#### You can put Parallel Segment Rendering back to automatic

- **Before:** once you picked a number for Parallel Segment Rendering, there was no way back to letting Studio choose.
- **Now:** a "Use automatic" button sits beside the number whenever you have saved one. Press it and Studio picks the number from your computer's free memory again. While it is automatic, the page says so.
- If the automatic number would be more than your computer can handle right now, Studio says why and keeps your saved number.
- If Studio cannot check free memory, every engine is held to one at a time for now, and the memory note only appears when one at a time is the limit.
- Backend contract: `design-docs/specs/queue-jobs.md` 1.18.0 (section 7.3d).

#### New wiki page on themes and narrow screens, and a Mixed Generation entry

- **Theming and Responsive Layout** explains the three theme choices (System, Light, Dark), where to set them, and what changes on a narrow screen. It is linked from Settings and the Home page.
- **Concepts** now has a short Mixed Generation entry that points to Queue and Jobs.

### [Fixed] - 2026-12-09

#### Install and launch fixes

- **CPU and CUDA installs:** the launcher now adds the PyTorch package index next to PyPI instead of replacing it, so `coqui-tts` and the other voice packages resolve.
- **A failed voice-engine setup no longer blocks the app:** `run.sh` and `run.ps1` print a warning and start Studio, and an existing XTTS install keeps running on the packages it already has while the update is retried on the next launch. A fresh install shows as needing setup. `--setup-only` still stops with an error.
- **Auto-reload is off by default:** add `--reload` (or `-Reload` on Windows, or set `AUDIOBOOK_STUDIO_RELOAD=1`) to turn it on.
- **Voice engine packages are capped** at the versions tested together, and the XTTS plugin now also reads `TTS_ENV_DIR` to find its environment.

### [Changed] - 2026-10-06

#### The public demo is now just the app tour

- **Before:** the online demo opened on a menu of five demo screens, and the app tour had a playback bar at the bottom that did nothing useful. Clicking Home in the tour left the open book showing in the left menu.
- **Now:** the online demo opens straight into the app tour, with no playback bar. Home takes you back to the start with the plain left menu, and Library shows your books again. The demo also loads correctly from any web address, including inside another site's page.

### [Fixed] - 2026-10-04

#### Edited text keeps its audio if the save fails

- Audio for lines you removed is now deleted only after the chapter edit is saved. If the save fails, the chapter keeps the audio it had instead of pointing at files that are gone.

#### Cancelling a render no longer leaves a red "Failed" card

- **Before:** cancelling a chapter render, or removing it from the queue, could leave a card reading "Failed" (sometimes titled "Unavailable Synthesis") even though you had stopped it on purpose.
- **Now:** a chapter render you cancel shows as "Cancelled" while it is still in the queue, and one you remove goes away without a red card.

### [Changed] - 2026-10-04

#### A paused queue now says "Waiting to start"

- **Before:** a job submitted while the queue was paused showed as "Queued", with no hint that the queue was paused.
- **Now:** that job reads "Waiting to start". This means the queue is paused. It shows no time estimate and no progress.

### [Fixed] - 2026-10-03

#### Clearer voice server errors and quieter output

- **Failures say what kind:** when the voice server cannot make a line, it now says whether the engine was unavailable, the request was invalid, it timed out or the voice failed, with a reference code you can find in the log. File paths never appear in the message.
- **Quieter terminal:** checking an audio file's length no longer prints bare numbers to the server output.

### [Changed] - 2026-10-03

#### Studio now refuses a parallel-rendering setting your computer can't handle

- **Before:** you could set Parallel Segment Rendering (or an engine's Concurrent Renders) as high as the engine allowed. On a computer without enough free memory, too many at once could freeze the whole machine.
- **Now:** Studio works out two numbers from the memory that is free when you save: a comfortable number, and a most it can go to (where no free memory would be left). The Settings page and each engine card show both up front. On a new install, until you choose a number, Studio starts at the comfortable number, or 2, whichever is lower; a number saved on an earlier version stays as it was.
- You can go above the comfortable number, up to the most. The page then shows a calm note that this uses memory Studio normally keeps free, so your computer may feel slow while rendering.
- Above the most, Studio does not save the number, says why, and puts the setting back to its last saved value. One at a time is always allowed.
- If Studio cannot check free memory, it will not let you raise the number above 1 for now.
- Studio checks when you save. It does not check again while a render is running.
- Lowering a number, or saving any other setting, is never blocked. A number you saved earlier is left exactly as it is.
- Backend contract: `design-docs/specs/queue-jobs.md` 1.15.0 (section 7.3d), `design-docs/specs/security.md` 1.4.6.

### [Added] - 2026-10-03

#### Rolling server log file

- Studio now keeps a rolling log at `logs/studio.log` (up to about 30 MB, oldest trimmed automatically), so a crash or freeze leaves something to look at after the terminal closes. Passwords and API keys are masked. Spec: `design-docs/specs/system-architecture.md` 1.8.0.

### [Changed] - 2026-09-03

#### Chapter progress

- **Progress follows the amount of text:** a chapter's progress is now weighted by how much text each part holds, so a chapter with one long passage and a few short ones no longer jumps ahead early. A render resumed after a restart shows what is already done instead of starting at 0%.
- **Stored lines are grouped into render blocks:** on upgrade, Studio reorganizes each chapter's stored lines once to match how they are rendered. A backup of the database is made first.
- **"Preparing" means nothing has started yet:** a batch with some lines already rendered no longer says Preparing, and it no longer counts as rendering when nothing is running.

### [Fixed] - 2026-09-02

#### Interrupted chapter renders after a restart

- Studio now remembers which book and chapter an interrupted render belongs to, so after a restart it is rebuilt as a chapter render instead of failing straight away.

### [Security] - 2026-09-01

#### Dependency updates and settings checks

- **Web dependencies updated:** React Router and several other packages were updated to close 18 known security alerts.
- **Engine render limits accept only known engines:** saving a per-engine render limit now refuses a name that is not an installed engine, instead of saving a setting that would never apply.

### [Fixed] - 2026-08-31

#### Database upgrades

- **The backup holds your latest changes:** the copy Studio saves before an upgrade now includes changes made just before it, and a backup cut short is never left looking complete.
- **Upgrades before recovery:** upgrades finish before any interrupted render is picked up again.

### [Added] - 2026-08-28

#### Safer database upgrades

- **A backup first:** before Studio changes the database layout on startup, it saves a copy next to the database.
- **Stops instead of half-upgrading:** if an upgrade step fails, Studio undoes that step and stops, rather than starting on a half-changed database.

### [Fixed] - 2026-08-28

#### Recovering renders after a restart

- A voice render that was running when Studio closed now resumes after a restart instead of failing with "engine_id is required". If resuming does fail, the job shows as failed instead of staying stuck with no message.

### [Fixed] - 2026-08-26

#### Render limits and progress

- **Parallel Segment Rendering limits whole chapters too:** queued chapters no longer all start at once. At most the number you set render together, and the rest show as queued.
- **XTTS shows its Concurrent Renders setting:** the XTTS engine card now shows the per-engine render limit, and it no longer says a change needs a restart (changes apply right away).
- **The progress count matches the real work:** the "N of M" count in the queue now counts the batches Studio actually renders (lines by the same speaker are rendered together), not single sentences. A failed line no longer adds to the progress bar.

#### Security

- **Book names stay inside the book's folder:** a project name can no longer place the finished audiobook, or the files it reads, outside the project's own folder.
- **Size limits on plugin uploads:** plugin uploads are now size-limited, including archives that misreport their own size.
- **No file paths in voice icon errors:** a failed voice icon save no longer shows the file path.

### [Fixed] - 2026-08-24

#### Queue

- **The queue no longer jams after a setting change during a render:** changing how renders share the voice engine while a chapter was rendering could leave a render slot taken for good. Enough of these and no new render would start until Studio restarted.

### [Fixed] - 2026-07-19

#### Resync preview

- **No false warning on resync:** the preview no longer says a save will lose voice assignments when nothing would be lost.

### [Fixed] - 2026-07-17

#### XTTS and the external API

- **XTTS is no longer stuck on "needs setup":** Studio now checks the XTTS environment that `run.sh` sets up, so XTTS renders work once setup has finished. The setup message tells you to run `./run.sh` (or `./run.ps1` on Windows) instead of pointing at an Install Deps button.
- **External API requests find their voice:** a request to the external TTS API that names a voice profile now uses that voice's sample.

### [Added] - 2026-07-17

#### Voice recording guide

- **A passage written for your voice:** the recording guide builds a read-aloud passage from the class, tone, timbre, pace and age you pick, instead of one fixed paragraph for every voice.
- **103 characters to start from:** the character list grew from 39 to 103, with 64 new characters across eight genres. When you have picks selected, the best matches show first and the rest stay below.
- **Square portrait prompt:** the copied image prompt asks for a square head-and-shoulders portrait shaped by your picks.

#### Read-along reader for the Book tab ("player-piano" sync)

- The **Book tab** now has a read-along reading view: open it from a chapter's Book workspace or at its own URL (`/book/:bookId/chapter/:chapterId/reader`). While the chapter plays, the currently-spoken passage fades into view and the reader advances automatically — no manual scrolling. Clicking a passage seeks playback to that point, and playback seeking (including scrubbing the waveform) moves the reader to match. It escalates from an embedded card to an expanded view to full OS fullscreen.
- This uses a new per-chapter **timing sidecar**, written automatically whenever a chapter finishes rendering, that records the exact `[start, end)` time of each rendered passage in the final audio — measured from the actual rendered audio, never estimated. Chapters rendered before this feature (or a chapter whose timing failed to generate) show a clear "sync unavailable" message instead of a guess; re-rendering the chapter regenerates the timing for free.
- **Backups now restore chapter audio and its timing.** A new restore action can recover a chapter's rendered audio and its read-along timing straight from a saved backup — even for backups that didn't include the underlying per-segment audio files, so a chapter you restore is immediately read-along-ready.
- Backend contract: `design-docs/specs/data-model.md` 1.12.0 (timing sidecar schema, `/timing` route, backup `bundle_version` + restore).

### [Changed] - 2026-07-17

#### Chapter status orb

- **Loading a voice looks different from rendering:** while the voice model loads, a chapter's status orb shows a calm pulse and "Preparing… loading voice model" instead of the spinner. The ring showing finished segments stays visible during a render.

#### Word-boundary snapping for sub-sentence speaker assignment

- **A drag-selected sub-sentence range now snaps to whole-word boundaries** before it is assigned a speaker, so a selection that starts or ends mid-word no longer splits a word in half. The selection only ever grows outward to the enclosing word(s); trailing punctuation with no space (e.g. `Marcus,`) stays attached to its word.
- Enforced in **two layers**: the Book-mode script view snaps the selection for an accurate popover preview/posted range, and the backend (`_apply_range_assignment`) snaps **independently and authoritatively** before splitting — so the guarantee holds even for a non-UI caller of `PUT /chapters/{id}/script-view/assignments`. Lossless; the whole-span (non-range) assignment path is unchanged.
- Known remaining gaps (unbuilt, as scoped at the time): sub-sentence spans do not survive a source-text resync, and the `showSafeText` rendering path can post slightly misaligned offsets (backend re-snapping keeps splits word-aligned regardless).

### [Changed] - 2026-07-16

#### Repo-ready plugin folders: real `studio_plugin_sdk` package + standalone-liftable engines

- **SDK dependency inversion.** `studio_plugin_sdk/` is now a real top-level package (`SDK_VERSION = "1.0"`, typed); `app/engines/voice/sdk.py`, `app/engines/voice/base.py` (StudioTTSEngine), and `app/studio_plugin_sdk/*` are thin re-export shims, and the loader's `sys.modules` alias hack is gone. Exactly one module object exists per SDK class. Zero behavior change to synthesis, queueing, or engine loading.
- **`tts_engines/tts_xtts` and `tts_engines/tts_voxtral` are liftable as-is** into standalone GitHub repos: each carries its own LICENSE, `.gitignore`, `pyproject.toml`, standalone README, a validated `distribution` block in `manifest.json`, and a plugin-local test suite runnable outside the monorepo. Import-cleanliness gates enforce the boundary (no `app.*` in engine code; function-body host imports only in `plugin/studio/`).
- **Install/trust flow pinned by tests.** New offline E2E tests (local git fixtures, no network) cover the paste-a-GitHub-URL install path end to end: preview/confirm/cancel staging, symlink and manifest rejection, strict URL validation (`https://github.com/<owner>/<repo>` only), and the registry-membership trust model. Spec: `install-distribution.md` 1.3.0.
- **`tts_mixed` documented as the built-in exception** (in-tree only, may import Studio internals, cannot be uninstalled — the API returns 403). Spec: `engines-and-plugins.md` 1.2.0; plugin manifest contract: `plugin-contract.md` 1.7.0.
- The legacy GitHub-distribution plan doc is now formally marked SUPERSEDED by the standalone plugin repos plan.

### [Changed] - 2026-07-16

#### Backend namespace rename: `plugins/` → `tts_engines/`

- The engine-plugin directory has been renamed repo-wide from `plugins/` to `tts_engines/` (`tts_engines/tts_xtts`, `tts_engines/tts_voxtral`, `tts_engines/tts_mixed`). This is a pure rename with no behavior change: every importer, `PLUGINS_DIR`'s default path, `conftest.py`, `pytest.ini` test collection, the TTS Server's plugin discovery root, and manifest-path assumptions were updated in the same change. See `design-docs/specs/code-organization.md` 1.4.0.
- `plugins/` (the old name) is now reserved for future app-behavior (non-engine) extensions, distinct from TTS engine bundles.
- HTTP routes under `/plugins/*` (refresh/import/preview/confirm/staging) on the TTS Server sub-app are unaffected — those are API paths, not filesystem paths, and were deliberately left unchanged.
- If you have local scripts, notebooks, or a forked plugin that imports `plugins.tts_xtts...` or similar, update the import to `tts_engines.tts_xtts...` and update any `plugins/tts_xtts/requirements.txt`-style paths to `tts_engines/tts_xtts/requirements.txt`.

### [Cleanup] - 2026-07-16

#### Simplification close-out: plugin loader split, dead-code removal

- **`app/tts_server/plugin_loader.py` split.** Manifest parsing/validation moved into a new `app/tts_server/plugin_manifest.py` (998 → 738 lines in the original file); plugin instantiation and the registry stay put. Behavior-preserving — see `design-docs/specs/code-organization.md` 1.3.0. (Adversarial review caught and fixed a latent circular-import ordering issue introduced by the split before it shipped.)
- **`to_bridge_request` divergence documented.** The per-task-type request builders in `api_synthesis.py`/`synthesis.py`/`segment_synthesis.py`, and the xtts short-circuit in `orchestrator_helpers.py`, now carry comments explaining why they differ instead of looking like unintentional duplication. No behavior change.
- **Dead `app/infra/{subprocess,cache,events,db}` stub packages removed** — all bodies raised `NotImplementedError` with zero live callers. Stale comment references in the xtts/Voxtral `app_adapter.py` files cleaned up alongside.
- **A second dead CSS selector removed** (`.action-menu-item:focus-visible`, `theme/utilities.css`), confirmed zero usages.
- **`GhostButton`'s JS hover state was attempted for removal, then reverted** — its inline `style` prop sets `border`/`color`/`background` on every render, which overrides CSS pseudo-classes, so relying on `.btn-ghost:hover` alone silently killed hover feedback. Caught in adversarial review before merge; `GhostButton` is unchanged. A real fix (moving `isActive`'s styling to a CSS class) is tracked separately in U9, out of scope for this cleanup.
### [Added] - 2026-07-16

#### Chapter sample video export

- The per-chapter **"Export Video Sample"** action now produces a real, shareable **MP4** instead of just streaming the raw audio. It pairs the chapter's rendered audio with the **book cover** (the Studio logo stands in when a project has no cover) on a letterboxed dark canvas, and downloads the file for you to post or send. Everything renders **locally** via ffmpeg — nothing is uploaded anywhere.
- Length is capped (default 30s, max 2 min) and the frame is available as square (1080×1080) or portrait (1080×1920). If ffmpeg isn't installed, the app now says so clearly instead of failing silently.
- New endpoint `POST /api/chapters/{id}/export-video`; contract in `design-docs/specs/video-sample.md` 1.0.0. Waveform-based clip selection and per-export orientation/length controls are planned follow-ups.
### [Fixed] - 2026-07-16

#### External TTS Gateway API — queued-download flow and input hardening

- **Downloading a queued job's audio now works.** For text ≥ 500 characters the external TTS API (`/api/v1/tts`) enqueues a job and returns a `job_id`; the poll (`GET /jobs/{id}`) and audio (`GET /jobs/{id}/audio`) endpoints previously checked for a job status of `"completed"` that never exists (terminal success is `"done"`) and read a non-existent field for the file path, so a finished job never produced a download link and the audio endpoint always errored. Both endpoints are fixed and covered by tests.
- **`/preview` is always inline again.** A 500-character preview was being queued instead of returned inline (off-by-one against the inline threshold); it now correctly rejects text of 500+ characters.
- **Input hardening.** `text` is now length-bounded (1–100,000 chars → `422` otherwise), job-status messages are sanitized so engine errors can't leak internal paths, and the API output paths use the repository's standard containment barrier.
- **New example.** A self-contained proof-of-concept client (Python + a browser page) lives at `examples/tts-gateway-poc/`, demonstrating the full discover → submit → poll → download loop.
- Known follow-ups: end-to-end XTTS synthesis through the gateway is currently blocked by two separate core-synthesis bugs (engine readiness gating and voice wiring), tracked separately.
### [Changed] - 2026-07-16

#### Interactive demo reconciled to the shipping app (North Star demo parity)

- The interactive demo (the "Full app tour" stage, served at `/demo`) was walked screen-by-screen against the production app and updated so it honestly resembles the shipped UI — so it can be used in the user guide and promotional material without misleading anyone. Highlights: the Library now uses the real Project-worded copy and time-based greeting; the Book pipeline gained the **Lexicon** stage and real cover art; **Voices**, **Engines**, **Activity** (stats rail), and **Integrations** (narrowed to the `/api/v1/tts/*` public gateway) now match their shipped counterparts; and stale labels/icons were corrected throughout.
- Aspirational North Star surfaces that aren't in the shipping app yet (the rail's inline chapter tree, the Voice Lab phase stepper, the Integrations request builder / key rotation / LAN toggle) are **kept but badged "Concept"**, so the demo can still show the direction of travel without pretending it ships today.
- The static demo bundle (`docs/demo/`) was rebuilt from this source.

### [Security] - 2026-07-16

#### Coordinated code review — security hardening (cleanup Tier 0)

- **Remote code execution via voice bundles closed.** Imported voice bundles carry a `latent.pth` file that the XTTS engine loaded with `torch.load(..., weights_only=False)` — which unpickles arbitrary objects and would execute attacker code the first time an imported voice was synthesized. All four latent-load sites now use `weights_only=True` (XTTS latents are plain tensor dicts, so legitimate bundles are unaffected). A regression test crafts a malicious pickle and proves it can no longer execute. A `safetensors` migration is tracked as a follow-up.
- **Management API no longer exposed to the LAN by default.** The app can bind `0.0.0.0`, but the dangerous *mutating* management endpoints — voice-bundle import (the RCE vector above), HuggingFace import, settings writes, and the entire engine-plugin management surface (`/api/engines/*` — importing/installing a plugin executes plugin code in the TTS server) — are now rejected (403) for non-loopback clients unless you enable **LAN access** in Settings (`lan_binding_enabled`). Reads and the UI stay reachable from other machines, so browsing is unaffected; only the admin/write operations require the opt-in. Bind host and socket behavior are unchanged.
- **External TTS API `voice_ref` hardened.** `/api/v1/tts` now validates a path-style `voice_ref` through the realpath-resolving `safe_join` barrier (the previous lexical check missed symlink escape) and rejects caller-supplied `.pth` references (defense-in-depth for the deserialization fix above).
- See `design-docs/specs/security.md` 1.3.0 (S13/S14/S15).

### [Fixed] - 2026-07-16

#### Coordinated code review — correctness & resource fixes (cleanup Tier 1)

- **Scheduler recovery is now deterministic across restarts.** The recoverable-status set was an unordered `set`, so which interrupted job resumed for a chapter (running vs. queued vs. waiting) depended on Python's per-process hash seed; it's now an ordered tuple that reliably prefers the most-active row.
- **Parallel-render progress no longer risks a wrong per-segment character count.** `_segment_char_count` now snapshots the children list under its lock instead of iterating the live list, matching the class's existing lock discipline (`tts_parallel_cap > 1`).
- **Two unbounded memory leaks fixed:** the TTS-API rate limiter never evicted client-IP buckets (now drops empty buckets and sweeps silent IPs), and the frontend per-segment progress map grew for the whole session (now capped at 300 with oldest-first eviction that preserves just-completed entries).
- **A wedged `ffmpeg` conversion can no longer hang a worker forever** — the Voxtral cloud-synthesis audio conversion and the `audio_ops` helper now time out after 300 s and surface a clear error.
- **Smaller fixes:** a stale-closure `onQueueUpdate` callback in `useJobs`; a `PredictiveProgressBar` progress-floor cache entry that leaked on unmount and could disturb other live bars; DB-layer broadcast-failure warnings now go through the logger instead of `print()`; and new SQLite indexes (including a composite `processing_queue(chapter_id, status)` and `render_performance_samples(job_id)`) that remove full-table scans on the queue/history and chapter-open paths at large-catalog scale.

### [Added] - 2026-07-15

#### Voice-variant version history and A/B playback

- Rebuilding a voice variant (**Build** in the Voice Lab) used to overwrite its sample set and speaker profile in place with no way back. It now keeps a `versions/` history per variant: a snapshot is taken right before the old data is replaced, and another right after the new build finishes.
- A new **A/B playback panel** in the Voice Lab lets you audition an older version against the current one before deciding whether to keep it.
- A one-click **Promote** action restores an older version to active without re-running synthesis — it's a fast file copy, not a rebuild.
- History starts from the first rebuild after this shipped; earlier builds have no snapshot to restore from.

### [Changed] - 2026-07-15

#### Voice variant tagging and catalog redesign

- Variants now carry their own **performance tags** (tone/pace descriptors like "breathless" or "slow-burn"), separate from the voice-level Class/Gender/Age/Tone/Timbre taxonomy — with an autocomplete input and a filter bar in the Voice Lab.
- The old stacked full-card variant list is replaced by a compact **switcher**: a tab strip for a few variants, or a filterable rail once a voice has many, sharing one detail editor below it.
- Each voice can now mark one variant as its **default** with a star — previously there was no way to flag a preferred variant at all.
- The catalog card's "Set as App Default" action was relabeled for clarity and a related bug was fixed; secondary variant actions were consolidated into a single overflow menu.
- Spec: `design-docs/specs/voice-bundles.md` bumped to 1.12.0 to cover both this and the version-history work above.

### [Added] - 2026-07-11

#### Series suggestions when creating or editing a project

- The project create/edit form's Series field now suggests existing series names as you type, with a next-number hint for the position field, so a book that continues an existing series doesn't need its name retyped from scratch.

### [Changed] - 2026-07-11

#### Waveform tape appears instantly on freshly rendered long chapters

- The waveform "peaks sidecar" (used by the expandable tape for chapters longer than the 600 s browser-decode cap) is now generated **proactively when a chapter finishes rendering**, instead of only lazily on the first waveform request. Long chapters now show their tape immediately on first open with no decode-latency stutter. The generation hook is best-effort and non-blocking — it never delays or fails a render — and runs at the orchestrator's single engine-agnostic completion point, so it covers every engine (XTTS and the local mixed path) without special-casing. The lazy on-request path is retained as the fallback for the existing back-catalog (this change does not backfill already-rendered chapters). See `design-docs/specs/audio-player.md` 1.6.8.

#### North Star Screen Parity (13 tasks)

- **Welcome page:** CTA row moved up next to the hero, matching the north-star demo instead of sitting below two unrelated sections.
- **Library:** new "All Books" section header with Recent/A–Z/In Progress quick-filter chips and a grid cover-size slider; grid cards regained an "Open" action plus a hover-reveal play button (plays the assembled audiobook directly when one exists, never a bait-and-switch redirect to Publish); a per-project status pill (Drafting/Casting/Rendered) computed via one new no-schema-change aggregate query; a new "Continue" section surfacing up to 2 most-recently-active in-progress projects with a real (non-fabricated) rendered-fraction progress bar — no ETA, since none exists at book grain without an active render job; a new library-wide bookmarks panel (every bookmark across every book); removed a genuinely unreachable duplicate empty-state code path.
- **Chapter Workspace:** the chapter-switcher dropdown now shows each chapter's status orb.
- **Backups tab:** now fully functional — the working `ProjectBackupsPanel` wiring was relocated here from the Publish tab (which is now assembly-only); project scoping verified identical before/after.
- **Contents tab simplified to a pure chapter board:** removed the inline `ChapterTextPanel` full-text editor (`ContentsStage.tsx`), matching the north-star demo's slimmer chapter-board design (North Star Screen Parity task 010). The per-chapter Write mode in the Chapter Workspace (Director's Console) already provides identical full-text editing via the same `ChapterTextPanel` component (`variant="immediate"`) — no editing capability was lost. Also removed the Contents tab's "Focus" toggle (it only mattered for hiding the table beside the now-removed editor), and added a book-scoped bookmarks panel (every bookmark across every chapter in this book) — the demo's own `GlobalBookmarkPanel` turned out to be genuinely cross-book on direct code inspection, so both a book-scoped panel (here) and the separate library-wide panel (above) were built to cover both scopes.
- **Chapter Workspace bookmarks dropdown:** fixed — it was rendering as an unstyled white box with no dark-mode background (a bespoke, forgotten implementation). Now reuses the same shared, themed `BookmarkList` component as the Contents-tab and library-wide bookmark panels above; also now marks bookmarks that belong to a different book so two identically-titled chapters aren't ambiguous.
- **Plugin SDK contract (Stage 3 closeout):** fixed the last real `app.*` import residue — `plugins/tts_xtts` and `plugins/tts_voxtral`'s `app_adapter.py` files carried 11 module-level imports that had slipped past the original acceptance tests (those files were never in the tests' target list). `studio_plugin_sdk` gained 5 new exports (`BaseVoiceEngine`, `EngineHealthModel`, `EngineManifestModel`, `EngineExecutionError`, `EngineRequestError`) so both files no longer reach into `app.*` directly; a previously-unguarded context call in `tts_xtts`'s adapter now raises this adapter's own `EngineExecutionError` instead of an unclassified exception on failure. See `design-docs/specs/plugin-contract.md` 1.5.0.

### [Fixed] - 2026-07-11

#### Waveform tape visual & UX polish

- **Zoom controls:** the +/- buttons now show proper magnifying-glass icons (were blank gray boxes); all zoom presets `[3,5,8,15,30,60,120]s` are reachable (the resolution cap previously stranded most of the slider), and the buttons zoom in the correct direction reliably.
- **Waveform resolution:** peaks sidecar density raised 8→60 samples/sec, and the detail canvas + minimap now scale their rendered bar count to the zoom window's pixel width instead of a fixed 180 — so wide zoom levels look detailed instead of blocky. No fabricated detail (still max-abs-per-bucket, nearest real sample per bar). Cached low-density sidecars auto-regenerate (sidecar version 1→2).
- **Minimap playhead** recolored to a muted gray so it's distinct from the two blue zoom-window selection edges.
- **Smooth playhead:** paged/stationary mode now animates the playhead at 60fps like moving mode (was stepping at the browser's ~4Hz `timeupdate` cadence).
- **Session-persistent view:** zoom level, motion mode, and tape open/closed state now carry over when you play a different track within a session.
- **Play no longer flickers the tape:** fixed an effect that reloaded the `<audio>` element on every Play/Pause click.
- **Docked player bar:** the player bar now occupies its own space at the bottom and pushes page content up instead of overlaying and covering it.
- Specs `audio-player.md` (→1.6.7) and `data-model.md` (→1.10.1) updated.

### [Added] - 2026-07-10

#### Director's Console: Cast, Booth, Revise, and Write replace the Studio/Review toggle

- The Chapter Workspace's old ad-hoc **Studio | Review** toggle is gone. In its place is the **Director's Console** — a persistent left-rail with four tools: **Cast** (paint voice assignments onto text, same workflow as before, relocated), **Booth** (karaoke-style follow-along listening and flagging, also carried over), **Revise** (new — edit a paragraph's text in place without leaving the console), and **Write** (new — a full chapter source editor for larger text changes).
- Playback state now persists across switching tools, so moving from Booth to Cast mid-listen doesn't reset your position.
- The old `Studio`/`Review` stage code was removed once every tool was confirmed working with no regressions.
- The richer version of Cast's tool catalog (brush sizing, stage-direction and performance-cue markup) is intentionally not part of this pass — see the Studio 2.0 roadmap for what's still coming.

#### Chapter tabs: small Contents, Cast, and Lexicon fixes

- Contents actions (create, import, export) now show a toast instead of failing silently.
- The Contents chapter-status pill now reflects Stale and Error states, matching the chapter's actual status orb — and a chapter marked Stale or Error is correctly excluded from Publish/Assembly even if it has a prior valid render.
- Cast tab changes that fail now toast and revert instead of leaving the UI in a stuck state; a chapter-scoped temporary character can now be "Promoted" to a full cast member.
- Creating a chapter with a whitespace-only title is now rejected. The Lexicon no longer accepts duplicate words or silently ignores an empty submission.

### [Added] - 2026-07-10

#### Audio player completion: waveform tape live, segment block navigation fixed, peaks sidecar

- The global player bar now renders the expandable scrubbing "tape" (paged/moving motion, zoom presets, minimap, `m:ss` ruler) for chapters and segments under a 600s duration cap, via the far-right waveform toggle.
- Fixed a real navigation bug: pressing the global player's Next button mid-way through a multi-segment audio block previously reloaded the same clip instead of advancing; Prev/Next now navigate correctly between distinct rendered blocks, with a "restart current block, then go back" convention on repeated Prev presses.
- Long chapters (over the 600s cap) can now render the tape too, fed by a peaks sidecar computed lazily on the server the first time it's requested (and cached), instead of requiring a full in-browser audio decode.
- `audio-player.md` (1.6.2) and `data-model.md` (1.10.0) updated to document the shipped tape/peaks-sidecar mechanism.

### [Added] - 2026-07-10

#### Passive "Block N of M" label in the global player bar during segment playback

- Segment-scope playback (Cast tool, chapter editor) now surfaces a passive `"Block N of M"` subtitle in the global `PlayerBar` while a block plays, using the block-leader queue index/length the block-queue navigation fix already tracks. `PlayerBar.tsx` required zero changes — it already renders `subtitle` generically.
- `audio-player.md` bumped to `spec_version: 1.6.1` to document the closed gap.

### [Added] - 2026-07-09

#### Book tab front door: description field and Continue Listening

- Projects can now have a **description**, editable from the Book tab — Publish's sidebar is now a slim, read-only identity strip, with the Book tab as the one place to edit a project's identity fields.
- A new **Continue Listening** card picks up playback of the book you were last listening to, wired into the same global player used everywhere else.
- The Book tab's hero layout was reworked to promote the primary call-to-action and give the new description room, demoting secondary metadata.

### [Fix] - 2026-07-08

#### Library project usability: series position storage and invalid-update handling

- Projects now persist an optional `series_position` field in the durable SQLite schema, and the library/project edit flows round-trip it for sorting and display.
- Project update requests now treat an invalid `series_position` value as a structured 400 response instead of allowing a backend `ValueError` to escape as a 500.

#### Book import dropzones now reuse drag-state highlight behavior

- The manuscript and contents import dropzones now visually highlight during file drag-over, matching the reusable sample-upload drag/drop pattern.
- The contents import bar now sits above the publish CTA, and the drop target exposes a compact mode so the bar can stay narrow instead of expanding into a large card.
- The shared drag/drop state lives in `useDragDropHighlight`, so the book import dropzones and voice sample uploads now share the same drag-depth handling and reset behavior.

### [Cleanup] - 2026-07-04

#### Backlog sweep: dead code, plugin-staging split, timing dedup, test-infra fixes

Fusion-reasoning-triaged cleanup pass over the remaining `simplification/` and logic-audit (doc 09)
backlog. Ten independent items landed, each its own commit, full backend suite green throughout
(2221 passed, 3 skipped, unchanged from the pre-sweep baseline) and frontend suite green (1712
passed, same 2 pre-existing unrelated failures confirmed present before this work started):

- **Dead code removed:** `useSegmentProgressLifecycle.ts` hook (zero importers); a duplicate
  `wav_to_mp3` wrapper in both the xtts and voxtral plugin adapters; dead `REPORT_DIR`/`UPLOAD_DIR`
  import + a dead `tts_generate_stub` function in `app/api/web.py`; a dead dual-mode
  `isinstance(dict)` job-access fallback and an orphaned `_should_emit()` shim in
  `app/orchestration/progress/service.py` (both confirmed dead — `get_jobs()` always returns `Job`
  dataclasses now); dead frontend route-stub infrastructure (`app/routes/index.tsx` and its
  null-stub `createX()` exports across several page-route files — found and preserved a live
  `VoiceModulesPanel` export that shared a file with one of the dead stubs).
- **Voxtral plugin refactor:** extracted a shared `_run_voxtral_generate` helper from
  `synthesize()`/`preview()`'s duplicated reference-audio-staging + cleanup-on-error logic,
  preserving every genuine behavioral difference between the two callers via parameters.
- **`app/tts_server/server.py` split (1351→914 lines):** moved the plugin import/staging pipeline
  (zip upload, GitHub-repo preview, confirm/cancel, path containment, symlink rejection) to a new
  `app/tts_server/plugin_staging.py` (493 lines) verbatim — every containment/security check
  preserved exactly, route decorators stay in `server.py` as thin wrappers per its "sole HTTP
  boundary" docstring.
- **Segment-timing math deduped:** `server.py`'s `/synthesize` response and
  `orchestrator_helpers.py`'s render-stats recorder each independently computed the same
  duration/overhead formulas from raw timestamps. Extracted the shared math to
  `app/utils/render_timing.py` (kept outside both `app.tts_server` and `app.orchestration` to
  respect the two-process boundary); the recorder now prefers the server's precomputed values when
  present. A real, pre-existing `model_load_seconds` None-vs-0.0 default divergence between the two
  call sites was found and deliberately preserved, not silently unified.
- **Test-infra:** added real behavioral coverage for the `ETA_PROJECTION_SKIP_REASONS` gate (the
  prior test only checked set membership); migrated two hardcoded `/tmp/*.db` test fixture paths to
  `tmp_path`. Investigated two previously-flagged test-quality items (an "environment-dependent"
  test and a one-time flaky test) and found both were stale reports of issues already fixed by
  earlier, unrelated commits — no changes needed. A coverage-honesty spot-check (10 lines across
  `state_jobs.py`/`queue.py`/`useQueueSync.ts`) found an 80% real-mutation-sensitivity hit rate and
  flagged two genuine coverage gaps for follow-up (not fixed in this pass).

Deliberately deferred: `App.tsx`'s large-file split (touched twice today already, left to cool);
`progress/service.py`'s large-file split (standing gate on ETA-work quiescence); the `app/jobs`
package rename (plan doc explicitly calls for its own dedicated session, 97 references across ~40
files); the styling-separation inline-`style`→class conversion (requires per-file owner visual
sign-off, not something to self-certify).

### [Fix] - 2026-07-04

#### ScriptView crash guard + startup fetch-failure error UI (logic-audit F14/F15)

- `ScriptView`'s Book/Script render paths (`renderBook`/`renderScript`) now null-guard
  `data.paragraphs`/`data.spans` instead of throwing a `TypeError` when the chapter editor is
  handed a malformed or partial script-view payload.
- `useInitialData` now tracks and exposes an `error` state on a rejected `/api/home` fetch
  (cleared on the next successful fetch). Previously a rejection only logged to console and left
  `loading: true` forever, so a backend outage on startup showed an infinite, unexplained spinner.
  `App.tsx` now renders a retryable error banner ("Couldn't reach Audiobook Studio" + a manual
  "Retry now" button) in place of the silent spinner while the error is set; the existing
  1s auto-retry poll is unchanged.

### [Fix] - 2026-07-04

#### W-PAR enable-gate: ephemeral child fan-out no longer creates phantom job rows; chapter completion is size-weighted and order-independent

- A chapter render's per-child fan-out tasks (`SegmentSynthesisTask` / the synthetic per-child task
  each one dispatches through) are now marked `ephemeral` on their `TaskContext` and the orchestrator's
  publish path skips creating a durable job row and skips the job-scoped broadcasts (job list, queue
  rows, chapter progress) for them — a chapter with N chunk groups now produces exactly ONE durable
  job (the parent), not N+1 phantom `{parent}-seg-{index}` rows. Per-segment live visibility is
  preserved: children still emit their segment-scoped frames (the live per-segment progress bar is
  keyed by real segment id, so those were load-bearing), and the parent continues to own the
  `active_segments_map` aggregation.
- Chapter completion percentage (`groupedProgress`) is now weighted by completed segment TEXT SIZE
  (`LENGTH(text_content)`), not segment count, and is order-independent — a large segment completing
  before smaller ones now correctly reports a large jump instead of a naive `1/N` count-based fraction.
  A new `app.db.segments.chapter_completion_by_size(chapter_id)` helper is the DB-backed source of
  truth for resume/recompute call sites; the live fan-out computes the same ratio from in-memory
  segment sizes so it has no dependency on mid-render DB status-write timing.

### [Added] - 2026-07-03

#### Voice taxonomy v2: `language` and `style` attributes (007 Phase G1-G6)

Closes out the last open scope of the voice taxonomy v2 plan (`accent` shipped earlier; this adds
the two remaining new attributes).

- **Two new controlled-vocabulary attributes**, both many-optional (a voice can carry several):
  `language` (english/spanish/french/german/italian/portuguese/polish/turkish/russian/dutch/czech/arabic/chinese/japanese/korean/hindi/hungarian/other)
  and `style` (conversational/narration/characters/social-media/educational/advertisement/entertainment).
  `language` is a catalog-search facet distinct from the existing top-level BCP-47 `languages[]`
  array, which continues to drive the AI casting hard-filter unchanged.
- Wired through the same lenient/strict validation path as every other attribute
  (`app/domain/voices/taxonomy.py`): unknown values demote to free tags on read, reject with 422 +
  valid-values list on `PATCH /api/voices/{id}/metadata` write. `GET /api/voices/search` gained
  `?language=` and `?style=` OR-within-field query params, matching `?tone=`/`?timbre=`.
- Voice Lab's Edit Metadata modal gained Language/Style multi-select chip sections. Catalog pills
  needed no code change — `voicePillsFromMetadata` already walks `attributes` generically, so the
  new fields render as `extended`-hue pills automatically.
- HF bundle README export now emits `as-language-*`/`as-style-*` tags when present.
- `voice-taxonomy.json` → `taxonomy_version: "2.0"`; `voice.schema.json` `attributes` gained the two
  optional array properties; `voice-bundles.md` → 1.4.0. Fully additive — a pre-existing
  `voice.json` with no `language`/`style` fields loads, validates, and exports unchanged.

### [Change] - 2026-07-03

#### Global player: scope toggle removed, scrub representation is now duration-driven (audio-player.md 1.6.0, W1)

Closes the spec-ahead-of-code gap between `audio-player.md` 1.6.0 (rewritten 2026-06-16) and the live `PlayerBar`.

- **The segment/chapter scope toggle is gone.** `altScope`/`switchScope`/`AltScope` are deleted from `playerBus.ts`; the pill-toggle/badge UI and its CSS are deleted from `PlayerBar.tsx`/`components.css`. The Review stage's chapter-play adapter no longer registers an alternate segment source.
- **Waveform-vs-bar is decided by clip duration, not by scope.** New `frontend/src/app/layout/playerRepresentation.ts` exports `fitsLegibly(durationSec, barWidthPx)`: a clip renders as an inline waveform when it fits legibly at the measured scrub-bar width (≥ 3 px/sec), else falls back to a plain seek slider; before the bar width is measured it bootstraps off duration alone (≤ 120s → waveform). `PlayerBar.tsx` measures its scrub container via `ResizeObserver` and feeds it into the predicate. A short chapter clip and a short segment clip now render identically; only duration and width matter.
- The far-right `AudioLines` override toggle is unchanged — it still flips the default representation on demand and resets on every new source.
- No behavior change to transport, single-`<audio>`-owner, or `position/duration` time display (already scope-agnostic).

Sets up task 006 (the live `WaveformTape` port) on a stable, scope-free foundation.

### [Fix] - 2026-07-03

#### Per-engine concurrency cap silently capped at 1 regardless of manifest (W-PAR)

Raising an engine's `max_concurrent_workers` in its manifest (e.g. XTTS to 2) had no effect — two separately-queued jobs on the same engine always ran strictly sequentially even with the `ENGINE_CLASS_ADMISSION` parallelism flag enabled.

- **Root cause.** The deprecated `GpuAdmissionGate`/`ExclusiveAdmissionGate` backward-compat wrapper classes called `get_engine_semaphore("gpu"/"exclusive", 1)` in their constructors — hardcoded cap 1. Since they're built as module-level singletons at import time, and the shared semaphore registry cached capacity at first creation while silently ignoring it on every later call, these wrappers always won the race and permanently locked the `"gpu"` engine-class slot at 1 before any real manifest-derived claim could register its intended cap. The same "first caller wins forever" design also meant *any* caller anywhere — including an unrelated test — could accidentally poison a shared engine-class slot for the rest of the process.
- **Fix.** `GpuAdmissionGate`/`ExclusiveAdmissionGate` now use private, non-shared semaphores. `get_engine_semaphore`/`EngineClassSemaphore` are now self-healing: capacity grows to the largest value any caller legitimately requests instead of freezing at the first caller's value; a lowered request now logs a warning instead of silently doing nothing (capacity still can't shrink at runtime — needs a restart).
- **Verified live:** two XTTS jobs queued at once actually overlap now. Regression test `test_xtts_cap2_admits_two_concurrent_via_real_path` added (R1 revert-checked — fails on the pre-fix code for the right reason).
- **XTTS `max_concurrent_workers` bumped 1 → 2** to exercise this fix. Still fully dark — `ENGINE_CLASS_ADMISSION` defaults off, so this has no production effect until W-PAR 007's toggle lands. A merge-gate review flagged that the admission registry is keyed by engine *class*, not engine *id* — a future second GPU-class plugin with a lower cap than XTTS's could unintentionally inherit XTTS's cap via the shared class semaphore; tracked as a W-PAR 007 follow-up (not a risk today — XTTS is the only "gpu"-class engine).

### [Fix] - 2026-07-02

#### Mixed-render end-game ETA clipping and confidence whipsaw (W-MIX-LA)

Diagnosed from a live mixed 4-group render (job-47213119): the chapter ETA at the end of the render was being clipped low, and `eta_confidence` bounced up and down instead of climbing steadily.

- **§4A.4 mechanical ceiling no longer clips a correct end-game ETA.** The ceiling was fed by `EtaSampleRing.mean()`, a flat historical average — early fast-engine samples kept dragging the mean up long after the engine switch, so the ceiling clipped a correct ~3s composed ETA down to ~2s. New `EtaSampleRing.weighted_mean()` (linear recency weighting, oldest=1…newest=n) feeds the ceiling instead; `cv()` deliberately keeps using flat statistics since it measures instability, not rate.
- **Chapter `eta_confidence` floors monotonically within a running job.** Per-frame variance and segment-boundary handoffs were making the emitted confidence bounce (0.63→0.33→0.20 observed live) instead of ramping. It now floors at the previous running frame's value while `status == "running"`; queued/requeue and terminal transitions still reset as before. Per-segment confidence (B12, resets per `segment_id`) is unchanged.
- **Frontend predictive bar snaps instead of crawling after a backend frame gap.** `clampSlope`'s upper bound was proportional to `prevDuration`, so once a stall let the countdown free-run a stale anchor down to ~1-2s, a correcting extension could only crawl back up a couple seconds per frame. New `MIN_SLOPE_CAP_BASE_MS = 2500` floors the cap base so the correction can snap to the true end time in one frame instead.

Spec `progress-presentation.md` → 1.8.4. Backend orchestration suite (445 tests) + frontend confidence suite green; no backend heartbeat during engine stalls remains a known residual, tracked under W-MIX-LA task 007.

### [Feature] - 2026-07-02

#### Load-aware ETA: the chapter countdown now accounts for cold-engine model load (W-MIX-LA)

Previously, `model_load_seconds` was recorded per render but never factored into the live ETA — a cold-engine dispatch showed a countdown as if the model load wouldn't happen, then the bar stalled through the load window with no honest signal.

- **Proactive load term at dispatch.** When the TTS server reports an engine as cold (`model_warm=false`) and there's enough render history to estimate a typical load time (`app/db/performance.py::expected_model_load_seconds`, a trimmed mean of past cold-load samples for that engine/model), the chapter progress frame now carries a real `eta_seconds = synthesis_expected + load_term` from the very first frame (`reason_code="pre_load_eta"`) — a determinate countdown, not a blank "Preparing…".
- **Reconciled at the real load marker.** When the engine actually confirms the load (`[MODEL_LOAD_STARTED]`), the ETA is reconciled to `synthesis_remaining + decaying_load_remainder` — the load term shrinks by elapsed time since the proactive estimate, so the countdown keeps ticking through the load instead of resetting or going blank.
- **Display-only.** The load term never enters recorded `synthesis_duration_seconds`, `cps`, or `model_load_seconds` performance stats — those stay synthesis-only, so future ETA calibration isn't polluted by this display adjustment.
- **Global queue row shows the countdown too.** The queue drawer previously suppressed any ETA while a row was `preparing`; it now retains and displays the countdown whenever a positive load-aware ETA is present.

No fabricated numbers: if there's no load history for an engine yet, no load term is added and the bar shows the plain busy label until real data exists. Specs: `live-events.md` → 1.8.0, `queue-jobs.md` → 1.7.0, `data-model.md` → 1.5.0, `progress-presentation.md` (already at 1.8.0+ from prior entries in this series).

### [Progress honesty] - 2026-06-29

#### Mixed-render progress: no fabricated numbers, zero is not special (W-MIX-LA)

Fixed the long-running mixed-render progress bugs (segment pulse missing, bar jumping to ~50%, fake early speed-up) by removing every place the UI invented a number or treated `progress == 0` as a signal.

- **No fabricated ETA/progress.** Removed the hardcoded `DEFAULT_BASELINE_ENGINE_CPS = 16.7` cold-start ETA fallback everywhere it produced a user-facing countdown (active-segment ETA, task startup, the enrich() cold ETA, the SEGMENT_SAVED re-anchor): with no real calibration the bar now shows **no ETA** until real observed throughput exists, instead of a made-up one. Also removed the arbitrary `×0.90` "stitching reserve" scale on chapter `grouped_progress` (it reported the true synthesis fraction as 90%) and the placeholder `finalizing ≈ 0.9` progress on voice-sample tasks.
- **Zero is not special.** Removed `isSegmentStartAtZero`, the confidence-forced-to-1.0-at-zero, the backend `running 0% → preparing` flip, and the reducer `preparing + zero → suppress status` guard. The bar's phase is now driven by explicit triggers: `SEGMENT_PENDING`/`indeterminate` → preparing (highlight, indeterminate, no determinate bar); `START_SEGMENT`/`running` → animate from 0; loading is the explicit `indeterminate` flag. (Kept the genuine divide-by-zero guard in the ETA math.)
- **Mid-chapter segment jump fixed.** A segment that starts after a model load no longer jumps to ~50%: forcing the load/announce window to `preparing` makes the preparing→running handoff snap the predictive lane fresh to 0, so it animates from zero on the real datapoints.
- **Engine logs fully forwarded.** All raw XTTS worker lines now reach `tts.logs` (engine diagnostics view) — nothing hidden.
- **Script-view preparing render.** The per-segment "preparing" block + pulse now renders in script view (it previously only worked in book view).

Spec `progress-presentation.md` → 1.7.1 (amends invariant B10). Backend orchestration + frontend progress/bar/contract suites green.

### [Changed] - 2026-06-20

#### Quiet Studio visual redesign

- A full visual refresh: new typography, a re-skinned color-token set (verified for contrast in both light and dark themes), redesigned form fields and switches, and clearer status/progress visuals throughout the app.
- Existing screenshots and visual descriptions from before this date are stale — the overall look changed, not just individual components.
- One follow-up item was deliberately left for later: a repo-wide `--accent` → `--action-primary` token rename, gated on owner sign-off since it touches ~94 files.
- Spec: `design-docs/specs/design-system.md` bumped to 1.17.0.

### [Cleanup] - 2026-06-20

#### Foundation cleanup (master fix plan — Milestone 1, W1)

Low-risk dead-weight removal and a design-system compliance pass, with no behavior change.

- **Dead dependencies removed.** Frontend: `clsx`, `tailwind-merge` (no imports; no Tailwind in the project). Backend: `mistralai`, `beautifulsoup4` (zero imports across `app/` + plugins). `package-lock.json` regenerated.
- **Legacy files deleted.** Top-level v1 utilities `audiobook.py`, `audit_routes.py`, the standalone `text_progress_demo.html`, and the redundant `.coveragerc` (its `concurrency`/`show_missing`/`exclude_lines` settings were migrated into `pyproject.toml` to preserve coverage behavior). Two obsolete `export {}` frontend stubs (`predictiveProgressBarEngine.ts`, `utils/predictiveProgress.ts`) and three empty `shared/` placeholder barrels.
- **Runtime artifacts untracked.** `plugins/*/assets/last_test.json` (runtime-written) added to `.gitignore` and removed from the index so engine tests no longer dirty the tree.
- **§2.2 color compliance (QW-7).** Converted the last five hardcoded color literals in real-app components to CSS tokens (`StatusOrb`, `LiveOutputTable`, `ColorSwatchPicker`); added `--text-on-error` and `--text-on-warning` to `tokens.css` (both themes). Light theme is visually unchanged; two intentional dark-mode effects: the `LiveOutputTable` on-accent labels now use `--text-on-accent` (dark text on the lightened dark-mode accent — a contrast *fix*, the old `#fff` was low-contrast there), and the warning glyph moved from pure `#000` to `--text-on-warning` `#1c1300`. `design-system.md` → 1.6.4.
- **Excluded as still-live** (the plan's fold-in list was stale): `app/infra/`, `frontend/src/api/client.ts`, `frontend/src/api/queries/index.ts` are imported and were kept. **Deferred:** QW-6 dead-CSS removal folds into the `components.css` split (Milestone 3 / task 005) to avoid touching the file twice and to safely relocate the styleguide-referenced rules.

Verification: `ruff`, `pytest` (1800 passed), frontend `build` + `lint` + `test` (1375 passed) all green.

### [Fix] - 2026-06-19

#### Segment progress bar: confidence-gated ETA decay + per-segment confidence

The per-segment render bar surged then stalled early in each segment, and the "confidence" value never reset between segments. Both are fixed in the single-source `ProgressService.enrich()` kernel.

- **Segment ETA decay-handoff (`progress-presentation.md` §4A.10 / B11).** The per-segment ETA (`active_segment_eta_seconds`) was raw `remaining_from_update` extrapolation — a tiny first-interval velocity sample makes the implied total swing wildly early (observed in the capture: 22s→25s→13s with the bar speeding up and freezing). It now blends a grounded baseline (`seg_chars × seconds_per_char`, where `seg_chars` is the render group's character weight) with the live observed estimate on the implied-total-duration axis, weighted `w_base = c_base × (1 − progress)` — the owner's law: the baseline's influence equals its own historical confidence and decays to zero by completion. `c_base = min(engine_sample_count / N_MATURE, 1)` is the engine's historical maturity, **fixed per segment** (a freshly-verified engine ≈ 0.2 leans on the live estimate; a well-sampled engine ≈ 1.0 strongly anchors the noisy early frames, killing the surge). New pure helper `decay_segment_eta()`; new cheap reader `app.db.performance.engine_sample_count`. Only the emitted segment ETA changes — the §4A.3 chapter ETA composition still reads the raw observed value, so the chapter path is unchanged.
- **Per-segment confidence (§4A.10 / B12).** `segments.progress` frames carried the chapter-level `eta_confidence`, which legitimately rises across the whole chapter and never resets — so every segment showed the same climbing number (seg 0: 0.20→0.77, seg 5: 0.79→0.97). They now carry the per-segment `seg_confidence` (from the segment-keyed ring, surfaced via `active_segment_eta_confidence`), resetting per `segment_id`; a saved segment reports `1.0`. The correct per-segment value was already computed for the §4A.3 composition but was discarded for the wire frame.

Specs: `progress-presentation.md` → 1.5.0 (§4A.10, invariants B11/B12); `live-events.md` → 1.6.0 (segment payload semantics). All new tests R1 revert-checked.

#### "Rebuild Audio" now actually re-renders everywhere (force_rerender parity)

The explicit Rebuild action is meant to delete the existing render and re-synthesize from scratch, never reusing cached segment audio. Two paths didn't honor it:

- **Bake handlers ignored `force_rerender`.** `handle_xtts_bake` / `handle_voxtral_bake` decided per-group reuse purely on file-presence + `audio_status=="done"`, with no `force_rerender` short-circuit (the standard path already had one via `_group_is_done`). A rebuild routed through the bake path (chapters with pre-baked segments) could re-stitch stale audio instead of re-rendering. Both `_group_needs_render` functions now return `True` unconditionally when `j.force_rerender` is set, mirroring the standard path.
- **Project-list "Rebuild Audio" button did a plain queue.** In the Project chapter list the action relabels to "Rebuild Audio" once a chapter is fully rendered, but it called `handleQueueChapter` with no reset and `force=false` — so it reused everything and re-rendered nothing. It now resets the chapter (deletes audio + marks segments unprocessed) and queues with `force_rerender=true`, behind a destructive-confirm, matching the Studio chapter view's Rebuild. Plain "Queue Chapter" / "Queue Remaining" are unchanged: they still preserve existing segment WAVs and only render gaps (the Book list's honestly-labeled "Queue Chapter" + separate "Reset Audio" was already correct and is untouched).

R1-verified tests added/updated for both bake handlers and `handleQueueChapter`.

#### Cancelled render can no longer resurrect segment audio (lost-update race)

Chapter reset (and "Rebuild") cancels the active render, then clears the chapter's segments to `unprocessed`. But cancellation is cooperative: the engine subprocess keeps emitting `[SEGMENT_SAVED]` for its in-flight segment until it stops. Those straggler saves were re-marking segments `audio_status="done"` *after* the reset committed, so the next render saw every group "done" and reused stale audio instead of re-synthesizing (seen as a no-synthesis re-stitch).

**What changed (`design-docs/specs/queue-jobs.md` → 1.3.0, invariant I17):**

- `orchestrator.cancel()` now synchronously detaches the cancelled task's engine-log listener (right after `on_cancel()` sets the cancel flag), so straggler output stops reaching the orchestrator the moment the user cancels.
- Both `[SEGMENT_SAVED]` → `audio_status="done"` write sites — the orchestrator `log_listener` and the xtts handler's `chapter_on_output` — now drop the write while the task is cancelled. A save that races the listener detach is still ignored.

This complements the earlier `force_rerender` fix (which made the explicit Rebuild action authoritative) by fixing the underlying race for *all* reset flows (chapter text edit mid-render, clear-audio, etc.). Prompt subprocess-stop (so cancel also stops wasting compute) is tracked as a follow-up (spec G6).

### [Docs] - 2026-06-18

#### Progress-routing unification — single-source contract at the event-builder layer

Shipped the complete §4A progress contract. `design-docs/specs/progress-presentation.md` bumped to 1.4.2; `design-docs/specs/live-events.md` bumped to 1.5.2.

**What changed:**

- **Single-source `enrich` kernel.** `ProgressService.enrich()` is the one RLock-guarded function both emit paths (orchestrated Path A via `ProgressService.publish`, and handler-direct Path B via `broadcast_job_updated`) call before building events. The event builders in `app/api/contracts/events.py` are the contract authority. The old `compute_progress_confidence` echo (which set `confidence = progress`) is deleted; builders now fail loudly if a progress-bearing frame arrives without an enriched `confidence`.
- **Numeric ETA confidence (§4A.2).** `eta_confidence ∈ [0,1]` is now a three-term metric (variance × completion × freshness) that rises monotonically toward completion. A cold-start maturity factor prevents overconfident estimates when few velocity samples exist.
- **Cold-render ETA (§4A.8 + §4A.4).** Frames that carry no observed ETA (cold render, no throughput yet) now emit a non-null, bounded ETA computed from `remaining_chars × seconds_per_char` (bootstrap `DEFAULT_BASELINE_ENGINE_CPS`), crossfaded toward the observed ETA as render velocity accumulates. The mechanical ceiling (`apply_eta_ceiling`) bounds the result.
- **Share-weighted composition (§4A.3).** When an active segment reports its own ETA with high confidence and covers the dominant remaining share, the chapter ETA blends toward it — not multiplied.
- **Snapshot enrichment (PI6).** `jobs_snapshot` and running-queue row serializers call `enrich(sample=False)` — read-only enrichment without mutating the ETA ring — so hydration frames carry the same §4A values as live frames.
- **LOADING_MODEL UX (§2.6).** During the model-load window (status `preparing`, before the first engine marker), the backend emits `indeterminate: true` + `reasonCode: "LOADING_MODEL"`. The frontend renders a pulsing indeterminate bar and "loading voice model…" copy; reverts to determinate on the next frame.
- **Two-layer floor clarification (§2.5).** Documented that the server `enrich` provides monotonically-clamped values while the client `progressMemory` is the display floor authority — the two layers are complementary, not contradictory.
- **New ADR-0012** (`design-docs/decisions/ADR-0012-enrich-kernel-at-event-builder-layer.md`) records the problem, rejected alternative (`broadcast_job_updated` as chokepoint), D7 lock hierarchy, and consequences.
- Five superseded progress plans marked at their heads.

---

### [Docs] - 2026-06-14

#### Wiki refresh: Studio 2.0 site redesign (R1–R6)

Updated wiki pages to match the shipped Studio 2.0 UI redesign. All navigation, page structure, and workflow references have been corrected.

**What changed in the app:**

- **Left-rail navigation** replaces the old top navigation bar. Four groups: CREATE (Library, Voices), MONITOR (Activity), PLATFORM (Engines, Integrations), MANAGE (Settings).
- **Book pipeline** replaces the old project/chapter tabbed view. Opening a book navigates to `/book/:id/<stage>` with five stage tabs: Manuscript, Casting, Studio, Review, Publish. Legacy `/project/:id` and `/chapter/:id` URLs redirect automatically.
- **Engines and Integrations** are now dedicated pages under PLATFORM in the rail, not tabs inside Settings. Settings is now thin: General, About, and Developer (when Developer Mode is on). Legacy `/settings/engines` and `/settings/api` URLs redirect automatically.
- **Voices catalog** (`/voices`) shows cards for all voices. Clicking a card opens the **Voice Lab** (`/voices/:id`), a full-page per-voice editor. The old accordion-only layout is gone.
- **Casting stage** holds the narrator default (pinned first row) per book. There is no global default narrator in the Voice Library.
- **Global Player Bar**: A full-width bottom dock handles all audio playback across every stage. It replaces VCR controls and inline players in the chapter editor.
- **Activity page** (`/activity`) is a dedicated MONITOR destination for queue depth, job history, and production statistics.
- **Queue Drawer**: Still accessible from the top bar button on every page for a quick glance without leaving your place.

**Pages updated:** Home, Getting-Started, Library-and-Projects, Voices-and-Voice-Profiles, Settings, Queue-and-Jobs, Concepts, Troubleshooting-and-FAQ, Live-Demos.

**Screenshot recapture list** (images in `wiki/images/` that no longer match the shipped UI):

| Image file | Old content | New route to capture |
|------------|-------------|----------------------|
| `images/demoproject.png` | Old library card layout | `/` (Library page — new card grid) |
| `images/demochapters.png` | Old project chapters tab | `/book/:id/manuscript` (Manuscript stage) |
| `images/demovoices.png` | Old voices tab in project | `/voices` (Voices catalog page) |
| `images/project-view.jpg` | Old project-detail page | `/book/:id/manuscript` (chapter list with Status Orbs) |
| `images/characters-tab.jpg` | Old characters tab in project | `/book/:id/casting` (Casting stage) |
| `images/chapter-editor.jpg` | Old chapter editor (full page) | `/book/:id/studio` (Studio stage) |
| `images/queue-sidebar.jpg` | Old queue sidebar layout | Queue Drawer (top bar button) or `/activity` |
| `images/voice-lab-list.jpg` | Old accordion voice list | `/voices` (Voices catalog grid) |
| `images/voice-card-expanded.jpg` | Old expanded voice accordion card | `/voices/:id` (Voice Lab page) |
| `images/settings-tray.jpg` | Old settings page with Engines/API tabs | `/settings` (thin Settings — General/About/Developer) |
| `images/launch-screen.jpg` | Verify still accurate | `/` |
| `images/new-project.jpg` | Verify still accurate | New book creation flow |

Screenshots embedded inline in wiki pages were removed where the referenced image content is now outdated; the image files remain on disk pending new captures by the owner.

---

### [Docs] - 2026-06-11

#### Wiki accuracy pass (W5–W20)

- Settings.md: removed nonexistent global Voxtral settings from General section; corrected Stability Mode name; added API tab, About tab, and Default Engine/Voice sections; added Voxtral pointer under TTS Engines.
- Troubleshooting-and-FAQ.md: corrected Voxtral enable steps to use TTS Engines tab; replaced nonexistent "Performance tab" reference with Script view.
- Library-and-Projects.md: added Assemblies and Backups tab sections; documented hold-to-skim, seek slider, and keyboard shortcuts for VCR playback; fixed image caption.
- Getting-Started.md: reframed demo library restore as automatic on any fresh install, not Pinokio-only.
- Queue-and-Jobs.md: added voice_build and voice_test job types; clarified baking as a flag; expanded websocket topics table from 6 to all 10 stable topics plus plugin namespace; softened lifecycle ordering to documented-intent.
- Voices-and-Voice-Profiles.md: added per-voice plugin settings workflow section.

### [Development build 2.0.12] - 2026-06-11

#### Highlights

- **Dark Theme**: Settings > General now has a Theme selector (System / Light / Dark). System follows your OS preference live. The whole UI switches through semantic design tokens, so every page, the queue, and the chapter editor invert together with no flash of the wrong theme on load.
- **Developer Mode**: A toggle in Settings > General reveals a Developer tab linking the internal testing pages (progress-bar harness, live event stream, design spec sheet, TTS API docs) and enables the debug copy buttons in the chapter toolbar and queue items. Off by default.
- **Honest Segment Timing**: A segment now announces itself as "Preparing engine..." with no countdown while the engine loads its model; the ETA clock and progress pacing start only when the engine confirms synthesis has begun. Model-load time no longer pollutes segment estimates, which fixes mixed renders showing wild ETAs during the roughly 19-second XTTS model load per group.
- **Consistent Group Counters**: Render-group counters read as a 1-based position (1/4 through 4/4) on both segment and chapter frames. Previously one surface counted from 0 while another counted completed groups, which looked like an extra phantom group.
- **Output Quality Checks**: Engines can validate their own rendered audio. XTTS rejects output whose implied reading speed is impossibly fast for the text (a truncation symptom); rejected renders are discarded and the job fails with the engine's reason shown in the queue. Configurable per engine (`Max Plausible Speech Rate`, 0 disables).
- **Per-Engine Text Cleanup Categories**: Text sanitization is now split into named categories (quotes, acronyms, fractions, dashes, punctuation spacing, ASCII, terminal punctuation). Engine manifests declare which categories apply, and each declaring engine gets per-category override toggles in its settings, so engines that use brackets or braces for emotion cues can keep them.
- **Voice Lab Demo Stage + Design Spec Sheet**: The interactive demo gained a `voice-lab` stage (real NarratorCards in their key states) and a `#/styleguide` page: an auto-generated token registry, type-scale proposal, component specimens, and mockups of proposed design directions, viewable in light and dark side by side.
- **Mobile Navigation**: At narrow widths the navigation collapses behind a burger button with a slide-in drawer; the chapter editor stacks its columns below 1100px; wide tables scroll horizontally instead of overflowing.
- **Security**: All dependency advisories cleared (react-router 7.17, vitest 3.2.6, plus transitive fixes); `npm audit` reports zero vulnerabilities.

### [Development build 2.0.11] - 2026-06-11

#### Highlights

- **Interactive Demo on GitHub Pages**: A separate Vite build entry (`npm -C frontend run build:demo`) outputs the real production React components to `docs/demo/`, served under `/audiobook-studio/demo/`. The demo mounts the Global Queue, PredictiveProgressBar, and Live Output Table against a scripted render session replayed through the app's pub/sub bus, with no backend required. Four stages are available: `live-output`, `queue`, `progress`, and `voice-lab`; deep-link via `#/stage/<id>`. The showcase page (`docs/v1.html`) now features a prominent "Try the Interactive Demo" CTA card and an iframe embed of the live-output stage. The `docs/index.html` nav links to both the showcase and the new demo. See [wiki/Live-Demos.md](Live-Demos) for stage deep-links and rebuild instructions.

### [Development build 2.0.10] - 2026-06-11

#### Highlights

- **No Frames After Terminal (Backend Guarantee)**: The websocket broadcast layer now enforces a per-job terminal latch: after a job reports `done`, `failed`, or `cancelled`, no stale non-terminal frame for that job can reach the UI on any topic. Requeued jobs (`queued`/`preparing`) unlatch and stream normally. This makes the frontend's failure-suppression rules defense-in-depth instead of load-bearing and prevents the class of bug where a trailing progress frame re-mounted UI the app had just cleared.
- **Settings-Keyed Engines Stay Ready Everywhere**: Every engine readiness check now flows through one shared settings-aware helper. Engines whose `check_env` needs persisted settings (Voxtral's Mistral API key) no longer report "needs setup" after installing dependencies or when installed as pip plugins; the last two call sites that checked the environment without settings are fixed.
- **Reference-Cloned Voices Always Resolve**: Bridge synthesis requests now derive the voice profile directory from the profile name automatically, so engines that resolve reference audio from the profile folder work on every render path (the remaining XTTS non-script paths were still missing it). The XTTS server engine's hidden fallback into Studio storage was removed; voice inputs come exclusively from the request.
- **Completed Renders Can No Longer Flip to Failed**: All post-success bookkeeping (performance-sample recording, synthesis-duration persistence, timing derivation) is now failure-isolated at every dispatch path. A metrics or state-store error after a successful render is logged and skipped instead of converting the finished job to failed.
- **Renders Survive TTS Server Restarts**: Engine registry lookups now serve the last-known-good plugin manifests when discovery transiently fails (e.g. while the watchdog restarts the TTS server), instead of resolving valid engines to nothing mid-render ("Voice requests must include engine_id" / "No valid segment audio was available to stitch").

### [Development build 2.0.9] - 2026-06-11

#### Highlights

- **WAV-First Chapter Synthesis**: Ordinary chapter renders now always finish as WAV. The hidden in-lifecycle MP3 conversion (and its `finalizing` status phase) has been removed from the XTTS and Voxtral engines; MP3 is produced only by explicit export/assembly actions or by format requests on the external TTS API.
- **MP3 Voice Previews**: Voice samples and previews now follow the standard pipeline: synthesize as WAV, then automatically convert to `sample.mp3` and remove the WAV (with WAV kept as a fallback if conversion fails). Preview URLs prefer the MP3, and exported voice bundles now always carry their `sample.mp3`.
- **Queue Row Authority**: The live queue now treats `queue.items` websocket frames as the single authority for queue rows. Progress and voice-test events can only update live overlay fields (progress, ETA, active segment) on rows that already exist; they can no longer create phantom rows or change a row's status.
- **Voxtral Voice Previews Fixed**: Testing a Voxtral voice no longer fails with "Voxtral jobs require project and chapter context"; voice previews render into the voice profile like other engines.
- **Accurate Segment Counts**: The source-text analysis footer, character sidebar, and the script-view Numbers toggle now show true render groups (the engine-sized text blocks that actually render) instead of sentence counts, served by a new read-only `render_groups` endpoint.
- **Mixed Render Metrics**: Mixed renders now record the true rendered-segment count in performance history instead of a fallback.
- **Chapter Editor Polish**: Removed the redundant status pill inside segment progress bars; the script view shows "Narrator" instead of a blank speaker column when no speakers are assigned.

### [Development build 2.0.8] - 2026-06-09

#### Highlights

- **Enabled Segment Progress Predictive Interpolation**: Enabled predictive ticking animation and smooth interpolation (`predictive: true`) for segment progress bars in the Chapter Editor, so progress advances continuously between socket events.
- **Disabled Segment Progress Backward Regressions**: Enforced strictly monotonic forward progress (`allowBackwardProgress: false`) on segment progress tracking to prevent visual jumps or regressions from minor backend updates.

### [Development build 2.0.7] - 2026-06-08

#### Highlights

- **Queue Rows Survive Reloads Across More Job Types**: Bake, segment-generation, voice build/test, mixed-render, and audiobook assembly jobs now use durable queue rows consistently, so active and completed work remains visible after refresh. Split-part chapter queue items also preserve their requested part number when display metadata is added.
- **Voice Test Event Streams Carry Job Identity**: Voice preview/test telemetry now emits on `voice.test` with a required job id while the actual queue row remains on `queue.items`, which makes the live queue, diagnostics, and event stream easier to reconcile.
- **Voice Previews Are WAV-First**: Voice preview generation now writes and serves `sample.wav` on the active path. MP3 generation remains an explicit export/download concern instead of a background preview side effect.
- **Mixed Rendering Uses The Shared Queue Completion Path**: Mixed rendering no longer writes directly to the queue table during completion, reducing drift between persistent queue state and live job updates.
- **Chapter Editor Segment Progress Is Segment-Only**: The Chapter Editor Segment Progress bar now renders only from active segment progress events or preserved segment progress provenance. Chapter progress, queue progress, render-batch progress, and terminal job completion no longer leak into the per-segment bar.
- **Segment Progress Starts Visibly At 0%**: Segment progress now routes through a dedicated progress-bar contract helper. Segment handoffs show the incoming `START_SEGMENT` 0% update immediately, then locally animate between exact plugin progress updates without ETA prediction or confidence-scaling the visual target.
- **Segment Progress Uses Segment ETA and Monotonic Movement**: Segment progress events now preserve their segment-support capability and active segment ETA through the frontend consumer. The Chapter Editor segment bar uses that segment ETA, defaults new segment starts to a two-minute estimate when no explicit ETA is present, and does not move backward within a segment.

### [Development build 2.0.6] - 2026-05-30

#### Highlights

- **Replaced Fake Engine Speed Badge With Real Calibration Summary**: Removed the misleading `x Speed` engine badge derived from the fixed `16.7` baseline and replaced it with real calibration metadata on the Settings engine cards. Engine registry responses now expose the current calibration window count and earliest sample date, and the UI shows `N.N characters/sec, from X samples since M/D/YYYY` using the actual filtered calibration history.
- **Restored Computed CPS Display In Engine Settings**: Engine registry responses now inject the derived `computer_speed_multiplier` back into each plugin's `current_settings` payload from the calibrated SQLite metrics, so the read-only Settings form shows the computed characters-per-second value instead of falling back to "Not yet computed."
- **Restored Batch-Scoped Chapter Header Text Progress**: Fixed Chapter Editor script progress lettering so active render-batch progress is distributed across the full batch text even when only the current span is flagged as actively rendering. This keeps top-bar-driven batch progress aligned with the visible book-mode text overlay.
- **Fixed Post-START_SYNTHESIS Status Rollback**: Prevented active jobs and chapters from rolling back from `"running"` to `"preparing"` due to subsequent 0% progress events (such as segment initialization).
- **Disabled Startup Verification Synthesis**: TTS Server plugin discovery and refresh now load plugins without running plugin `run_test()` synthesis, preventing `test_output.wav` generation and `[START_SYNTHESIS]` chatter during normal chapter renders. Normal synthesis now fails closed unless the plugin has already passed verification, while explicit engine verification from Settings still runs the plugin test.
- **Enforced Status Coercion**: Coerced `"preparing"` status updates back to `"running"` in both database synchronizations (`OrchestratorHelpersMixin._publish`) and websocket emissions (`ProgressService.publish`) once synthesis has already started.
- **Event Stream Preset Alignment**: Verified the Event Stream preset mappings on the frontend (`main-queue` preset does not list `segments.progress`, and `segment-state` is focused on segment-scoped topics), supported by unit tests.
- **Hardened Queue/Segment Consumer Isolation**: Main queue consumers now reject rogue active segment fields from `queue.items`, terminal lifecycle/queue events explicitly clear stale segment state, and segment-capable chapter jobs no longer get classified as segment child jobs.
- **Fixed Segment Timing Corrections**: Segment ETA-only updates are emitted instead of being coalesced, stale-timestamp segment frames preserve segment ETA/basis/update anchors, and synthetic segment handoff completions now emit `SEGMENT_SAVED`.
- **Persisted XTTS Synthesis Duration**: XTTS bridge synthesis now reports measured `duration_sec`, allowing `generate_via_bridge()` to persist `synthesis_duration_seconds` before post-render metric training. This prevents successful renders from flipping to failed during `record_engine_sample()`.
- **Preserved Null Segment ETA Semantics**: Segment websocket consumers no longer coerce `etaSeconds: null` into `0`, preventing `START_SEGMENT` and `SEGMENT_SAVED` frames from creating false zero-ETA progress lanes.

### [Development build 2.0.5] - 2026-05-29

#### Highlights

- **Decoupled Segment Timing from Job/Chapter State**: Completely isolated segment-level timing (`eta_seconds`, `eta_basis`, and `started_at` / `startedAt`) updates in `segments.progress` frames from mutating overall job-level fields in `useJobs.ts`, preventing segment timing from interfering with chapter/job timers.
- **Enhanced Segment Progress Debug Provenance**: Updated `segmentProgressSocketProvenance` to capture the segment-level ETA in `active_segment_eta_seconds` and raw segment startedAt in `selectedFields.started_at` for debugging and UI coordination without mutating job state.
- **Cleaned Up wsAudienceForType Classification**: Removed redundant classification checks for segment topics in `runtimeDebug.ts`, letting them fall back to standard non-queue/non-both `'chapter'` classification (verified as not queue and not both in tests).

### [Development build 2.0.4] - 2026-05-26

#### Highlights

- **Removed Synthetic 99% Segment Completion Blip**: Previous-segment completion events now emit `progress: 1.0` instead of the legacy synthetic `0.99`, preventing a completed segment from visually dropping back to 99% after the real `segment_saved` frame.
- **Expanded Chapter Editor Segment Progress debug payload**: Expanded the Segment Progress bar debug telemetry in useChapterStatus to capture the exact raw socket event kind, raw envelope frames, ignore lists, mismatched job flags, and exact render props passed to PredictiveProgressBar.
- **Improved Clipboard Copy Debug Payload**: Exposed `segmentProgressBarDebug` directly inside the `render` section of the clipboard copy JSON payload.
- **Persistent Segment Progress Telemetry**: Added `lastTelemetryRef` to ensure the debug state survives unmounting of the visual progress bar, clearly marking whether the telemetry is currently active or persisted after unmount.

### [Development build 2.0.3] - 2026-05-25

#### Highlights

- **Fixed Chapter Editor Segment Progress Highlights**: Resolved the segment progress highlighting mismatch by tying progress calculations strictly to the canonical segment progress source (without `liveBarSegmentProgress` fallback).
- **Added Standalone Rendering Span Support**: Enabled rendering of segment-local progress for standalone spans (spans not belonging to any batch) by mapping progress directly to the active span ID.
- **Prevented Silent Batch-Wide Progress Fallback**: Prevented rendering spans from silently falling back to batch-wide progress when `activeSegmentId` is provided but is not part of the active batch (ensuring mismatching spans remain 0% lit).
- **Expanded Clipboard Copy Diagnostics**: Added `activeSegmentRenderSource`, `activeSegmentResolvedToBatch`, `activeSegmentResolvedBatch`, and `canonicalSegmentProgressSource` to the copied debug snapshot in `ChapterEditorPage`.
- **Added ScriptView Debug Diagnostics**: Expanded the debug snapshot `useEffect` hook in `ScriptView` to record detailed per-span diagnostics (`spanId`, `spanIndex`, `textLength`, `litCount`, `showCursor`, `progressValueUsed`, `activeSegmentId`, `resolvedSource`) for both batched spans and standalone rendering spans.

### [Development build 2.0.2] - 2026-05-20

#### Highlights

- **Stabilized XTTS Progress and ETA Projection**: Fixed a bug where progress regressions inside the XTTS standard handler caused the projected ETA to jump erratically. The orchestrator helper's `_get_grouped_progress` calculation is now strictly monotonic by tracking and clamping to the maximum progress seen so far during a task dispatch run, and the database `update_job` ETA projection now correctly uses the clamped/monotonic progress value.
- **Increased Synthesis Read Timeout**: Increased the synthesis HTTP client read timeout (`_READ_TIMEOUT`) from 60 seconds to 300 seconds to prevent slow synthesis operations (e.g., long chapters or CPU/GPU load spikes) from timing out and failing jobs at the end of the run.
- **Added Monotonic Progress & Timeout Regression Tests**: Added unit tests to `test_state_rules.py`, `test_watchdog_progress_logic.py`, and `test_tts_client.py` verifying that database-level ETA calculations, log-listener progress reporting, and read timeouts are robust.
- **Added Caller Stack-Walking for Websocket Progress Traceability**: Updated `update_job` and `ProgressService` to accept and automatically resolve the true caller's stack frame via stack walking. Websocket payloads now include the calling backend function or trigger callsite as the `source` attribute, allowing full queue chatter and progress updates to be traced back during frontend diagnostics and debugging.
- **Fixed Premature Segment Progress Jump at Startup**: Resolved an issue where initial engine progress logs (like `[PROGRESS] 100%`) before the first segment started caused `active_segment_progress` to jump to `1.0` while `active_segment_id` was still `None`. Handled by restricting segment progress updates in the orchestrator helpers to only when an active segment is running, and implementing state normalization in `update_job` to force segment and batch progress values back to default when their respective IDs are `None`. Added a new regression unit test to verify this normalization rule.

### [Development build 2.0.1] - 2026-05-19

#### Highlights

- **Eliminated "finalizing" Job Status**: Sanitized all references to the legacy `"finalizing"` status throughout the backend. The database, orchestrator helpers, and progress service now automatically map any incoming `"finalizing"` status to `"running"` before persistence and websocket broadcasting.
- **Fixed Legacy Task Translation**: Fixed a translation bug in the legacy job shim (`_context_to_job`) where custom title and narrator metadata were not correctly mapped, resolving audiobook title fallback to filename during assembly.
- **Integration Test Robustness**: Made the audiobook assembly integration test robust to positional and keyword calling patterns.

### [Development build 2.0.0] - 2026-05-11

#### Highlights

- **Studio 2.0 Modular Architecture**: Migrated to a decoupled plugin-based architecture where engines (XTTS, Voxtral) operate as independent services through a unified bridge.
- **Unified Settings Experience**: Redesigned the Settings interface with dedicated tabs for General, TTS Engines, About, and API, featuring a schema-driven engine configuration system.
- **Engine Registry & Fallback**: Implemented a robust engine registry that supports both remote TTS Server plugins and local in-process fallbacks, ensuring reliability even when the server is unavailable.
- **Plugin Manifest Diagnostics**: Studio now validates the `studio_tts_manifest` contract and callable references for TTS plugins, surfaces parseable manifest errors as `invalid_config`, and keeps runtime plugin crashes isolated from healthy engines.
- **Plugin Developer Scenario Validation**: Studio now validates developer scenario fixtures before the Settings UI consumes them, returning actionable errors for malformed JSON, missing fields, and invalid scenario shapes.
- **Production Tally & Diagnostics**: Added real-time production statistics and runtime diagnostics to the About panel for better visibility into system performance and health.
- **Version Migration**: Completed the transition from the 1.8.x release line to the 2.0.0 baseline with consistent branding and metadata across all surfaces.
- **Global Queue UI Alignment**: Fixed a regression in the job history display where a colon was used instead of an arrow symbol, restoring consistency with validation tests and improving history legibility.

## [1.8.5] - 2026-04-06

### Highlights

- **Chapter Content Clears Now Save Successfully**: Fixed a bug where deleting all text in a chapter (or clearing its title) failed to save because the API layer coerced empty strings to `None`. The update endpoint now explicitly checks for field presence in the form data to ensure intentional "empty" updates are persisted.
- **Large Chapters No Longer Fail to Save**: Removed the `keepalive` attribute from the frontend's chapter save request, which was causing chapters larger than ~64KB to be silently blocked by browser payload limits.
- **Save Operations Are Now Instant**: Rewrote the database segment sync logic to use bulk insertion (`executemany`) instead of sequential inserts. Saving a massive chapter now completes in milliseconds instead of seconds.
- **Background Processes No Longer Stall the App**: Moved database bulk operations and text tokenization outside the global database lock, preventing the backend from freezing other requests (like progress polling) while a large chapter is saved.
- **Increased Text Analysis Ceiling**: Raised the limit on the text analyzer endpoint from 1,000,000 to 5,000,000 characters to better support massive document inputs.
- **Python Compatibility Cleanup**: Replaced modern union type hints (`|`) with `typing.Optional` and `typing.Union` in the core configuration and database modules, resolving startup crashes in environments running older Python versions.
- **Automated Regression Coverage for Empty Saves**: Added test cases to the backend suite to ensure that clearing chapter fields through the API remains functional in future updates.
- **Unified Onboarding Funnel**: Streamlined installation paths across all surfaces (Pinokio, wiki, README) to make the onboarding process clearer for new users.
- **Windows Architecture Hardening**: Implemented self-healing Python environment logic for Pinokio/Conda, hardened `run.ps1` for robust environment provisioning, and updated the Windows start script for better compatibility.
- **Demo Bundle Restoration Fix**: Fixed an issue on macOS/Linux where the demo bundle restore executed in the wrong directory context.

## [1.8.4] - 2026-03-31

### Highlights

- **Predictive Queue Progress Finally Feels Continuous**: Grouped chapter jobs now keep local progress motion between websocket updates, ETA corrections ease toward new checkpoints instead of hard-snapping, active bars keep width transitions enabled even for larger corrections, and the queue/project bars now stay aligned with weighted render-group progress instead of getting dragged around by a single active segment.
- **Progress Instrumentation Was Cleaned Back Out After Validation**: The temporary websocket/progress debug logging used to tune the predictive bar has been removed again, and the progress-bar component now includes comments documenting the intended floor-vs-motion behavior so future updates are less likely to accidentally reintroduce snapping.
- **Backend Helper Regressions That Broke Test Validation Are Fixed**: Audiobook metadata probing and ffprobe duration parsing now tolerate mocked subprocess output correctly, command-stream readers now handle both byte and string chunks, and the backend suite no longer fails the affected `list_audiobooks`, command-stream, and audio-duration tests because of hidden type assumptions.
- **Test-Safe Database Path Handling Is More Robust**: Database connections now resolve the current `DB_PATH` dynamically, and test-mode safety checks still block obvious production paths while allowing the temporary DB locations the repo’s isolated/surgical validation tests actually use.
- **Changed-File Push Validation No Longer Breaks On Deleted Frontend Files**: The changed-file pre-push validator now skips removed frontend paths before handing them to ESLint or related-test selection, so cleanup work like deleting debug helpers no longer aborts a push with `No files matching the pattern ...`.
- **Project And Chapter Voice Overrides Now Actually Persist**: Voice selection changes from the project page and chapter editor are now saved through the API, survive refreshes, and correctly clear back to the inherited default when you choose the default option again.
- **Fallback Voice Labels Are Much Clearer**: Default voice options now show the actual effective fallback voice in parentheses using the same display-name logic as the rest of the voice picker, so users can see what “Default Speaker” or “Use Project Default” will really use.
- **Voice Queue Labels Are Much More Descriptive**: Voice preview/rebuild jobs and other standalone queue work now carry clearer titles and engine-specific context instead of falling back to generic `System Task` / `Internal Process` labels, so the queue is easier to scan while voice work is running.
- **Chapter Queue Progress Is Less Jumpy And More Honest**: XTTS chapter jobs now fold live segment updates into whole-job progress instead of treating raw segment percentages like chapter percentages, so the global queue stays aligned with chapter completion while segment views can still show segment-level progress.
- **Chapter And Segment Progress No Longer Fight Each Other**: Websocket updates now separate chapter-level job progress from live segment progress, which lets the global queue follow whole-chapter completion while Performance cards track the currently rendering segment directly.
- **Chapter Progress Now Follows Actual Chapter Segments**: XTTS chapter jobs now weight progress by the real number of chapter segments being completed instead of by internal synth-group count, so queue/project overview progress behaves like `segment 2 of 4` even when adjacent segments are merged into one XTTS pass under the hood.
- **Voxtral Regenerate No Longer Gets Stuck Acting Like Play**: Regenerating a Voxtral preview now behaves like a true rebuild action, without trying to auto-play audio before the new preview exists or leaving the button stuck in a play-state UI.
- **Windows README Startup Is Much More Forgiving**: The PowerShell launcher now checks more standard Windows Python install locations before relying on the Pinokio/conda bootstrap path, a failed conda bootstrap no longer hard-aborts local installs that should fall back to a normal Python setup, the launcher/docs now match the app’s actual Python 3.11+ compatibility, and missing `npm` or `ffmpeg` now fails early with clearer install guidance instead of surfacing later as confusing runtime breakage.
- **XTTS Windows Reference Loading Is More Reliable**: XTTS voice conditioning now reads plain WAV reference clips without depending on TorchCodec’s FFmpeg DLL chain, and generated `sample.wav` previews are no longer accidentally reused as source training references during later renders.
- **Startup And First-Run Terminal Output Are Much Less Hidden**: The launcher, worker, and more one-shot subprocess paths now stop swallowing so much install, model-load, ffmpeg/ffprobe, and download output, which makes first-run XTTS setup and other long startup work much easier to follow from the terminal.
- **First-Run XTTS Downloads Are Easier To Understand**: Worker logging now surfaces more Hugging Face and model-download progress into the terminal, which makes long first-run setup look like active work instead of a silent stall.
- **PR Validation Is Faster Without Removing Main-Branch Protection**: The CI workflow now uses a quicker PR check path while still keeping full-suite backend and frontend validation available for mainline protection.
- **Frontend Voice-Workflow Tests Are Cleaner**: The focused `ProjectView` and `ChapterEditor` Vitest coverage now avoids React warning noise from test-only motion mocks and async tab loading, so regressions are easier to spot when these tests fail for real.

## [1.8.3] - 2026-03-30

### Highlights

- **Windows Startup And Pinokio Bootstrap Are Much More Reliable**: Fresh Windows installs now handle Python bootstrap, PowerShell argument passing, and XTTS subprocess output more safely, which fixes several startup and first-render failures that did not show up on macOS/Linux.
- **XTTS No Longer Rebuilds Its Environment On Every Launch**: The launcher now only resets the XTTS environment when it positively detects a stale legacy conflict instead of treating normal modern XTTS packages or generic probe failures as reasons to reinstall everything again.
- **Long First-Run XTTS Setup Is Much Easier To Understand**: Worker logging now surfaces more model loading, latent setup, synthesis start, segment start, and throttled render progress into the server terminal, so long prepare phases no longer look like silent hangs.
- **Direct Local Startup Is Less Fragile**: The launcher no longer hard-fails at startup just because `npm` or `ffmpeg` are missing from PATH when they are not immediately needed, which makes the README startup path work more cleanly outside the full Pinokio shell.

## [1.8.2] - 2026-03-30

### Highlights

- **Windows Startup Reliability Is Stronger**: Fresh Windows installs now handle Python bootstrap and XTTS startup more safely, which fixes several first-run failures that did not show up on macOS/Linux.
- **XTTS Environment Resets Are Less Disruptive**: XTTS startup is much less likely to thrash its environment on launch, and the path for detecting stale packages is more predictable.
- **XTTS First-Run Setup Is Easier To Understand**: Better terminal-side visibility now makes it clearer when XTTS is loading models, preparing caches, or beginning synthesis instead of looking like it has silently stalled.
- **Windows XTTS Subprocess Streaming No Longer Crashes**: XTTS jobs now avoid the Windows-specific subprocess pipe crash that came from Unix-style selector handling.

## [1.8.1] - 2026-03-30

### Highlights

- **Segment Repair And Playback Are Much More Trustworthy**: Displayed performance chunks now line up more closely across the frontend, backend, and playback flow, which fixes cases where generating one block could re-render the wrong block or play the wrong audio.
- **Project Render And Chapter Performance View Stay In Sync**: Full XTTS chapter renders now leave behind the same chunk audio that the chapter Performance tab expects, so opening a rendered chapter no longer immediately asks to regenerate blocks that were already produced.
- **Chapter Editing Invalidates Less Audio**: A local sentence edit now preserves later unchanged segment audio when it is still valid, while still invalidating shared chunk audio when a changed sentence would make that chunk stale.
- **Patch-Line Stability Sweep**: This release rolls up the smaller UX, queue, chunking, and segment-state fixes discovered after the 1.8.0 launch into a safer patch release.

## [1.8.0] - 2026-03-30

### Highlights

- **Engine-Per-Voice Is Now Production-Ready**: XTTS stays local-first, Voxtral remains an optional cloud engine behind Settings, and mixed-engine chapters now render through displayed performance chunks instead of fragile sentence-by-sentence artifacts.
- **Much Clearer Segment Workflow**: Performance and Production cards now show visible segment numbers, generated blocks render and play by displayed chunk, and queued segment jobs now carry titles like `overview: segment #13` so the global queue points to the exact block being processed.
- **Queue And Progress Recovery Hardening**: Queue refresh can now recover missing in-memory jobs and orphaned rows without an app restart, chapter-side cards track the active queued/running segment group more reliably, and preparing/running visuals behave more consistently across XTTS and Voxtral jobs.
- **Safer Cleanup And Chapter Deletion**: Chapter deletes now move associated text and audio artifacts into a project-level trash folder, chunk audio cleanup covers both legacy `seg_*.wav` and modern `chunk_*.wav` outputs, and ffmpeg helper manifests no longer leak stray `out_*.list.txt` or metadata files into the repo root.

## [1.7.0] - 2026-03-26

### Highlights

- **Best New-User Starting Point Yet**: This release is the first release line intended to feel clean for brand-new users from clone to first project, with launcher scripts, startup docs, chapter generation, voice portability, and download behavior all aligned.
- **One-Command Startup on macOS/Linux and Windows**: Added a real `run.sh` bootstrap flow, a Windows `run.ps1` launcher, and startup logic that can repair stale XTTS environments automatically when older conflicting Coqui packages are present.
- **Starter Voice Support**: Voice profiles with `latent.pth` and preview audio now remain usable without bundling every original sample wav, which makes lightweight starter voices practical to ship with the repo.
- **Narrator and Mixed-Voice Generation Fixes**: Fixed narrator generation in the chapter Performance tab and full mixed-voice chapter rendering when voices rely on latent-only conditioning instead of raw wav samples.
- **Clearer Chapter Queue UX**: Chapters with partial segment progress but no final chapter render now use `Complete` instead of `Rebuild`, so users are not warned about deleting audio when they only want to finish missing work.
- **Cleaner Audiobook Downloads**: Audiobooks can still keep unique internal filenames on disk, but downloads now use a cleaner title-based filename for the user.

## [1.6.0] - 2026-03-25

### Highlights

- **Safer Chapter Editing and Rebuild Flow**: Chapters that already have rendered output now use a clearer rebuild flow, including better destructive warnings, a `Rebuild` label when queueing would replace existing audio, and stale chapter audio that remains visible until you intentionally rebuild or reset.
- **Zero-Issue Security Hardening**: Completed a large CodeQL and filesystem hardening pass that reduced code scanning issues to zero, tightened path and file handling throughout the app, reduced stack-trace exposure in API responses, and improved trusted-root/trusted-enumeration behavior across project, chapter, and voice operations.
- **More Reliable Queue and Segment Recovery**: Stale segment `processing` states are now cleaned up automatically when no active job or queue item exists, queue/rebuild behavior is more predictable after interruptions, and chapter state recovery is more consistent after edits and partial generation.
- **Clearer Voice and Variant Handling**: Voice profile normalization and default variant handling are more robust, frontend variant labeling is more consistent, worker-side profile lookup is more resilient, and empty-sample validation now prevents invalid preview or rebuild attempts earlier.
- **Much Stronger Project Presentation**: The README, wiki, and live showcase were substantially upgraded to better explain Audiobook Studio’s local-first value, including a fair comparison with hosted voice generation, a practical full-length audiobook cost breakdown, and a significantly more polished mobile showcase experience.

## [1.5.1] - 2026-03-19

### Highlights

- **Queue, Progress, and Resume Flow**: Queueing now gives immediate optimistic feedback, then re-syncs after a short delay so fast-finishing chapters do not get stuck showing `processing`. Chapter and queue progress bars once again animate from live timing data, short segment bars linger long enough to visibly reach 100%, and Listen playback resumes only the segment you clicked instead of automatically prefetching the next group.
- **Voice Profile Safety and Clarity**: Empty voice profiles can no longer enqueue failing preview/rebuild jobs, failed voice jobs now mark the queue entry as failed, and production voice selection now prefers the intended base/default profile before falling back to variants. Variant labels are also shown more clearly throughout the UI, with base profiles using `Default` and existing drifted speaker metadata being repaired automatically.
- **Consistent Voice UI Behavior**: The voices screen now uses one hover language across play, speed, script, move, samples, and delete controls, with delete keeping the destructive treatment and the other actions sharing the app’s standard subtle hover state.
- **Production Editing and Stability**: Production queueing now keeps you in place with a clear queued/rebuild flow, duplicate generate clicks are ignored while segments are already pending, and chapter text edits invalidate stale audio more conservatively so shifted text does not keep old file links alive. The backend also gained stronger regression coverage, safer SQLite migration handling, faster XTTS cache checks, and a leaner compatibility layer.

## [1.5.0] - 2026-03-19

### Highlights

- **Portable Voice Profiles**: Voice profiles now travel with their latent cache and preview assets, so renaming or moving a voice keeps it intact instead of generating a new `.pth` file.
- **Shareable Voice Bundles**: Voice profiles can be exported and imported as a single bundle, which makes it easier to move voices between app users.
- **Faster App Load**: The home, projects, and jobs views now return quickly on first load instead of waiting on cleanup work or background reconciliation.
- **Consistent Voice Previews**: Voice builds now standardize on `sample.mp3` for smaller, more consistent preview playback.
- **Voice-Friendly Queueing**: Project pages now preselect an available voice profile so chapter queuing works without requiring extra setup.
- **Safer Queue Routing**: Chapters now use the segment-bake path only when there is already segment audio to assemble, avoiding immediate stitch failures on unrendered chapters.
- **Resume-Friendly Requeueing**: Re-queuing a chapter now keeps already-rendered segment progress intact so partial chapters can pick up where they left off.
- **Immediate Stale-Audio Cleanup**: Editing chapter text now clears old chapter audio and removed segment files right away so the project list and performance views stay in sync.
- **Shift-Safe Segment Sync**: When chapter text changes in the middle, all later segments now rebuild instead of inheriting stale audio from an earlier grouping.
- **Listen-and-Resume Playback**: Clicking Listen on a missing segment now shows active generation progress and automatically starts playback as soon as the render finishes.
- **Live Segment Progress**: Chapter and queue progress bars now reflect the active segment progress reported by the worker, so websocket updates are visible while a chapter is rendering.
- **Zero-State Progress Bars**: Progress bars now stay at 0% until a job is actually running, so queued/preparing jobs no longer jump ahead before rendering starts.
- **In-Page Queueing**: Queueing a chapter now keeps you on the chapter page so you can watch the segments render in place.
- **Safe Requeue Confirmation**: Fully rendered chapters now ask for confirmation before requeueing so you don’t accidentally wipe complete audio.
- **Clearer Rebuild Action**: Completed chapters now label the primary action as `Rebuild`, making it obvious when the button will clear and regenerate existing audio.
- **Clear Queue Feedback**: Queue actions now show an immediate inline success hint and synced `Queued` / `Rendering` badges in both the editor and project views.
- **Simplified Performance Controls**: Removed the redundant chapter bake button from the performance view and kept the queue flow as the single path for rendering missing segments.
- **Stronger Regression Coverage**: The backend test suite now exercises real state changes, queue behavior, and request flow, not just response codes.
- **Operational Guardrails**: Cleanup failures now surface as warnings, the SQLite migration path uses a safer transaction flow, and stalled tests fail fast instead of hanging silently.
- **Fast Voice Cache Checks**: XTTS voice profile fingerprints now use file metadata instead of reading full sample contents, which keeps latent validation lightweight for larger voice libraries.
- **Leaner Compatibility Layer**: Removed obsolete route aliases and legacy wrappers while keeping the compatibility shims that the current frontend still uses.

## [1.4.3] - 2026-03-18

### Highlights

- **Scoped File Access**: Audiobook, voice-profile, and analysis-report file handling now stays inside the intended project or voice directories before any disk access occurs.
- **Traversal Regression Coverage**: Added tests that exercise the new containment checks for audiobook deletion, voice sample deletion, and analysis report paths.
- **Reliable Job Reconciliation**: Job reconciliation now normalizes chapter text names to their stem before output lookup, preserving legacy/project-aware sync behavior while still rejecting traversal-style inputs.

## [1.4.1] - 2026-03-17

### Compatibility & Security

- **Legacy Route Restoration**: Reintroduced compatibility wrappers for the legacy API surface, including settings, chapter reset, preview, and delete flows, so older integrations and tests continue to work against the refactored routers.
- **Path Traversal Hardening**: Added filesystem boundary checks to legacy file-handling endpoints so chapter and voice-related operations stay inside their intended directories.
- **Schema Tightening**: Constrained the bulk segment-status update payload to valid chapter audio states to prevent invalid transitions from entering the database.

### Test Infrastructure

- **Test Isolation**: Switched API test modules to delayed client fixture initialization so environment setup completes before application imports resolve configuration.
- **Monkeypatch Hygiene**: Updated path-sensitive tests to use `monkeypatch`-driven overrides, preventing cross-test leakage from global directory changes.
- **Queue Contract Alignment**: Corrected queue tests to target the modern `/api/processing_queue` endpoints and use the proper reorder method.

### Performance & Stability

- **Status-Aware Progress**: Fixed a bug where the progress bar would animate prematurely during the model preparation phase; it now holds at zero until rendering actually begins.
- **Startup Resilience**: Enhanced queue reconciliation on server startup to correctly recover jobs stuck in 'preparing' or 'finalizing' states.
- **Improved Cleanup**: Hardened the audio segment cleanup logic to ensure stale files (including rogue segments) are thoroughly removed when re-queuing or clearing audio.

### Fixed

- **API Reliability**: Corrected the response contract for the queue mass-delete endpoint to return the `cleared` count expected by the test suite.
- **WebSocket Optimization**: Removed obsolete `log` fields from background broadcasts to reduce network overhead and improve UI responsiveness.
- **Cleanup Visibility**: Replaced silent cleanup failures with structured warnings, hardened UUID profile resolution, and made the voice-building UI clear stale state once the server job snapshot goes empty.
- **Surgical Audio Invalidation**: Changed segment-edit and segment-reset flows to clear only the affected chapter outputs and edited segment files instead of wiping every segment in the chapter.
- **Coverage Goal Met**: Raised backend test coverage to clear the project’s 80% threshold again after the API refactor work.

## [1.4.0] - 2026-03-13

### Architecture

- **Code Modularization**: Reorganized the backend into a `routers/` pattern for better maintainability and faster navigation.
- **Standardized Rules**: Added an engineering rules router to enforce code quality and file size limits for future development.

### Performance & Stability

- **Non-blocking I/O**: Optimized file system interactions within the API layer to support higher concurrency.
- **Robust Analysis**: Integrated `sanitize_for_xtts` directly into the analysis pipeline to ensure "What You See Is What You Get" metrics for audiobook generation.
- **Structured Response Models**: Implemented Pydantic models for all major routes to provide a strict and documented API contract.

### New Features & Fixes

- **Global Queue ETA**: Added an "Approx. X minutes remaining" badge to the processing queue header that tracks cumulative work across all active and queued tasks.
- **Reliable Queue Reordering**: Fixed a timestamp inversion bug and implemented in-memory synchronization, ensuring the background worker strictly follows the UI priority.
- **Enhanced Progress Visuals**: Smoothed progress transitions to 2s ease-in-out for a more fluid and premium interface experience.
- **Locked-in Test Suite**: Added 11 regression tests covering ETA calculations, database joins, and in-memory queue synchronization logic.

### Security

- **Path Sanitization**: Implemented robust path traversal protection using `Path.resolve()` and `is_relative_to()` to prevent unauthorized file access.
- **Input Hardening**: Added stricter validation for text inputs and chapter file paths to prevent resource exhaustion.
- **Granular Exception Handling**: Refined the error handling logic to provide more descriptive feedback with specific HTTP status codes (403, 404, 422).
- **Safe Roots for File Lookups**: Scoped chapter, upload, and audio-path helpers to trusted root folders so user-controlled paths are normalized before disk access while preserving legitimate subdirectories inside those roots.

### Quality Assurance

- **Expanded Test Suite**: Added `test_api_analysis_extended.py` and front-end unit tests for the `StatusOrb` and `ScriptEditor` components.
- **Full Regression Testing**: Verified 100% pass rate across the entire test suite (181 tests) after the backend refactor.

## [1.3.0] - 2026-03-06

### Added

- **Integrated Status Orbs**: Replaced satellite dots with a cohesive, integrated outer ring for M4A and MP3 status.
- **Assembly History Redesign**: Overhauled the export list into a neutral "receipt" style timeline with per-item duration and storage totals.
- **M4B Duration Extraction**: Now extracts duration and title metadata using `ffprobe` for precise assembly information.
- **Safe Deletions**: Implemented descriptive confirmation modals for audiobook exports that include filename and creation date.

### Fixed

- **Pixel-Perfect Orbs**: Stabilized interior orb icons (Refresh, Alert, Error) with absolute centering to prevent "jumping" on hover.

## [1.2.0] - 2026-03-05

### Added

- **Status Orb Context Actions**: The chapter status orb now provides intelligent single-click actions based on its current state (e.g., "Rebuild Audio", "Queue Remaining").
- **Chapter Row Highlighting**: Implemented a subtle "row association" highlight (tint + outline) for chapter rows that persists while context menus are open.
- **Floating Drag Handle**: Replaced the permanent vertical grip with a compact, floating handle that appears on the left edge of the row only during hover, reclaiming horizontal space for titles.

### Fixed

- **Respect "Produce MP3s" Setting**: Fixed a bug where MP3 files were always generated regardless of the user preference.
- **Action Menu State Persistence**: Improved state tracking in `ActionMenu` to ensure row highlights remain active during menu traversal.

## [1.1.0] - 2026-03-05

### Added

- **Incremental M4B Assembly**: Implemented a caching system for chapter audio. Each chapter is now pre-encoded to `.m4a` format and cached; subsequent audiobook compilations skip encoding for unchanged chapters and perform a lossless concatenation, significantly reducing assembly time for long books.
- **M4B Browser Enhancements**: Restored and improved the M4B history view with cover thumbnails and a new kebab menu.
- **Chapter Selection "Select All"**: Added a "Select All" / "Deselect All" button to the project assembly view for easier chapter management.

### Changed

- **Optimized Deletion**: The audiobook delete feature now also cleans up associated thumbnail files and cached `.m4a` chapter encodes.

### Fixed

- **Assembly History UI**: Fixed a rendering error in `ProjectView` where assembly history would crash if the API returned a null result.
- **Linting & Tests**: Resolved remaining backend linting errors (E731) and verified 100% pass rate for both frontend and backend test suites.

## [Voice Lab Update] - 2026-03-02

### Added

- **Accordion Voice List**: Upgraded the Voices list to an accordion behavior where opening one Voice card automatically collapses others.
- **Unified Voice/Variant Model**: Standardized all narrator cards to follow a clear "Voice" (identity) and "Variant" (style) hierarchy.
- **Mini-Expansion Indicators**: Added a rotating chevron overlay and a "need update" indicator directly on the Voice avatar for a cleaner, more intuitive header.
- **Deep Deletion**: Implemented a "Delete Voice" action that cascades from the database to clean up all variant folders and original samples on disk.
- **Intelligent Auto-Expansion**: The Samples section now auto-expands when a variant has no audio and auto-collapses once built for a frictionless setup experience.
- **Variant Count Badge**: Displayed a variant count in the card header for voices with multiple stylistic variations.
- **Smart Variant Selection**: Selecting a variant tab in a collapsed card now automatically expands the card to show its details.
- **Streaming Build Status**: Added a "BUILDING..." status label that persists from rebuild click through sample generation for better real-time feedback.

### Changed

- **Terminology Normalization**: Migrated all internal and user-facing terms to "Voice" and "Variant" for consistency across the application.
- **Header Refresh**: Cleaned up the Voice card header by moving secondary controls (Speed, Script, Rebuild) into the expanded variant view.
- **Reversed Kebab Styling**: Updated the `ActionMenu` trigger to use a white background with a grey hover effect for better contrast.
- **Contextual Management**: Optimized the audio sample list by hiding delete buttons until row-hover, reducing visual noise.
- **Seamless Rebuild UX**: Eliminated status "flickering" during voice regeneration by maintaining building state until the preview is ready.

### Fixed

- **API Robustness**: Corrected backend endpoint returns and ensured cross-platform path handling for speaker profiles.
- **Unit Test Sync**: Updated all frontend unit tests to reflect the new DOM structure and interaction patterns.
- **Duplicate Voice Prevention**: Automated the creation and linking of profile directories when new speakers are added, ensuring immediate synchronization between the DB and disk.

---

[[Home]]
