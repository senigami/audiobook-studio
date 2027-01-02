# Site Shell & Book Pipeline

```
spec_version: 1.36.5
status: active
created: 2026-06-13
updated: 2027-01-02
sources:
  - frontend/src/app/App.tsx
  - frontend/src/app/layout/AppShell.tsx
  - frontend/src/app/layout/NavRail.tsx
  - frontend/src/app/layout/TopBar.tsx
  - frontend/src/app/layout/ToolbarActions.tsx
  - frontend/src/pages/ProjectLibrary/
  - frontend/src/app/layout/BookToolbar.tsx
  - frontend/src/app/QueueDrawerHost.tsx
  - frontend/src/app/queueDrawerStore.ts
  - frontend/src/app/layout/navData.ts
  - frontend/src/pages/Settings/SettingsRoute.tsx
  - frontend/src/pages/Engines/EnginesPage.tsx
  - frontend/src/pages/Integrations/IntegrationsPage.tsx
  - frontend/src/app/layout/recentBooks.ts
  - frontend/src/help/
  - frontend/src/pages/Help/
  - frontend/src/components/layout/Layout.tsx
  - frontend/src/pages/Book/
```

> **TL;DR:** The app shares one standard shell for every page, and book work lives in routed stages under `/book/:bookId/...`. Global chrome belongs in the shell; book workflow belongs in the stage routes; legacy deep links redirect into the book pipeline instead of owning their own page chrome.

## Changelog

| Version | Date       | Change |
|---------|------------|--------|
| 1.36.5 | 2027-01-02 | **Casting Call accepts run one at a time.** A refused accept removes a character it created only when no line uses it, checked and deleted in one step, so it never clears a speaker saved from another window. |
| 1.36.4 | 2027-01-02 | **A cast save is all or nothing, and large ones are quick.** Accept, and every script-view assignment save, writes all of its splits, paints and joins in one transaction: an error leaves the chapter and the cast as they were. 2,001 quotations inside sentences take about a second (was over a minute). |
| 1.36.3 | 2027-01-02 | **Casting Call accepts a whole chapter; Audition keeps what was clicked.** Accept takes up to 50,000 suggestions in one request (was 2,000). An audition sends the line, text and voices captured at the click (also through the cloud confirm), a late answer never shows under another line, and Use applies to the line the take was rendered from. |
| 1.36.2 | 2027-01-02 | **A Casting Call suggestion id carries its name (#429).** When the tag is rewritten elsewhere before Accept, the old suggestion is skipped instead of assigning a speaker the person never saw. |
| 1.36.1 | 2027-01-02 | **Done on a margin note can be undone (#450).** Section 3.2: the note leaves at once and is deleted when the Undo toast closes. |
| 1.36.0 | 2027-01-01 | **Listening notes sit in the margin (#450).** Section 3.2: the notes list leaves the inspector, which keeps the pins and the note field. When the canvas is at least 720 px wide each note is a card level with its line (pushed down so cards never overlap); narrower, the cards are a list under the text with no line. Choosing a card marks its sentence (tint and underline), jumps the audio there and, beside the text, joins sentence and card with a smooth red cubic curve. The chosen card holds "Render again" and "Done" (which removes the note); Escape lets go. Noted lines are tinted and their accessible name ends "has a note". No API change. |
| 1.35.0 | 2027-01-01 | **Casting Call is shown in the chapter text (#429, #810).** The checkbox lists are replaced by the chapter's lines with each suggested quotation marked in its speaker's colour; a quotation that needs review has a dashed outline and the word "Unsure" and is left out of Accept. Activating a quotation opens a dialog with the likely speakers first (`likely`, at most three), "No one", and "Other…" (the rest of the cast, or a typed name). The inspector lists speakers with line counts and holds Accept, "Next unsure line" and Cancel (back to Cast). Casting Call is offered at phone width too. The suggestions payload is `version: 2`: `basis` is `text` or `pronoun` (or the stored value for an unsettled line with no tag), `unsure` is now `needs_review`, `name` is null for such a line, and `pronoun` and `likely` are added. Accept takes `choices` (`{ suggestion_id: { character_id } or { name } }`, name 80 characters at most); a suggestion that needs review and has no choice is skipped, accepted lines are stored with basis `you`, and a line whose stored basis is `you` is never offered. A line stored as needing review is listed even without a dialogue tag. |
| 1.34.1 | 2027-01-01 | **Casting Call review fixes (#429).** An accept answered with `409` also removes the characters it had just created, so a refused accept leaves the cast as it was. A name is read only from the start of a word, may start with an accented capital, and a possessive after the verb ("said Marcus's brother") names nobody. |
| 1.34.0 | 2027-01-01 | **Casting Call suggests a cast from dialogue tags (#429).** Casting Call is now a real tool under Tools in More, for everyone on a desktop width. `GET /api/chapters/{id}/casting-suggestions` answers `{ version: 1, characters: [{ name, character_id, line_count, unsure_count }], lines: [{ id, segment_id, start_offset, end_offset, quote, name, basis, unsure }] }`, worked out fresh each time by rules alone (`app/domain/text/casting_call.py`): a quotation gets a speaker when the narration right after it reads "said Name" or "Name said", or the narration leading into it does and ends in a comma or colon; the tag may be the neighbouring line but never across a paragraph break. A pronoun tag ("she said") falls back to the last speaker named and is `unsure`. A quotation with no tag gets nothing. No model, no download, no network call. A line that already has a character or a voice is read for context and never offered. The tool lists one inset group per suggested character (a "New" or "In cast" capsule, a tick for the whole character) with a ticked row per quotation; unsure rows start unticked with an "Unsure" capsule. Nothing is written until **Accept N lines**: `POST /api/chapters/{id}/casting-suggestions/accept` (`{ suggestion_ids }`, JSON only) works the suggestions out again, skips any id no longer suggested, creates only the characters the accepted lines need (matching an existing name, alias or single name word first), and saves through `save_script_assignments` with the revision it read, so a chapter that changed in between answers `409` and nothing is assigned. A quotation inside a sentence is assigned as a range, so the tag words stay with the narrator. Emotion and cue suggestions and any AI model are not part of this: they wait on the AI casting proposal. |
| 1.33.0 | 2027-01-01 | **Listening notes are kept by Studio, with their line and time (#450).** A note written in Listen is saved through `POST /api/chapters/{id}/notes` (`{ segment_id, text, position_seconds }`, JSON only, text 2,000 characters at most) with the line it was started on and, when the chapter audio is loaded, the time in it; a line can hold several notes. `GET /api/chapters/{id}/notes` answers `{ version: 1, notes }` in reading order and `DELETE /api/chapters/{id}/notes/{note_id}` removes one. Each note row shows "Line N · m:ss" and offers **Render again**, which calls `POST /api/chapters/{id}/notes/{note_id}/rerender`: that hands the one line to the line render route Revise uses (`POST /api/segments/generate`), records the job on the note, and the row then shows a "Sent to render" capsule. No new job kind, status, event or queue display. A note whose line has left the chapter reads "Line removed" and can only be deleted (`409` from the render route). Notes written before this lived in the browser; Listen hands them to Studio once, and one Studio refuses stays in the browser. Notes are plain text and store no cue. Pins stay session-only. Storage: `data-model.md`, `chapter_notes`. |
| 1.32.2 | 2027-01-01 | **The row ring moves during a render (#770).** On a `segments.lifecycle` frame for a chapter of the open book, the page fetches that chapter and takes only its finished and total line counts; one request at a time per chapter, and a full reload that lands first wins. The ring used to stay at its value from before the render until the job ended. |
| 1.32.1 | 2027-01-01 | **The row capsule agrees with a full ring (#778).** When every line is rendered and the chapter has no finished file, the plain status reads "Ready to stitch", the ring's own words, in place of "Not rendered". The wording is the ring's, pending owner review. |
| 1.32.0 | 2027-01-01 | **Render changes on a changed chapter (#475).** A chapter whose text is newer than its render (the Changed capsule) and that still has rendered lines gets **Render changes**: in the chapter row's menu on Contents above Render chapter, and in the chapter workspace's More menu while Cast is the mode and no render is active. It queues the chapter without force, with no confirmation, so the reuse gate (`queue-jobs.md` §3.7) renders only the lines that lost their audio. Render chapter and Rebuild are unchanged and still ask before they force a full render. The queue, its slide-out and the progress display are untouched. |
| 1.31.0 | 2027-01-01 | **Pronunciation: scope, fix from the text, test render (#428).** The add form in the Pronunciation panel gains an **Applies to** menu (This book, This series when the book has a series, All books) and a **Hear it** button (also on a row being edited) that renders the respelling in the book's voice as a scratch preview and plays it; a cloud voice asks first. Rows from a wider scope carry a Series or All books capsule; a row a closer entry overrides is greyed with a note. In the chapter workspace, selecting a word or short name (40 characters at most, one line) in the text adds **Fix pronunciation of "word"** to More, which opens the panel with the word filled in and the respelling focused. Storage and precedence: `data-model.md` 1.40.0. |
| 1.30.0 | 2027-01-01 | **Audition tool (#430).** The chapter workspace's More menu lists **Audition** under Tools for everyone on a desktop width (the other tool slots stay developer-only). The canvas lists the chapter's spoken lines as a pick list; the inspector holds the voices to compare (2 to 4, a Cloud capsule on a voice whose engine is a cloud engine), the Audition button, and the takes, each with Play and Use. `POST /api/audition` (`{ text, voices, allow_cloud }`, JSON only, text 500 characters at most) queues one scratch render per voice and answers `{ results: [{ voice, job_id, audio_url, cloud }] }`. With a cloud voice and no `allow_cloud: true` it queues nothing and answers `409 { status: "confirm_cloud", cloud_voices }`; the tool then asks in a dialog and sends again only on a yes. Any unusable voice refuses the whole request. Picking another line drops the takes, so Use always lands on the line that was heard. Use saves the voice on that line alone through the script assignments route, keeping its character. The takes never become chapter audio (`queue-jobs.md` 1.48.0). |
| 1.29.29 | 2027-01-01 | **Book templates (#446).** The Book stage has a Templates group under the book card: each saved template is a row with a Delete button, and "Save this book as a template" asks for a name in place. The New book sheet shows a "Start from" picker when at least one template exists; choosing one fills an empty Series and Author and creates the book through `POST /api/templates/{id}/projects`. Templates load when the sheet opens, not with the Library. File format: `data-model.md`, Book templates. |
| 1.29.28 | 2027-01-01 | **Insights pane (#449).** Settings gains an Insights pane at `/settings/insights`, between Outside apps and About. It reads `GET /api/system/insights` (`insights_version: 1`): audio, words and chapters produced from chapters whose audio is done; render speed by engine and use by voice from the render samples, engine checks left out, so at most the 180 days the samples are kept. A speed that was never measured reads "Not measured". An engine's speed counts only the renders whose audio was measured. A failed read answers 500 and the pane says the figures could not be read; it never shows zeroes in their place. The figures are computed from the local databases and the route makes no network call. |
| 1.29.27 | 2027-01-01 | **Repeated words and an empty Undo in Cast (#749).** When the clicked line has changed and the text before it has changed too, a paint on words that appear more than once in the chapter is refused with the usual message, because position alone could pick another copy. Undo of a removal that took no cue away (another tab removed it first) says "Nothing to undo". |
| 1.29.26 | 2027-01-01 | **The production tally leaves out engine checks (#755).** `get_render_stats` skips samples of type `verification`, so a new install shows no words before anything is rendered. Calibration still reads them. |
| 1.29.25 | 2027-01-01 | **An unanswered offer has its own slot (#802).** Unsaved words that are only offered ("Bring them back") are kept apart from the current draft, so typing something else and leaving keeps both. Accepting the offer makes it the draft. |
| 1.29.24 | 2026-12-31 | **One message at a time (#737).** On a phone, and while a cue editor is open, only the newest message shows; the editor keeps the place it opened in. The bottom player names a single line by its number (#761). Side panels inside a page are named sections and headings run in order (#719). |
| 1.29.23 | 2026-12-31 | **A play message never moves the text.** Write shows it in the header row, Revise under the line over the gap (the mouse passes through it), and Revise's editor in the status's place. A server that refuses a line's audio with a `message` has that message shown. |
| 1.29.22 | 2026-12-31 | **Unsaved Write text is kept (#732, #733, #774, #777).** Text not known to be saved stays in the browser until it is. Opening the chapter shows it when the stored text has not moved on, and offers it when it has. A left chapter's text is sent every 2 seconds until Studio answers. After Cancel in the Play dialog nothing is sent on leaving. The browser asks before closing while an edit cannot save by itself. The status bar reports Write's real save state. |
| 1.29.21 | 2026-12-31 | **Cast faults (#694, #706, #710, #750, #753, #775).** A line or sentence paint joins the pieces it repaints with same-voice neighbours in the same sentence, as word paints do. Leaving Cast also renders a line painted or joined while a render was being sent, and a cue an Undo put back. The browser asks before the page closes while paints are waiting. The selection button opens below the words when there is no room above, and follows them when the text column changes width. |
| 1.29.20 | 2026-12-31 | **Listen follows the saved line times (#789).** The highlight and clicking a line use the timing saved with the render; the share-of-letters estimate is only for a render with no saved timing, and inside lines rendered together. |
| 1.29.19 | 2026-12-30 | **Text width slider in the chapter editor (#773, owner-approved mockup).** The text runs from the 62ch reading column to all the room there is, 50 percent by default. Play hangs in the margin. |
| 1.29.18 | 2026-12-30 | A chapter opened while Studio restarts loads by itself once Studio answers, so it can be saved without a reload. |
| 1.29.17 | 2026-12-30 | Welcome shows no status chip while engines load and follows the first engine check. At 768px and below, Publish lists each assembly as a card in a list with 44px Download and Delete, and the Cast add-character form stacks. |
| 1.29.16 | 2026-12-30 | **The status orb is back on the Contents row,** between the number and the title, with its segment ring. 1.28.0 had removed it. |
| 1.29.15 | 2026-12-30 | Removed pointers to the deleted planning folder; no contract change. |
| 1.29.14 | 2026-12-30 | **Leaving Cast renders only lines a saved paint changed**, kept from each save's reply, so an edit or paste in Write renders nothing extra. **A chapter that is blank on the server shows blank:** the box outlasts it only with what was typed in this visit or held from the new-chapter draft. |
| 1.29.13 | 2026-12-30 | **Text saves never wait for paints** (withdraws that part of 1.29.11 and 1.29.12). Write saves, undoes and closes as it did before. A paint still waiting when the text saves is refused by the server, and the message names its words. Loading the script and Write's line buttons still wait, 10 seconds at most. |
| 1.29.12 | 2026-12-30 | **The wait for left-behind paints is limited.** Loading a chapter's script and saving its text wait 10 seconds at most; a paint refused after that is named. A closing or hidden page sends a waiting text save at once, newest text only, with keepalive. Leaving Cast renders only lines whose change the server has, by the lines last read or saved. A deleted chapter or project gets no render call and no failure message. |
| 1.29.11 | 2026-12-30 | **Waiting paints are saved after Cast closes.** A mode or chapter change sends them on, each to its own chapter and never to the screen of another. Reading that chapter's script, and saving its text, wait for them. Leaving Cast renders once, after the last save. A later failure still names the words, and the chapter when it is not the open one. A closing page keeps only the save already on its way (keepalive); paints behind it are lost. |
| 1.29.10 | 2026-12-30 | **Only painting keeps a press.** Words, lines, paragraphs and the cue marker survive a redraw, when released over the script; every other button uses the browser's click. The press is kept until its click, so a redraw between the release and the click loses nothing, and Cast shows Saving until no paint is waiting. The save failure message stays 10 seconds, names each lost paint once, five at most, then "and N more". |
| 1.29.9 | 2026-12-30 | **A press survives a redraw.** A paint, Match Voice, Play, Generate or cue press (narrowed in 1.29.10) whose line is redrawn before release still happens once. The save failure message names every lost paint by its first four words. The conflict message offers only OK. |
| 1.29.8 | 2026-12-29 | **The cue editor and selection keep what was seen.** Both save to the words that were on screen when they opened, even after a redraw. A cue on several lines writes none when the words of one are already gone, and its Undo stays when any line of the removal saved. |
| 1.29.7 | 2026-12-29 | **Paints made before a redraw.** A paint, cue or stage direction is matched by position and words from the lines the person saw to the newest saved lines, also when nothing is in flight. Lost paints stay named until a newer one saves, a failed cue removal shows no Undo, the conflict message asks for no reload, and a partly failed or skipped cue Undo reads the chapter back and says so. |
| 1.29.6 | 2026-12-29 | **Undo of a removed cue** puts it back only on the words it was removed from, wherever they are now, and skips a line that has a newer cue or is a stage direction. A read-back is never replaced on screen by an older save reply. |
| 1.29.5 | 2026-12-29 | **Waiting cue changes keep the rest of a line.** A waiting cue add or removal sets only the cue on each current line and skips a line that has since become a stage direction. A waiting voice over a stage direction removes the mark and nothing from other lines. A failed multi-line paint names every dropped line, Undo of a cue removal restores split pieces for whole lines too, a failed removal says to remove it again, and a sound or other non-speech line keeps its kind when its cue is removed. |
| 1.29.4 | 2026-12-29 | **Waiting cues and conflicts.** A cue change changes only the cue: once lines may have moved it goes to each current line under its words with that line's own voice. A revision conflict sends nothing that was waiting. Save failed clears only when a paint made after the failure saves, the message stays 10 seconds and names a cue, a voice or both, and if the chapter cannot be read back the last saved lines are shown. |
| 1.29.3 | 2026-12-29 | **A failed Cast save is never sent again.** This replaces the Try again and kept paints in the two rows below. The chapter is read back, the message names the words to paint again, and the status says Save failed until a save works. Paints still waiting are matched to the newest lines. Next unrendered chapter uses the same rendered rule as Contents. |
| 1.29.2 | 2026-12-29 | **Kept paints and one rendered count.** A later paint replaces whatever it covers in a kept, unsent paint, so Try again cannot undo it; a paint refused with 409 is never kept. The header and the Contents page count a chapter as rendered only when it has its own finished audio. |
| 1.29.1 | 2026-12-29 | **Saves and new chapters.** A failed Cast save says so, keeps the status at Save failed and offers Try again when the same paint can be sent; a paint whose words are gone is named. A blank chapter shows its text box before the server answers, and keeps the text if adding fails. Write drops Render error as soon as the line retry lifts it. Settings never lists a pass-through engine as default. |
| 1.29.0 | 2026-12-29 | **Small fixes before 2.0.** The Queue page shows **Needs attention** (one row per chapter with a failed render or line, three newest then Show all; never in the slide-out). Phone Contents rows say their status in the subtitle. A blank chapter takes typing at once. Write says Rendering during a chapter render. Every rebuild question reads "Render this chapter again? This replaces the finished audio." A quick paint in Cast that waits is matched to the newest lines by its words. Engines that only pass lines on are never offered for a voice. |
| 1.28.2 | 2026-12-29 | **Lost character message.** §3.2: leaving Write while Play is asking names a line whose character the save dropped. |
| 1.28.1 | 2026-12-29 | **Line preview faults.** §3.2: a draft held by Write's Play is still saved when the screen or tab is left, autosave waits for a save in flight, one press asks for one render and a held Option+Space counts once, a job that leaves the queue with no result stops the wait, and a line whose audio file is gone reads as not rendered. |
| 1.28.0 | 2026-12-29 | **Chapter row and line preview.** §3.2: the whole Contents row opens its chapter, rename moves to the row menu, the column headers and status orb give way to a subtitle and a status capsule, and "Book ready" is a quiet header line. Revise has a Play button on every spoken line and in the open editor, Write one beside the paragraph with the caret (Option+Space in both); a press renders only what has no current audio. Write opens editable. Render chapter is quiet while the render is up to date. A row drags to reorder from anywhere, its title included, and a drag never opens it. The row menu says "Render chapter". Write also shows Play under the pointer and names every paragraph a stored line holds. Revise keeps the focus in the line while it saves and shows the server's reason when an edit is refused, as Cast does. A line plays only from its own file, to the end when the file holds it alone; editing it stops the audio; closing the editor returns focus to it. A row whose render just finished reads "Rendered" until its refreshed data arrives. |
| 1.27.5 | 2026-12-29 | The Credits card says the Studio Narrator voice is free to use and credit is optional; its voice licence link is gone (#378). |
| 1.27.4 | 2026-12-29 | §2.7 describes the series suggestions (#196). No behavior change. |
| 1.27.3 | 2026-12-29 | Corrections: Help is §2.8, its row keeps the open topic, and a ticked chapter can always be unticked in the assembly picker. |
| 1.27.2 | 2026-12-29 | **Dragging across words in Cast assigns them (#699).** §3.2: a press on the Assign button keeps the selection until the click lands. Before, the press removed the button and nothing was assigned. Leaving Cast also renders a line that a painted word joined, and a line painted and painted back, because both lost their audio. |
| 1.27.1 | 2026-12-28 | **Leaving Cast renders only what the last render missed (#688).** §3.2: a render sent from Cast, or a text commit that renders, resets what counts as changed. Before, leaving Cast rendered the same lines again and dropped the finished chapter audio. |
| 1.27.0 | 2026-12-28 | **Help (#675).** Help is the last row of the sidebar's Settings group (rail and drawer) and has the routes `/help/*`. See §2.8. Welcome and Outside apps link to it instead of the online handbook. |
| 1.26.1 | 2026-12-27 | Sources: the deleted demo site mockup files are removed. |
| 1.26.0 | 2026-12-27 | **A changed chapter can go into the audiobook with its old audio (#575).** §3.2: the assembly picker offers it unticked, a dialog asks about a chapter that changed after the list opened, and any other refusal is shown. |
| 1.25.2 | 2026-12-27 | **Render chapter waits for the chapter (#665).** §3.2: in Write, Revise and Listen the button stays disabled until the chapter has loaded, so a click cannot skip the rebuild confirm or the Large Chapter Warning. |
| 1.25.1 | 2026-12-27 | Corrections: there is no Review route (Listen mode replaced it); where editor drafts live. |
| 1.25.0 | 2026-12-25 | **Queue item: shortcut, pressed state, badge cap (#322, owner-approved mockup).** §2.2, §2.4.1: (1) Alt+Q (Option+Q on a Mac) toggles the queue slide-out from anywhere, like clicking the Queue item. The key is matched on `event.code === 'KeyQ'` with `altKey` and no other modifier (Option+Q types a character in `event.key` on a Mac); it does nothing while focus is in an input, textarea, select or contenteditable region, and plain Q and the single-letter mode keys are untouched. The Queue item carries `aria-keyshortcuts="Alt+Q"` and the tooltip "Queue ⌥Q" ("Queue Alt+Q" off a Mac). The handler lives in `NavRail.tsx`. (2) While the slide-out is open the Queue item takes `nav-rail__item--pressed`: `--surface-pressed` fill, `--action-primary` glyph and label, distinct from the tinted route-active row (pressed wins when both apply). (3) The count badge uses tabular figures, caps at "99+" (the accessible name keeps the real count) and carries a 2px ring in the rail colour on the collapsed rail. No new colours. The queue slide-out's contents and behaviour are unchanged. §3.4: the chapter-text commit dialog (`ResyncPreviewModal`) reads "Commit These Changes?" with Cancel, "Commit Only" (saves, no render) and "Commit and Queue" (saves, queues only the changed lines), Title Case per voice-tone.md §2.1; behaviour unchanged. Tests: `NavRail.test.tsx` (R1 revert-checked), `ResyncPreviewModal.test.tsx`, `ChapterTextPanel.test.tsx`. |
| 1.24.0 | 2026-12-25 | **Large Chapter Warning in every mode, a long-sentence link that lands, a kept Other cue value, the model-loading line on every verify (#618, #619, #620, #622).** §3.4: (1) #619: Render chapter in Write, Revise and Listen asks Cast's "Large Chapter Warning" ("Chapter is long (N chars). Queue anyway?", "Yes, Queue It") before it queues a chapter over 50,000 characters; a chapter with its final render asks the Re-render confirm instead, as in Cast. One copy and threshold (`LARGE_CHAPTER_CHAR_THRESHOLD`, `largeChapterConfirm` in `CastTool/renderAction.ts`) serve both. (2) #618: the analysis strip's long-sentence link reads "Edit in Write" and targets the chapter's own route (`/book/:bookId/chapter/:chapterId`; there is no Manuscript stage). Inside the workspace it switches to Write in place through the workspace bridge's `switchMode` (the mode switch's own unsaved-changes guard); elsewhere it records Write as the chapter's tab. (3) #620: in the cue editor, Pace, Pitch and Volume keep the value typed under Other while the arrow keys (or a click) move through the presets, and choosing Other again restores it. §2.6: (4) #622: the Verify now banner and the "No engine is on" callout add the engine row's line "Loading the voice model, this can take about a minute." while they verify an engine whose `model_warm` is false (from the engine list they already hold). Tests: `BookLayout.test.tsx`, `AnalysisStrip.test.tsx`, `DirectorsConsole.test.tsx`, `CueEditor.test.tsx`, `EngineVerifyBanner.test.tsx`, `NoEngineBanner.test.tsx`. |
| 1.23.0 | 2026-12-24 | **Verify says when the model is loading (#586).** §2.6: while a row verifies an engine whose `model_warm` is false, its verify state reads "Loading the voice model, this can take about a minute." under "Verifying… Ns". The row reads `model_warm` again from `/api/engines` as the verification starts. Engines that report true, null or nothing show no extra line. The Verify all banner and the "No engine is on" callout are unchanged. |
| 1.22.0 | 2026-12-24 | **Route-only chapter, one Render label, keyboard focus (#583, #608, #610).** §3.4: Write, Revise and Listen take their chapter from the route param only, like Cast (no `?chapter=`, no first-chapter fallback); nothing writes or carries `?chapter=` any more (the workspace sync, the `/chapter/:id` redirect, Cast prev/next and the book toolbar's stage links drop it). §3.2: in modes with no render of their own the Render button reads like Cast's from the chapter's render state (Render chapter, Complete render, Re-render chapter); Re-render asks first with Cast's rebuild confirm and then queues a full rebuild, instead of a queue that did nothing. §2.4.1: when Queue Remaining opens the slide-out, Escape returns focus to it. §3.2 Manuscript and Publish: the hidden manuscript file input takes no Tab stop; the New chapter source picker selects on arrow keys (APG radio group, wrapping); Assemble Project moves focus into the chapter picker and Cancel or Confirm returns it to Assemble Project; an assembly's Download and Delete buttons carry `aria-label`. Tests: `WriteTool.test.tsx`, `ReviseTool.test.tsx`, `BoothTool.test.tsx`, `BookLayout.test.tsx`, `renderAction.test.ts`, `QueueDrawerHost.test.tsx`, `PublishStage.test.tsx`, `AddChapterModal.test.tsx`, `ChapterImportBar.test.tsx`, `useRovingTabindex.test.tsx`, e2e `a11y/keyboard_walk.spec.ts`. |
| 1.21.0 | 2026-12-24 | **The queue slide-out is back (#589).** §2.2, §2.4, §2.4.1, §2.5: the rail's Queue item, and the phone menu's, open the queue slide-out (the drawer that #534 replaced, restored) instead of the Queue popover, which is deleted. It is a modal side sheet over the current page, the chapter editor included, with the Queue page's own rows, bars and cancel controls, so a render can be stopped without leaving a book. "Queue remaining" opens it at every width. Detail in queue-jobs §10.1. |
| 1.20.0 | 2026-12-23 | **One chapter-switch guard (#366).** Section 3.4: Cast takes its chapter from the route param only (never `?chapter=`, never the first chapter), so it never switches chapter in place; the workspace remounts it per chapter. The editor's visit is the one guard: it ends on unmount as well as on a chapterId change, and the reset also clears the segments and script view so an assignment cannot send the previous chapter's span ids. A title-only save sends only the title. |
| 1.19.0 | 2026-12-23 | **Settings and Engines M5 (#549, #550, #551, owner-approved mockup).** The sidebar's bottom group is **Settings**, as in macOS System Settings: General (`/settings`), Engines (`/engines`), Outside apps (`/integrations`) and About (`/settings/about`), plus Developer (`/settings/developer`) in developer mode. The window toolbar titles the pane (General, Engines, Outside apps, About, Developer). The theme toggle leaves the rail and the drawer (theme is in General); the rail's bottom row keeps only the collapse chevron. §2.6 rewritten: each pane is one centred column (680 px) of inset groups, with no hero card, no in-page settings nav and no Platform banner. Engines: a "No engine is on" callout with a one-click fix, then Installed, Available to add and Engine server; import, refresh, diagnostics and Module settings are in the toolbar More menu. Outside apps: Access (switch, key with Show, Copy key and Reset key, Status) and Documentation links; the guide moved to the docs site. About: Audiobook Studio, Production tally, Diagnostics, Credits. Routes and redirects unchanged. Tests: `navData.test.ts`, `NavRail.test.tsx`, `MobileNavDrawer.test.tsx`, `TopBar.test.tsx`, `SettingsRoute.test.tsx`, `EnginesPage.test.tsx`, `engineStatus.test.ts`, `EngineCard.test.tsx`, `ExternalApiCard.test.tsx`, `App.test.tsx`, `axe.spec.ts`. |
| 1.18.0 | 2026-12-23 | **Chapter editor redesign (M3, #544).** §2.3: in the chapter editor the window toolbar is the editor's toolbar (no book toolbar, no page title, the content column runs edge to edge). §3.2 Studio: one toolbar (back, title menu, mode switch, Play, More, inspector toggle); previous, next, jump to next unrendered, bookmarks and Rename move into the title menu; the View options move into More; "Lexicon" is renamed Pronunciation; placeholder tools show only in developer mode; a blocked render keeps "Render chapter", is disabled and shows a banner with the reason and Open Engines; the inspector is a full-height column; brush size is a menu; Revise quotes the selected line; only lines with a voice colour are underlined; Write uses the reading face with no card; Cast no longer repeats the Stage voices list; at phone width every mode is in a bottom bar, the inspector is a sheet (Cast shows voice chips collapsed) and Render chapter is in More. Tests: `DirectorsConsole.test.tsx`, `DirectorsConsole.mobile.test.tsx`, `ChapterWorkspaceHeader*.test.tsx`, `renderAction.test.ts`, `CastPalette.test.tsx`, `ReviseTool.test.tsx`, `TopBar.test.tsx`. |
| 1.0.0   | 2026-06-13 | Initial canonical spec for the shared app shell and routed book pipeline |
| 1.1.0   | 2026-06-13 | Deepened §3.2 Studio (book view primary / script view secondary, cast palette painting, analysis strip, commit-resync, rail chapter switching — R3 target); replaced the §3.2 Review placeholder with the follow-along player + section-anchored annotations + re-render-in-place contract (R4 target, player bus owned by audio-player.md); added §2.6 Platform & Manage destinations (Engines/Integrations re-homed out of Settings, thin Settings, redirects — current); added §5 Frontend state ownership (API-hydrated canonical entities vs. store overlays/drafts, queue-row authority) |
| 1.2.0   | 2026-06-13 | Added Manuscript chapter-preview analysis strip (chars, words, sentences, segments, estimated generation time) alongside the chapter list orb placement contract |
| 1.3.0   | 2026-06-13 | Added the shared left-rail drag resize handle contract with persisted expanded width and layout-shifting main column behavior |
| 1.4.0   | 2026-06-13 | Casting: Narrator (default) is the pinned, non-deletable FIRST row of the characters list (not a separate block) and the sole place the default voice is set; add-character form must not suggest "Narrator". Studio cast palette: requires a `Narrator (default)` clear/unassign brush and MUST NOT contain a default-voice selector. Studio analysis-strip segment count MUST use the render-group count (text-processing.md §6). |
| 1.5.0   | 2026-06-16 | Added §2.7 Library cover-size control (target): Finder-style inline snap slider (grid view only, hidden < 768px) with the approved 12-step cover ramp `48…512`, per-step tick dots, scale-grid-and-cover-together behavior, and keyboard/`aria-label` accessibility. |
| 1.6.0   | 2026-06-21 | Amends the 1.4.0 Studio default-voice rule (owner decision): Studio's cast palette MAY carry a **per-chapter** default-voice override merged into the `Narrator (default)` entry (effective voice shown in small print + an "Override voice" selector writing `chapter.speaker_profile_name`), alongside (not replacing) the clear/unassign brush. Casting remains the sole place the **project** default is set; the per-chapter override is a distinct, chapter-scoped value. |
| 1.7.0   | 2026-06-27 | **Director's Console + three-view Studio (mock-validated, persona panel).** §3.2 Studio: three-panel layout (rail · text · right-hand Director's Console); console is the RIGHT column hosting mode tools + the active mode's contextual palette (Cast palette is one such panel) — read→act in reading order ([ADR-0014](../decisions/ADR-0014-directors-console-layout.md)). View model corrected from "one ScriptView, two modes (book/script)" to **three views** — Book (prose, primary) / Screenplay (Hollywood: centered names+parentheticals, dialogue full-width at indent) / Stage (BBC stage-play: `CHARACTER:` + variation label beneath, dialogue column) — still one editor surface. Added attribution-encoding cross-ref to design-system.md §9.6 (color=identity-only; variation=text; collision=⚠ flag — [ADR-0015](../decisions/ADR-0015-attribution-color-is-identity.md)). §2.4 rail: collapse control MUST be a real `button` with `aria-expanded`/`aria-controls`, ≥24px target, exactly one (no duplicate), distinct from the drag-resize handle; contextual chapter list = `StatusOrb` + abbreviated `Ch N` (full title in tooltip + breadcrumb dropdown). |
| 1.8.0   | 2026-06-27 | **Rail collapse handle visual form (pill, not circle-in-bar).** §2.4: collapse control visual shape specified as a **thin vertical pill** — 14px wide × 44px tall, `border-radius` = half-width (7px) for fully-rounded sides — centered at the rail's vertical midpoint. The button hit target spans the full rail height at ≥24px wide (WCAG 2.5.8); only the pill element lights up on hover (background + border-color transition). There is no collapse chevron in the bottom row; the trailing-edge pill is the sole collapse affordance. Pill is designed to double as a drag-resize handle affordance in a future phase — keep the two controls visually consistent (see §2.4 drag-resize paragraph). |
| 1.9.0   | 2026-06-27 | **Director's Console Cast mode sub-tools (mock-validated).** §3.2 Studio: documented the four Cast sub-tools (Select/Voice/Stage/Cue + S/V/G/C shortcuts), brush-size scope model (paragraph brush outlines/paints all same-`para` blocks), floating painting indicator (position:fixed, upper-right of text area), stage direction interaction (Voice tool converts stage→speech; Select inspector shows textarea + assign-speaker chips), and the Performance Cue three-axis model: Delivery (Whisper/Normal/Loud = pitch, volume-only), Speed (Slow/Normal/Fast = rate, pacing-only), and Emotion (24-item dropdown) as **independent axes** combined into `[Delivery · Speed · Emotion]` label format. |
| 1.10.0  | 2026-12-09 | **Chapter switching.** The route `/book/:bookId/chapter/:chapterId` is the single source for the active chapter: Cast prev/next MUST navigate the route (as the workspace header does), not rewrite only `?chapter=`. On a chapter change the editor MUST reset its title/text drafts and last-loaded server values, drop any load for a chapter that is no longer active, and record the saved values as last-loaded after a successful save, so one chapter's edits are never judged unsaved edits of another or written into it. |
| 1.10.1  | 2026-12-09 | Section 3.4 extended to saves, delayed segment refreshes and same-chapter loads that straddle a save; Cast prev/next keeps the query string with `chapter` set to the new chapter. |
| 1.10.2  | 2026-12-09 | Section 3.4: in-flight work is matched to a chapter visit (counter bumped on every chapter change), not a chapter id; a same-chapter load overtaken by a save is run again once. |
| 1.10.3  | 2026-12-09 | Section 3.4: the visit is bound to each function when it is created for a render, so a load, save or other write kept from an earlier visit changes nothing; the delayed queue sync is cancelled on a chapter change. |
| 1.10.4  | 2026-12-14 | Section 2.6: Settings > About also carries a static Credits card (publisher, Apache License link, engine-terms note with an Open Engines link, Studio Narrator credit with a Copy Credit button). It renders while the About data is loading or failed, calls no API, and is not on any main screen. About tab description now mentions credits and licenses. |
| 1.11.0  | 2026-12-17 | Section 2.6: on app open the shell shows one non-blocking, session-dismissible engine-verification banner above the routed page when any enabled engine has status `unverified` (reused from `/api/home` engines; no new status). It names each engine with its `health_message` reason, offers **Verify now** (runs the existing verify action in place and shows each result inline, then refreshes engine data) and a link to the Engines page, and is hidden on `/engines`. Engine-problem copy elsewhere (disabled, needs setup, needs verification) sends the user to the Engines page, not Settings; the default engine and default voice stay in Settings. |
| 1.17.0 | 2026-12-23 | **Queueing from the book page matches the chapter page (#510).** §3.3: a refused queue (a chapter row's queue or Queue remaining) shows the server's message in a red toast instead of only logging it, and Queue remaining sends each chapter's own voice when it has one, the book voice otherwise. Tests: `tests/unit/hooks/useProjectActions.test.tsx` (revert-checked). |
| 1.16.0 | 2026-12-23 | **Engines page shows the verification notice too (#568).** §2.6: the banner's body is `EngineVerifyNotice`; the shell's `EngineVerifyBanner` still skips `/engines`, and the Engines page renders `EngineVerifyNotice` itself from its own engine list (no link back to the page). Both use `needsVerification` (`frontend/src/utils/engineVerification.ts`: enabled and `unverified`), and the reason is `health_message`, else `verification_error`. |
| 1.15.0 | 2026-12-23 | **Library M2 (#536, owner-approved mockup).** Section 2.7 is now the Library page (the 1.5.0 cover-size slider target is retired: no slider, no A to Z chip). The grid is cover-first: the cover is the card, with the title, author ("No author" when blank) and a status capsule under it, no card body. Covers keep the studio cover format (blurred bleed, glass highlight, vignette, the whole cover centred with `object-fit: contain`), so square and portrait covers show whole; a book with no image gets a generated cover with its title. One toolbar row (view, Sort, In progress, search, New book) sits in the window toolbar's new trailing slot (`ToolbarActions`, Section 2.3) and on its own page row at 1024 px and below (44 px touch targets at phone width). The page title is the toolbar's "Library"; the greeting is gone. "New Project" is "New book". Section 4: `ProjectCard` is replaced by `pages/ProjectLibrary/components/LibraryBookCard`. |
| 1.14.0 | 2026-12-23 | **App shell M1 (#534, owner-approved mockup).** The sidebar runs the full window height and holds destinations only: Studio (Library, Voices, Queue with its count), Recent books, then Engines, Integrations and Settings pinned at the bottom (Developer above them in developer mode); sentence-case headings, rounded selection, the brand at the top. The window toolbar sits at the top of the content column. Inside a book it is the book toolbar: back to Library, the title with "N of M chapters rendered", the stages as one segmented control (`tablist`: Book, Contents, Cast, Pronunciation, Publish) and a More menu holding Backups; at phone width the control becomes a stage menu. No breadcrumb, no in-page stage tab bar, no sidebar stage list, no runtime or "Predicted" pills (runtime moved to the Book page). Lexicon is renamed Pronunciation (`/book/:id/lexicon` and a stored `lexicon` choice map to `pronunciation`). The Queue item opens a popover (current job and its reported progress, Pause or Resume, Finished today, Show all); the queue drawer is gone; `/queue` is the Queue page, which the Activity page folded into, and `/activity` redirects to it. The connection state shows in words only when it is not fine. The route alone persists the last stage. |
| 1.13.0 | 2026-12-23 | Section 4: the legacy `/project/:id/details` screen and its route are deleted (#501). The path now redirects to the Book stage (`/book/:id/book`); the library's Details button and Project Details menu item open the Book stage (`/book/:id/book`). |
| 1.12.4 | 2026-12-19 | Enable the Stage view in the chapter editor view menu and ScriptView. |
| 1.12.3 | 2026-12-19 | Restore chapter rename in workspace actions and map safe-text word painting to source words. |
| 1.12.2 | 2026-12-19 | Document chapter editor shortcuts and stable derived character colors. |
| 1.12.1 | 2026-12-19 | Listen loads chapter or rendered line audio paused, skips stage directions, and keeps pins and notes together with F and N shortcuts. |
| 1.12.0 | 2026-12-19 | Updated the chapter workspace and Director's Console to the built Cast, Listen, Revise and Write modes. |

---

## 1. Purpose

This spec documents the shared frontend chrome and the book-workflow route structure that the site redesign established. It is the binding reference for the shell, the route-level book stages, and the legacy redirect behavior that keeps old bookmarks working.

Specs and code are jointly authoritative. If this spec and the implementation disagree, resolve the drift explicitly by changing one or the other in the same PR.

Cross-reference: repository layout and frontend placement rules live in [code-organization.md](code-organization.md).

---

## 2. App Shell

### 2.1 Shell ownership

The app shell MUST live under `frontend/src/app/layout/`. The current implementation lives in `frontend/src/app/layout/AppShell.tsx`.

`frontend/src/components/layout/Layout.tsx` is a compatibility export only. It MUST not become a second shell implementation or a page-specific wrapper.

### 2.2 Shell composition

Every routed page MUST render inside the shared shell with these layers:

1. A left rail (sidebar) for global navigation, running the full window height.
2. A content column beside it: the window toolbar (`TopBar`) at its top, then the routed page content.
3. A mobile drawer that reuses the same navigation model on small screens.
4. The queue slide-out (`QueueDrawerHost`), opened by the Queue items and by pages, over whatever page is showing.

Global navigation MUST NOT be duplicated per page. Page components may render page-local headings, tabs, or toolbars, but they MUST NOT create their own separate top-level navigation chrome.

### 2.3 Window toolbar behavior

The window toolbar (`TopBar`) MUST provide:

- Outside a book: the page title (Library, Voices, Queue; for a settings pane its name: General, Engines, Outside apps, About, Developer; Help; none on the Welcome splash). There is no breadcrumb.
- Inside `/book/:bookId/*`: the book toolbar (`BookToolbar`), described below, except in the chapter editor (`/book/:bookId/chapter/:chapterId`), where the whole toolbar is a slot (`data-testid="chapter-toolbar-slot"`) that the editor's own toolbar portals into (§3.2 Studio). There the content column has no padding or width cap, so the editor runs edge to edge.
- A connection status derived from shell hydration state, with `role="status"`. When the connection is ready it is announced to screen readers only; otherwise it shows a dot with a word (Connecting, Reconnecting, Recovering, Refreshing, Not connected). A bare unlabelled dot is not allowed.
- At phone width only (≤768px): the navigation button that opens the mobile drawer, and the brand (home) link, which the hidden rail holds on desktop.
- Outside a book, a trailing slot for the page's own controls. A page fills it with `ToolbarActions` (a labelled `group`), which portals into the slot on a wide window and renders in place, as the page's first row, at 1024 px and below (`TOOLBAR_INLINE_QUERY`; the sidebar leaves too little toolbar room there) or when there is no shell. The book toolbar has no slot.

There is no Queue button in the toolbar; the queue lives in the rail (§2.4).

**Book toolbar.** On a book stage route the toolbar shows, in order: a back button to the Library (`aria-label="Back to Library"`); the book title with a subtitle "N of M chapters rendered" (", K rendering" when a job for a chapter has started; "No chapters yet" for an empty book), counting a chapter as rendered on the chapter workspace header's rule; the stages as one segmented control; and a More menu. The segmented control is a `tablist` named "Book stages" whose tabs control the stage content region (`id="book-stage-panel"`, `role="tabpanel"`); it has roving focus (only the selected tab is in the Tab order, or the first tab when no stage is selected), and Left/Right/Home/End move and switch. At phone width the control is replaced by a stage menu (`menuitemradio` items) so no stage scrolls off-screen. The More menu holds Backups. Switching stage drops any `?chapter=` (#583: no page reads it). The chapter editor does not show the book toolbar; its back button returns to Contents.

The book toolbar is the canonical place for book identity in the shell. It MUST NOT carry runtime or prediction pills (runtime is on the Book page), and book pages MUST NOT recreate a separate header strip or tab bar above the stage content.

### 2.4 Rail behavior

The rail holds destinations only, in this order:

- The brand (home link to the Welcome splash) at the top.
- **Studio**: Library, Voices, Queue. Queue shows the live queue count as a badge (its accessible name says "Queue, N active") and opens the queue slide-out (§2.4.1) instead of navigating; it is `aria-haspopup="dialog"` with `aria-expanded`.
- **Recent books**: up to five recently opened books, newest first, each with a small cover; the open book's row is the selection (Library is not also selected inside a book). The list is kept in `localStorage` (`studio.recentBooks.v1`), recorded when a book's project loads and cleared of a book when it is deleted from the Library. It is a convenience list, never canonical data; the group is hidden when empty.
- Pinned at the bottom, **Settings**: General, Engines, Outside apps, About, Developer (the developer settings pane) only in developer mode, and Help last; with the **Developer** group (Progress test, Event stream) above it only in developer mode.
- The collapse control alone in the bottom row. There is no theme toggle in the rail; theme is a setting in General (§2.6).

Group headings are sentence case. The selected row is a rounded tint (accent text on `--accent-glow`), not a side bar. The rail MUST NOT list a book's stages or chapters.

The rail MUST remain collapsible, MUST preserve its state across reloads, and MUST reuse the same navigation model everywhere it appears. When collapsed, it MAY show hover/focus expansion as an overlay, but that overlay MUST not mutate the persisted collapsed state.

The collapse control MUST be a real focusable `button` (never a non-interactive `div`/`role="separator"`), MUST expose `aria-expanded` reflecting the collapsed state and `aria-controls` pointing at the rail, and MUST meet the ≥24px minimum target size (WCAG 2.5.8). There MUST be exactly **one** collapse control — duplicate collapse affordances (e.g. an edge handle *and* a bottom chevron) are not allowed. The collapse toggle and the drag-resize handle below are distinct, complementary affordances on the trailing edge, not the same control.

The collapse control is a chevron button at the trailing end of the bottom row (`Collapse rail` / `Expand rail`). It is the only collapse affordance; the drag-resize handle on the trailing edge is a separate control.

The rail MUST expose a draggable resize handle on its trailing edge when expanded. Dragging the handle MUST change the shared rail width, MUST persist the expanded width across reloads, and MUST shift the main content column rather than overlaying it. The resize affordance MUST be independent from the collapsed state.

The rail MUST show queue status on the Queue item. `StatusOrb` MUST be preserved anywhere chapter status is shown; plain dots are not acceptable stand-ins.

#### 2.4.1 Queue slide-out

The Queue item opens the queue slide-out (`QueueDrawerHost` in the shared `Drawer`): a modal side sheet (`role="dialog"`, `aria-modal`, named "Queue") that slides in from the trailing edge over the current page, with a backdrop, a close button and a resize handle (full width with no handle at phone width or on a touch pointer). It holds `GlobalQueue` in compact form, the same component as the Queue page: every in-flight and waiting job with its whole-chapter bar, segment expansion, Pause or Resume, reordering and Cancel Job, with the stop rules of queue-jobs §10.4. **Show all** at its top opens the Queue page (`/queue`). Focus moves into it on open and is trapped there; Escape (or the close button, or the backdrop) closes it and returns focus to the button that opened it (opened from the collapsed rail's hover overlay, focus first moves to the rail's own Queue item, since the overlay closes under the slide-out); Escape on a confirmation opened inside it closes only that confirmation. A page change closes it. Pages can open it too ("Queue remaining" on Contents does after enqueueing), at every width. Queue Remaining is disabled while it queues, so it hands the slide-out its element first (`setQueueDrawerReturnFocus`) and Escape returns focus there rather than to `<body>` (#610). Open state lives in `queueDrawerStore.ts`.

### 2.5 Mobile drawer behavior

At mobile widths, the rail MAY be hidden and the same navigation data MUST be rendered in the mobile drawer, including Recent books and the Settings group. Its Queue item closes the drawer and opens the queue slide-out (§2.4.1). The drawer MUST share the same route map as the rail; like the rail it has no theme toggle.

### 2.5.1 Queue page

`/queue` is the Queue page: the live queue and history (`GlobalQueue`) with the stats column. The former Activity page folded into it; `/activity` redirects to `/queue` (replace). One name everywhere: "Queue".

### 2.6 Settings panes (General, Engines, Outside apps, About)

The sidebar's Settings group holds the panes, as macOS System Settings does. Routes: General `/settings` (also `/settings/general`), Engines `/engines`, Outside apps `/integrations`, About `/settings/about`, Developer `/settings/developer` (developer mode only; otherwise it redirects to `/settings`). The window toolbar shows the pane's name and each pane keeps a visually hidden `h1` of the same name.

Every pane is one centred column (`settings-pane`, at most 680 px) of inset groups (design-system.md, inset rows): a sentence-case heading, a rounded group of rows (title, optional subtitle, trailing control) and an optional footnote. There is no hero card, no in-page settings nav and no "Platform" banner.

- **General**: Appearance (Theme: Light, Dark or System); Rendering (Default engine, Default voice, Stability mode, Parallel rendering, with the footnote "Changes save as you make them."); Network (LAN access); Publishing (Hugging Face token: Save or Clear, "Configured" capsule when one is saved); Developer (Developer mode).
- **Engines**, in this order:
  - **"No engine is on"** callout when no engine that speaks is on (a delegation-only engine such as Mixed does not count, read from `behavior.features`, never an engine id). Its one button turns on the fix: the first engine that can be turned on now, else the first one that only needs checking (`status === 'unverified'`), preferring one that runs on this computer. An unchecked engine is verified first (the same verify as the row) and turned on only if that passes; a failed check toasts its reason (or "Couldn't check NAME."), a failed switch toasts "Failed to enable NAME.", and the rows refresh either way. With no fix it says to add or finish setting up an engine.
  - The engine verification notice (below).
  - **Installed**: one row per engine. The row shows the logo (or first letter) tile, the name (the disclosure button, `aria-expanded`), a subtitle of where it runs ("Runs on this computer", "Cloud voices", or for a delegation-only engine "Uses a different engine per character") and the version, the calibration chip, a sentence-case status capsule (Ready, Not checked, Needs verification, Needs setup, Settings invalid, Not loaded), the on switch and a chevron. The switch is outside the disclosure button. Opening the row shows what the engine card held: calibration, author and docs, Website, the cloud privacy note, the setup notice, the verify state (while verifying an engine whose `model_warm` is false it adds "Loading the voice model, this can take about a minute."; the Verify now banner and the "No engine is on" callout add the same line while they verify such an engine, #622), the settings form, the test sample, Concurrent renders, and Run Test, Verify, Install Deps and Uninstall.
  - **Available to add**: official registry plugins that are not installed, each with a tile, summary, an "Official" capsule, tags, requirements and links, and a Get button (named "Get NAME"); then an Install from GitHub row. Footnote on plugin trust.
  - **Engine server**: Status (when it was last checked, port and message, with a Running or Unknown capsule) and Restart engine server.
  - The toolbar **More** menu ("More actions for Engines"): Import plugin file (zip, then the trust consent), Refresh plugins (also reads the registry again), Show or Hide diagnostics (the engine server log, a labelled scrollable region shown as a group after Engine server) and Module settings (every engine's schema settings in one list, closed with Done; focus moves to the Module settings heading, and back to the Installed heading on Done).
  - When the engine list fails to load, the pane shows the error and "Couldn't load your engines" in Installed, and no "No engine is on" callout.
- **Engine verification notice:** `EngineVerifyBanner` (`frontend/src/app/EngineVerifyBanner.tsx`) renders in the shell above the routed page whenever an engine is `enabled` and `status === 'unverified'`; copy names the engine and the `health_message` reason, with **Verify now**, an "Open the Engines page" link and a dismiss button (dismissal lasts until the page is reloaded). The shell copy is hidden on `/engines`; the Engines pane renders the same notice (`EngineVerifyNotice`, same rule `needsVerification`, reason `health_message` else `verification_error`) from its own engine list, without the link, and each unverified engine row says "Needs verification" with the reason. Engine *backend* mechanics (discovery, manifests, the engine registry and voice bridge) are specified in [engines-and-plugins.md](engines-and-plugins.md).
- **Outside apps** (the external `/api/v1/tts` gateway): an Access group (Allow outside apps switch; when on, Access key with Show, Copy key and Reset key, which asks first; Status, the keyless answer described in design-system.md) and a Documentation group linking the Developer guide on the docs site and the API reference served by this Studio, both opening in a new tab.
- **About**: Audiobook Studio (Version; Engines, how many are loaded and their names); Production tally (Audio, Words, Characters, Reset tally, and a footnote with the start date; an engine's self-check is not counted); Diagnostics (Local and Network access, the TTS Server with its status and Restart, and in developer mode Frontend client, Backend runtime and Orchestrator); then Credits.

Legacy deep links MUST keep working by redirecting: `/settings/engines` → `/engines` and `/settings/api` → `/integrations`. Redirect, never 404.

### 2.7 Library page

The Library (`/library`) is a cover-first grid, as Apple Books (M2, #536; the 1.5.0 cover-size slider is retired).

- **Title and toolbar.** The window toolbar's title is "Library" (the page keeps a visually hidden `h1`); there is no greeting line. The page's controls are one `ToolbarActions` group named "Library controls", in this order: a View group (Grid view, List view; `aria-pressed`), a native Sort `select` named "Sort books" (Recent, Date added, Series, Title, Title Z to A; default Recent), an In progress toggle (`aria-pressed`; keeps drafting and casting books and retitles the section "In progress"), a search field named "Search books" (matches title, author or series, ignoring case) and the primary New book button. There is no cover-size slider and no A to Z chip.
- **Continue.** Up to two casting books, most recently updated first, each a row on a surface: a 64 px cover, title, author and series, "N of M chapters rendered" and a static progress bar (no ETA), and a visible Open label. The whole row is one button. Hidden when no book qualifies.
- **Grid.** `repeat(auto-fill, minmax(150px, 1fr))` with a 28 px row and 22 px column gap, so a 390 px phone shows two columns. Each book is its cover with the title (two lines at most), the author ("No author" when blank) and a status capsule under it; no card body, no dates.
- **Cover format (binding, owner).** The cover tile is 2:3 and keeps the studio cover format: a blurred bleed (the image at 120%, `object-fit: cover`, `blur(15px) saturate(2) brightness(1.1) contrast(1.5)`, opacity 0.22), a glass highlight, a radial vignette, then the whole image centred with `object-fit: contain`, a drop shadow, a 4 px radius and 12 px padding. Square and portrait covers both show in full. A book with no image gets a generated cover (`--cover-placeholder-from` to `--cover-placeholder-to`) with its title in `--cover-placeholder-text` (white in both themes).
- **Status capsule** (`StatusCapsule`, also in the list view): No chapters (neutral, when the book has no chapters), Drafting (neutral), Casting (warning), Ready to publish (success, every chapter rendered). Nothing when the server sent no status.
- **Actions.** The cover is a button named "Open TITLE"; clicking the text under it opens the book too. On hover or keyboard focus a round play button (disabled with "Nothing rendered yet" when no chapter is rendered; chapters load on first hover or focus) and a More menu (Open, Book details, Delete) appear over the cover. Book details opens `/book/:id/book`; Delete has an Undo.
- **Series.** The New book form suggests the series already in the library while typing. Choosing one fills Series position with one more than the highest position in that series (or the highest number ending its titles when none has a position), unless the user has typed a position.
- **No results.** When search or the filter leaves nothing, the section says "No matching books" with the reason.
- **Empty library.** "No books yet", a New book button and the Get started checklist. The create sheet is titled "New book".

---

### 2.8 Help

`/help/*` shows the topic list (search, then groups) beside one topic: group name, "Open this screen", title, summary, scene, text. The pages and the reader are described in code-organization.md §5.1.

- The sidebar row opens the topic for the screen you are on (`help/topicForScreen.ts`), and the first topic of Your book from any other screen. On a Help page it keeps the open topic.
- "Open this screen" goes to the page's `screen`. A book screen opens the most recently opened book (Library when there is none); `chapter` opens that book's last chapter, or its Contents. Deleting a chapter forgets it as the last one.
- A topic link carries the topic's address, so it opens in a new tab. A link in the text moves the focus to the new topic's heading, and so does the narrow list.
- An address that names no page shows "That topic isn't here"; the list still works.
- Search covers title, summary, headings and text, ranks a title match first, and works by keyboard (arrows, Return, Escape).
- At 860 px and below the list is a closed "Topics" disclosure above the topic. The last three groups are closed unless the open topic is inside one.
- `/help` and its pages load in their own chunk, and request nothing outside Studio.

## 3. Book Pipeline

### 3.1 Book routes

The book workspace MUST live at:

- `/book/:bookId` (redirects to the last visited stage)
- `/book/:bookId/book`
- `/book/:bookId/contents`
- `/book/:bookId/cast`
- `/book/:bookId/pronunciation` (`/book/:bookId/lexicon` redirects here, query kept)
- `/book/:bookId/publish`
- `/book/:bookId/backups` (reached from the toolbar's More menu)
- `/book/:bookId/chapter/:chapterId` (chapter editor)

`/book/:bookId` MUST redirect to the last visited stage for that book, defaulting to `book` when no persisted choice exists.

The stages MUST be real routes. The route itself is authoritative for which stage is active.

### 3.2 Stage responsibilities

#### Manuscript

Manuscript owns chapter organization and source-text editing:

- Chapter list with reorder, rename, add/import, render, reset audio, delete, and export-sample actions. There are no column headers.
- Each row shows the chapter number, its `StatusOrb` (state icon, and a ring for finished segments out of all of them; the counts come from the chapter list and are refreshed for one chapter each time one of its lines changes state, so the ring moves during a render, and phones drop the orb while the progress bar shows), the title over a subtitle (word count, and the audio length when there is audio), a status capsule ("Rendered", "Changed", "Error") or a plain status ("Not rendered", or "Ready to stitch" when the chapter list counts every line as rendered and there is no finished file, the state the ring names "All segments rendered. Ready to stitch final audio."), a Play button when there is audio, the row menu and a chevron. While a job is active the progress bar takes the capsule and Play place and the menu offers only Rename. At narrow widths (≤640px) the capsule is hidden.
- A click anywhere on the row opens the chapter; Play, the menu and the progress bar do not. The title is the row's one keyboard control for opening, so no button is nested in another. The pointer passes through it to the row, because a drag cannot start on a button.
- Dragging any part of a row that is not a button or field reorders it. A drag never opens the chapter and selects no text.
- Rename is in the row menu. The title becomes a field: Enter or leaving it saves, Escape cancels, and Enter and Escape return focus to the menu button.
- When every chapter is rendered, a quiet "Book ready" line in the header opens Publish. New chapter is the stage's only filled button.
- Lifecycle capsules derived from chapter data, not from a backend lifecycle field. One exception: between a chapter render finishing and the refreshed chapter arriving, the row, orb included, reads "Rendered" from the job instead of "Not rendered".
- Selected chapter preview/edit surface.
- A lightweight manuscript analysis strip in the preview/edit column with chars, words, sentences, segments, and estimated generation time when available.
- Focus mode for a distraction-free writing view that auto-collapses the rail and restores it on exit.
- Keyboard (#610): the hidden manuscript file input is out of the Tab order (`tabIndex=-1`); the visible Import manuscript button opens it. The New chapter sheet's Start blank / Upload / Paste picker is an APG radio group: one Tab stop, and an arrow key moves and selects in one press, wrapping at the ends.

Chapter lifecycle MUST be derived by code from chapter fields. Do not add a lifecycle column or backend field to support the pills. The derived mapping used by the implementation is the spec:

- Rendered: audio done or rendered output files exist.
- Cast: chapter has begun segment work or is actively processing.
- Ready: chapter has text and analyzed segments.
- Draft: everything else.

#### Casting

Casting owns character roster management and the project default voice:

- The `Narrator (default)` row MUST be the **pinned first entry of the characters & voices list itself** — not a separate block above the roster. It carries the project default voice selector and reads as the top voice selection alongside the cast.
- The Narrator row is **non-deletable**: it MUST render without a delete control (a lock affordance in the delete slot is the established treatment) because the default voice cannot be removed.
- The default narrator row MUST be the fallback for any unassigned line.
- Casting is the **only** place the **project** default / narrator voice is set. Other stages consume the project default and MUST NOT present a *project* default-voice selector. (Studio MAY present a **per-chapter** default-voice override — a chapter-scoped value distinct from the project default — on its `Narrator (default)` entry; see the Studio section.)
- The remaining characters render below the pinned Narrator row; the add-character form MUST NOT suggest "Narrator" as an example name (it already exists as the pinned default).
- If the project default voice engine is unavailable, the stage MUST show the warning state rather than silently hiding the issue.

#### Studio

Studio is the chapter editing and per-line voice assignment workspace.

- One toolbar, which is the window toolbar (§2.3), holds, in order: a back button to Contents; the chapter title with the subtitle "Chapter N of M · book title", which opens the chapter menu; the Cast, Listen, Revise and Write mode switch; Play; Text width; one More menu; and the inspector toggle. Nothing else sits in the toolbar. V, R, E and W switch modes.
- **Text width** opens a small panel with one slider, 0 to 100 percent, default 50. 0 is the reading measure (`--measure-reading`, 62ch); 100 is all the room beside the inspector, or the window in Focus. The text resizes during the drag. The choice is kept in `localStorage` (`studio-text-width`) and covers every book and all four modes. With 700px or more inside the canvas, Play hangs in the margin outside the note marks; with less it sits beside the text. The text never gets narrower as the window gets wider. Under 576px the slider would change nothing, so the button is dimmed (still focusable) and its title says to close the inspector or widen the window. On a phone there is no button and the text fills the screen. Write's text area fills the canvas height.
- The chapter menu (`role="dialog"`, "Chapter menu") holds Previous chapter, Next chapter, Next unrendered chapter, Bookmark this chapter, Bookmarks (opens the bookmarks list) and Rename chapter, then the chapter list (`role="listbox"`, "Switch chapter") when the book has more than one chapter. Rename replaces the title with a field; Enter saves and Escape cancels. The word brush maps a displayed safe-text word to its source word.
- More holds Export WAV and MP3, Save and previous/next, Commit text changes, Complete render and Stop rendering when the mode offers them, a View section (Book, Screenplay, Stage; Safe text; Section numbers), Open full reader and Pronunciation (the pronunciation panel, shown in the inspector). Audition and Casting Call are listed under Tools in More for everyone on a desktop width. The placeholder tools (Script Supervisor, Plugin) appear in More only in developer mode (`useDevMode()`).
- The text sits in a centered serif canvas with the active mode's inspector in a full-height column on the right. Only lines that carry a voice colour are underlined, in that colour; narrator lines are plain. Stage renders each spoken line in BBC stage-play format with the uppercase speaker name and colon in the left column, any non-default variation label beneath it, reading serif text on the right, NARRATOR for narrator lines, UNASSIGNED for missing characters, and parenthesized italic stage directions indented to the text column.
- The status bar shows words, lines, "N by Narrator", save state, On Air while the chapter renders, and one primary Render chapter button. An armed brush shows a floating painting indicator. Render chapter is filled when there is something to render and quiet when the chapter is rendered and unchanged since (`isRenderUpToDate`), in every mode; "Complete render" is always filled.
- In modes that report no render of their own (Write, Revise, Listen), the button reads like Cast's, from the chapter's render state (`hostRenderState`): "Render chapter" with nothing rendered, "Complete render" with some lines rendered, "Re-render chapter" when the chapter has its final render. Re-render asks first with the same confirm as Cast ("Requeue Completed Chapter") and then queues a full rebuild; it never queues a render that does nothing (#608). Any other render of a chapter over 50,000 characters asks Cast's "Large Chapter Warning" first (#619). The button stays disabled until the chapter has loaded, so a click cannot skip either question (#665).
- When the chapter cannot render (no voice engine is on and ready, or the engine of the voice the chapter renders with, its own voice else the book voice, is off), in every mode the button keeps the label "Render chapter" and is disabled, and a banner above the text says "Can't render yet" with the reason and an Open Engines button. The button never reads "Disabled" or "Unavailable". At phone width More lists Complete render once. The View section of More appears only in Cast, the mode that reads it, and collapsing the phone sheet while Pronunciation holds it open closes Pronunciation.
- Cast offers Select, Voice, Stage and Cue tools (one segmented control), Match Voice and a variant switch; brush size (Word, Sentence, Paragraph) is a pop-up menu under the cast list. Dragging across words, at any brush size, shows an Assign button that gives exactly those whole words the loaded voice; pressing that button MUST NOT clear the selection. The cast list starts with Narrator. In the Stage view Cast does not repeat the voices list; the inspector is the list. Add voice opens a sheet with book characters, chapter-only characters from other chapters, library voices and engine stock voices. Picking another chapter's chapter-only character promotes it to the book, with an undo toast.
- Leaving Cast renders the lines whose character, voice or performance changed, or that a word brush split, since Cast opened or since the last render sent from Cast, whichever is later. A chapter render, a line render from the script view and a text commit that renders all count; one that was refused, or that found a job already queued for the chapter, does not. A chapter that was rendered in Cast and not changed since MUST NOT render again on leaving.
- Stage directions and cues use `performance_data` as defined in [performance-script-format.md](performance-script-format.md). Stage directions are not spoken. The annotation gutter marks directions and cues beside their lines.
- Listen highlights the playing line in the canvas and clicking a line seeks to it, both from the line times saved with the render (an estimate by letters when a render has none). The inspector offers session-only pins and the note field. A note is kept by Studio with its line and the time in the audio it was started at, and is shown as a card in the margin beside that line, or under the text when the canvas is under 720 px. Choosing a card marks the sentence and, in the margin, draws a smooth red curve to it; **Render again** on the chosen card sends that one line through the line render route and **Done** removes the note. Done takes the note off the page at once and shows the app's Undo toast; the delete is sent when that window closes or on leaving Listen, so Undo brings back the same note, line and time. A page reload inside the window leaves the note. F pins the current line and N focuses its note. Rendered lines play in order when there is no stitched chapter audio.
- Revise shows each spoken line on its own row with a Play button ("Play line 3") at its left, and opens an inline editor with Cancel, Done and Play. Done saves and re-renders only that line. Long segments can be split. The inspector quotes the selected line.
- Write edits the chapter text in the same reading face as the other modes, with no card around it and sentence-case labels. It opens editable for every chapter, and a new blank chapter has the cursor in the text. Draft and Ready chapters autosave. Changes to a Cast or Rendered chapter are committed with Commit changes, through the preview. A Play button follows the paragraph (a line of the text box) that holds the caret, and another the paragraph under the pointer. When a stored line holds several paragraphs, the button names them all ("Play paragraphs 1 to 4"), and those are what play. Focus hides the inspector and collapses the app rail.
- When Studio cannot be reached (restarting), the book, the chapter (Write, Cast) and the script (Listen, Revise) are read again every 2 seconds until they load; a 404 stops the retries. Until the book is in, Write says "Loading chapter…"; until the chapter is in, its text is read-only and a status line says it is waiting. A blank chapter still takes typing, and its line says to keep the page open because the text saves once Studio answers. A failed autosave is sent again every 2 seconds, unless the server refused it (4xx). If the failed save had landed after all, the next one carries on from the server's revision instead of reporting a conflict.

**Line preview (Revise and Write).** `useLinePreview` is the one place that decides whether a press plays or renders first.

- Lines with current audio play at once and no render is requested. The others are requested in one `POST /api/segments/generate`, and their audio plays in order once the live segment and job updates show it has landed. There is no polling. Lines the server renders as one chunk render together.
- A line's audio is its own `audio_file_path`; a render batch's file is never borrowed for a line without one. A line inside a file shared with other lines starts at its own place (by share of the text) and stops at its end; a line alone in its file plays to the end.
- Editing the open line stops its audio. Closing the editor returns focus to the line.
- A second press while rendering or playing stops. A render already asked for is not cancelled, and is not asked for twice while it runs.
- A failed render shows an error on that line and plays nothing. Leaving the mode or the chapter starts no audio later.
- Option+Space (matched on `event.code`) plays the line being edited or focused, or the paragraph with the caret, and types nothing.
- The editor's status reads "Changed. Play renders it first.", "Rendering this line…", "Playing", "Ready to play", or "Not rendered. Play renders it first." Play saves a changed line first and keeps the editor open, with the focus and typing still in the line; a line that has to be split closes the editor and plays its pieces.
- **Unsaved text** (`lib/unsentText.ts`): on leaving the chapter or closing the page, text that differs from the last known saved text is written to `localStorage` with the revision it started from and any texts sent without an answer. Any later save of that chapter removes it. On opening, equal text is dropped; an unmoved revision (or a stored text that is one of the sent ones) puts it in the box with "Use saved text"; otherwise it is only offered, and moves to its own `localStorage` slot (`studio-unsent-offer:<chapter id>`) so a later draft or save of other text never replaces it; it goes when the person takes it or the chapter's saved text equals it. A person who confirms "Switch anyway" loses the edit, as the dialog says.
- In Write, Play saves a changed draft first. It opens the preview ("Commit and Play") only when voice assignments would be lost, and a refused save (409) keeps the draft and plays nothing. Text typed during the check is checked too. Until that save lands, leaving the chapter or closing the tab still saves the draft, in a chapter that has audio as well, unless the person pressed Cancel; if that drops a line's character, a message names the line, at once or when Write next opens that chapter after a closed tab (best effort), and autosave waits for a save in flight before sending newer text.
- A message about a line that did not render or play never changes where any line sits: Write puts it in the header row, Revise over the gap under the line with the mouse passing through, and Revise's editor where its status goes. When the server refuses the audio and gives a `message`, that is the text shown.
- A line is asked to render once: another press before the job shows in the queue waits on the same request, and a held Option+Space counts as one press. If the job then leaves the queue with no result, Play reads the lines again and plays the line if it has audio, else shows the render error. If a line's audio file is gone (older books shared one file between lines), Play says so, the editor reads "Not rendered", and the next press renders it.
- A 409 from a line edit or split shows the server's message. In Cast, a 409 that names a newer revision is a conflict; any other 409 is a refusal whose message is shown.
- At phone width (≤640px) every mode is in a bottom bar, the inspector is a sheet above it (collapsed, Cast shows its voices as chips with "+ Voice"; the grabber expands it), Render chapter moves into More, and there is no status bar or inspector toggle. On Air shows in a strip above the bar.

A character without a saved color receives a stable color derived from its identity.

| Shortcut | Action |
|---|---|
| V, R, E, W | Switch to Cast, Listen, Revise, Write |
| Esc | Return to Cast |
| A | Add voice in Cast |
| S | Select stage direction in Cast |
| P | Select performance cue in Cast |
| C then digit | Arm a character in Cast (0 is Narrator) |
| F | Pin the current line in Listen |
| N | Focus the current line's note in Listen |
| Arrow keys | Navigate lines or cast entries |

#### Review

Review is the follow-along player workspace.

**Current (shipping):** there is no Review stage or route. Listen mode in the chapter editor (§3.2 Studio) replaced it.

**Not built (kept as the intended review contract, binding if built — tracked in #450):**

- **Follow-along text panel.** The text panel highlights the currently-playing sentence/section; past sections are dimmed; the current section auto-scrolls into view; tapping a section seeks playback to it ("play from here").
- **Transport row** with replay and skip-back controls, scoped to the chapter being reviewed.
- **Annotations are ANCHORED TO SECTIONS (`§N`), NOT timestamps.** Re-renders change audio timing, so timestamp anchors would drift; section ids are stable. Annotations attach to `§N` and survive re-renders unmoved (owner decision, round 4 — supersedes the round-3 "timestamped annotations" lean).
- **Re-render-section in place is the primary gesture.** It reuses the existing single-segment rebuild action; while a section re-renders, the re-render highlight follows progress exactly like the Studio build view.
- **Playback mechanism ownership:** the audio playback mechanism itself (the single global player and its position bus) is owned by the **[audio-player.md](audio-player.md)** spec. The player bus position drives the follow-along highlight; Review does not own a second `<audio>` element. Cross-reference that spec for the player contract.

> **Timing note (R4):** chapter renders now write a timing sidecar (`audio-player.md` §6); the contract above has not been revisited for it.

#### Publish

Publish owns the ship-ready book surface:

- Inline book info editing.
- Cover display/change.
- Assembly selection and assembly progress. Assemble Project replaces itself with the chapter picker in place, so focus moves to the picker's first enabled control; Cancel or Confirm returns focus to Assemble Project (#610). An assembly row's Download and Delete icon buttons are named by `aria-label` ("Download TITLE", "Delete TITLE").
- The assembly picker lists every chapter with its state as a line under the title, no pill (#575). Rendered chapters start ticked. A chapter that changed after its render and still has that audio starts unticked and can be ticked: "Changed since it was rendered", then "Changed since it was rendered. Uses the old audio." Others are disabled ("Not rendered yet", "The last render failed"), except that a ticked one can always be unticked. **Select all rendered** never touches a changed chapter.
- When an assembly ends, the latest one decides the message: success shows only for a `done` job. A failed one shows "Couldn’t assemble the book. Open Queue to see why." and a cancelled one shows nothing.
- Old audio is used only for chapters the person accepted. If one changed after it was ticked, the server refuses and a dialog names it (Cancel, **Use Old Audio**). Cancel keeps the picker and its ticks. Any other refusal is an error message that starts "Couldn’t assemble the book." and gives the server's reason; the picker stays open.
- Backups and audiobook downloads.

### 3.3 Stage control and persistence

The toolbar's stage control is fixed and MUST remain in this order:

1. Book
2. Contents
3. Cast
4. Pronunciation
5. Publish

Backups is a stage route but not in the control; it lives in the More menu.

Queueing from Contents (a chapter row's queue, or Queue remaining) MUST send each chapter's own voice when it has one and the book voice otherwise, as the chapter page does, and MUST show the server's refusal in a red toast (#510).

The stage a book route shows MUST be persisted per book (`studio.book.<id>.lastStage`) so the next visit returns to it, however the user got there (control, menu, link). A stored `lexicon` reads back as `pronunciation`.

---

### 3.4 Chapter switching

- The chapter route is the single source for the active chapter. Any in-workspace prev/next (header or Cast tool) navigates `/book/:bookId/chapter/:chapterId`. Every mode (Cast, Write, Revise, Listen) reads its chapter from the route param only, never `?chapter=` and never a first-chapter fallback, and is mounted per chapter, so none switches chapter in place (#583). Nothing writes `?chapter=`.
- On a chapter change the editor MUST clear its title/text drafts, its segments and script view (so an assignment can never send the previous chapter's span ids) and the last-loaded server values before the new chapter loads, and MUST cancel pending delayed refreshes. It MUST drop the result of any load, save or delayed refresh started in an earlier visit of the chapter, however it is called later, including from a function kept from that visit (the visit is bound when the function is created for a render; a counter bumped on every chapter change; leaving a chapter and returning is a new visit, so matching by chapter id alone is not enough; unmounting the editor ends its visit too). The visit is the only guard, and every editor hook takes it as a required argument. After a successful save it MUST record the saved title/text as the last-loaded server values, and a same-chapter load that started before that save MUST NOT apply its older server values and MUST be run again once.

---

## 4. Legacy Route Compatibility

The following legacy routes MUST keep working by redirecting into the book pipeline:

- `/project/:id`
- `/project/:id?tab=characters`
- `/project/:id?tab=assemblies`
- `/project/:id?tab=backups`
- `/project/:id/details` (to `/book/:id/book`)
- `/chapter/:id`

`/project/:id` query parameters MUST be translated into the matching book stage. Unknown query parameters MUST be preserved unless they conflict with the redirect target.

`/chapter/:id` MUST resolve the owning project before redirecting to the chapter route `/book/:bookId/chapter/:id`, dropping any `?chapter=` (#583).

The legacy project details screen (`/project/:id/details`) is deleted. Nothing in the app links to it; a library "Details" action opens the Book stage at `/book/:id/book`, and the old path redirects there too, so old bookmarks land on the book. `frontend/src/pages/ProjectDetail/components/` still holds a few shared pieces (`AssemblyPanel`, `AssemblyProgress`, `CoverImageModal`) used by the book stages; the library's grid card is `pages/ProjectLibrary/components/LibraryBookCard`; no page lives there.

---

## 5. Frontend State Ownership

This section formalizes `design-docs/engineering-rules/frontend-state.md` for the shell and book pipeline. It is binding for every page and stage described above.

- **Canonical entity data comes from API hydration.** Projects, chapters, blocks/segments, voices, characters, and settings are loaded through API-backed loading hooks. These hooks are the source of truth for entity data; pages MUST read canonical state from them, not from the store.
- **The frontend store owns ONLY**: live overlays (queue/progress that arrive over the socket), reconnect state, notifications, and the local editor session / drafts. The store MUST NOT become a second database — do not mirror canonical entities into it or infer canonical completion state from local UI assumptions or stale props.
- **Queue-row authority.** `queue.items` frames are the **sole authority** for which rows exist and their canonical fields. Other socket topics MUST only update overlay fields (e.g. live progress) on rows that already exist — they MUST NOT create, remove, or re-key rows. See [live-events.md](live-events.md) for the exact `QUEUE_OVERLAY_FIELDS` set that other topics are permitted to touch.
- **Local editor drafts** live in the chapter editor's hooks (`useChapterEditor`), scoped to the visit (§3.4). They are session/local state and MUST NOT blindly overwrite canonical server state — when canonical data re-hydrates, drafts reconcile against it rather than clobbering it.

---

## 6. Cross-References

- Route and component placement rules: [code-organization.md](code-organization.md)
- Chapter status / progress presentation: [progress-presentation.md](progress-presentation.md)
- Job lifecycle and queue state: [queue-jobs.md](queue-jobs.md)
- Live event topics and queue-row overlay fields: [live-events.md](live-events.md)
- Audio playback / global player bus (drives Review follow-along): [audio-player.md](audio-player.md)
- Engine backend mechanics (registry, manifests, voice bridge): [engines-and-plugins.md](engines-and-plugins.md)
- Architecture and startup boundaries: [system-architecture.md](system-architecture.md)
