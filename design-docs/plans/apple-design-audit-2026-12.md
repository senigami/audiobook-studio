# Apple design audit, December 2026 (#505)

Date: 2026-12-23. Branch base: `studio-2.0` at `bb408f87`.

Every screen of the running app was taken through the design-review checklist (`.checklists/templates/design-review.toml`, steps 1 to 16) and Apple's Human Interface Guidelines. Citations use the step number and id, for example **S9 chrome-steps-back**. Nothing was built; this is the evidence and the proposed fixes. The five layout and navigation changes have mockups that need the owner's approval before any build.

## How the screenshots were made

- Real backend on port 8141 and Vite on 4191, on a throwaway data folder inside the audit worktree, seeded from `demo/demo.zip` (one book, three chapters, four v1 voices). The owner's 8123 server and data were not touched.
- Playwright, light and dark, at 1440 x 900 and 390 x 844 (2x). Viewport-sized shots (the app scrolls inside its own container, so a full-page capture equals the viewport).
- Two states were forced in the browser only: `library-empty` (projects API answered `[]`) and `startup-error` (every `/api` call aborted).
- Files live untracked in the main checkout under `proofs/505/` as `<screen>-<light|dark>-<width>.png`. Mockups are in `proofs/505/mockups/` (HTML plus a light and a dark PNG each). Images are not committed.
- In the demo data both engines are off and unverified, so every voice is disabled. That is the true first-run state of a demo install, and it drives several of the worst findings below.

Not captured: the chapter editor's Revise, Write and Stage views at 390 wide. On a phone the mode control shows only the current mode, so Playwright could not reach the other modes (finding E1 below).

Contrast ratios were judged from the screenshots, not computed. Every contrast remark here is **unverified** until the a11y pass (#321) measures it.

## Summary

| Screen | Worst | Issue | Mockup |
|---|---|---|---|
| App shell and navigation | P1 | #534 Design: App shell and navigation | M1 |
| Chapter editor | P1 | #544 Design: Chapter editor | M3 |
| Reader | P1 | #545 Design: Reader | none |
| Voices library | P1 | #547 Design: Voices library | M4 |
| Publish stage | P1 | #542 Design: Publish stage | none |
| Voice editor | P2 | #548 Design: Voice editor | M4 |
| Library | P2 | #536 Design: Library | M2 |
| Book stage | P2 | #538 Design: Book stage | M1 |
| Contents stage and New chapter sheet | P2 | #539 Design: Contents stage | M1 |
| Cast stage | P2 | #540 Design: Cast stage | none |
| Queue drawer and Activity | P2 | #546 Design: Queue and Activity | M1 |
| Engines | P2 | #549 Design: Engines | M5 |
| Settings (General, About) | P2 | #551 Design: Settings | M5 |
| New book sheet | P3 | #537 Design: New book sheet | none |
| Integrations | P3 | #550 Design: Integrations | M5 |
| Welcome and onboarding | P2 | #535 Design: Welcome and onboarding | none |
| Lexicon stage | P3 | #541 Design: Lexicon stage | none |
| Backups stage | P3 | #543 Design: Backups stage | none |
| Startup and error states | P3 | #552 Design: Startup and error states | none |

Severity: P1 blocks or misleads the user, P2 costs clarity on a main path, P3 polish that shows, P4 nit.

### Patterns that repeat across screens

1. **Blocked states never say why.** Engines are off, so voices are "disabled"; the Voices page then says "No Voices Yet", the Cast mode's primary button reads "Disabled", and the empty library checklist says "A voice is ready to use". No screen names the cause or offers the fix (S10 every-state-designed, S3 flow-walks-the-user).
2. **Navigation is shown three times.** Book stages appear in the sidebar, in a tab bar and in the breadcrumb, and the header also carries runtime pills (S9 chrome-steps-back).
3. **Four names for one thing.** "Queue" button, "Processing Queue" drawer, "Activity" nav item, "Global Queue" page title. "Project" and "Book" are used for the same object (S14 copy-is-plain).
4. **Title Case and ALL CAPS** across headers, buttons and labels ("New Project", "Create New Backup", "CHARACTER NAME") against the sentence-case rule (S14).
5. **Em dashes in shipped UI copy** (Welcome, Book resume line, bookmarks hint, startup error, Integrations). The repo rule bans them.
6. **Phone width is an afterthought.** Toolbars overflow, tables drop columns and the row actions, tab bars scroll off-screen, the editor's mode control collapses (S8 spacing-rhythm-and-alignment, S13 keyboard-and-accessibility for hit targets).
7. **Cards inside cards** (Settings hero card, Write mode's card in the page card, Integrations guide card in a card) where Apple uses one inset grouped layer (S7 surfaces-cards-and-lists).

## Screen by screen

### App shell and navigation

Shots: `proofs/505/book-contents-light-1440.png`, `book-contents-dark-390.png`, `library-light-1440.png`, `editor-cast-light-1440.png`.

Critique:
- S9 chrome-steps-back: inside a book the stages appear three times (sidebar sub-list, tab bar, breadcrumb trailing item). The header also carries the cover, author, "Runtime 1m 34s" and "Predicted unavailable" pills.
- S2 one-job-one-primary-action: the global "Queue" button sits top right on every screen with a green dot that has no label.
- S14 copy-is-plain: sidebar groups "Create / Monitor / Platform / Manage" add four headings for seven items. "Activity" and "Queue" name the same job.
- S8 and S13 at 390: the breadcrumb truncates to "Co" and "Boo", the stage tab bar scrolls "Publish" and "Backups" off-screen with no affordance.
- S12 light-and-dark: the theme toggle lives in the sidebar footer and in Settings; one place is enough.

What Apple would do: Music and Notes on macOS. Sidebar holds destinations only (Library, Voices, Queue, recent books, then Settings at the bottom). The window toolbar carries the title and a segmented control for the book's stages. No breadcrumb; the back chevron and the title do that job. On iPhone, a tab bar for the top destinations and a navigation stack inside a book.

Fixes:
- P1: Show book stages in one place: a toolbar segmented control (M1). Drop the sidebar sub-list and the breadcrumb stage. Needs mockup M1 approval.
- P1: At 390 wide, replace the scrolling stage tab bar and truncated breadcrumb with a navigation title and a stage menu.
- P2: One name for the queue ("Queue") across nav, drawer and page; fold Activity into it (see Queue and Activity).
- P2: Remove the runtime and "Predicted unavailable" pills from the header; runtime belongs on the Book page.
- P3: Flatten sidebar group headings to two groups (Studio, then Engines and Settings pinned at the bottom).
- P3: Give the status dot next to Queue a label or tooltip, or drop it.

### Welcome and onboarding

Shots: `welcome-light-1440.png`, `welcome-dark-1440.png`, `welcome-light-390.png`, `library-empty-light-1440.png`.

Critique:
- S14: hero copy has an em dash; "Ready to go", "Your engines, your rules", "Nothing leaves this machine" capsules are slogans styled as status (S5 color-carries-meaning: green "Ready to go" shows even though no engine is on).
- S2: two competing step lists exist: the Welcome page's three cards and the empty Library's three-row checklist. They use different words for the same steps.
- S10: the empty-library checklist marks "Pick a voice: Done, a voice is ready to use" while every voice is disabled.

What Apple would do: a single first-run sheet (like the "What's New" welcome in Pages or Freeform) with three rows and one Continue button, then the empty library with its checklist. Status capsules only when they are true.

Fixes:
- P2: The checklist's "Pick a voice" step should check for a voice that can render, not any voice, and point to Engines when none can.
- P3: Keep one onboarding list (the Library checklist) and make Welcome a short splash, or remove it.
- P3: Remove the slogan capsules or make the first one reflect real engine state.
- P4: Replace the em dash; "View Documentation" to "Read the docs".

### Library

Shots: `library-light-1440.png`, `library-dark-1440.png`, `library-light-390.png`, `library-list-light-1440.png`, `library-empty-light-1440.png`. Mockup: `proofs/505/mockups/m2-library-light.png`, `m2-library-dark.png`.

Critique:
- S7 and S4: book cards wrap the square cover in a grey gradient frame inside a card; at the default card size the title truncates to "The Lantern ..." and the author wraps one word per line.
- S9: controls are split across two rows (A to Z, In Progress, a card-size slider, then grid/list toggle and a separate sort button). "A to Z" chip and "Recently Updated" sort overlap in meaning.
- S14: "New Project" (Title Case, and the rest of the app says "book"); "Good morning" greeting adds a line that carries no information.
- S8 at 390: the single card takes half the width with empty space beside it.

What Apple would do: Apple Books' library. The cover is the card, title and author under it, status as a small tinted capsule. One toolbar row: view toggle, sort menu, search, "+ New book". A Continue row on top is fine (Books has one).

Fixes:
- P2: Cover-first grid with title and author under the cover, no frame (M2). Needs mockup M2 approval.
- P2: One toolbar row for view, sort and search; drop the card-size slider and the duplicate A to Z chip.
- P3: Rename "New Project" to "New book" app-wide (pairs with the New book sheet issue).
- P3: Replace "Good morning / Your audiobook projects" with the plain title "Library".

### New book sheet

Shots: `new-book-light-1440.png`, `new-book-dark-1440.png`, `new-book-light-390.png`.

Critique: S14 "Create New Project" and ALL CAPS labels; S4 the dashed "ADD COVER" tile competes with the title field; S11 Create is disabled with no hint until a title is typed (acceptable, but the asterisk legend is missing).

What Apple would do: a sheet titled "New Book", one grouped form: Title, Author, Series and number on one row, cover well on the right, Cancel and Create.

Fixes:
- P3: Title "New book", sentence-case labels, Series and position on one row.
- P4: Cover well with a plain "Add cover" caption, not caps.

### Book stage

Shots: `book-book-light-1440.png`, `book-book-dark-1440.png`, `book-book-light-390.png`.

Critique:
- S10 and S3: the resume line reads "Chapter 1" (followed by a dash) for "The Stranger at the Gate" while that chapter is number 2 in Contents. The label shows the wrong number (**inferred**: it counts rendered chapters, not the chapter's position).
- S7: the cover sits in a grey gradient tile inside a card, with "Change cover" as a loose label under it.
- S14: "Continue Listening" Title Case; "Assemble in Publish to download" is an instruction in italic grey; em dash in the resume line.
- S2: the page's one job is "where is this book at"; it has no progress (1 of 3 rendered) and no runtime, both of which sit in the header pills instead.

What Apple would do: the Books or Music album header: large cover with shadow, title, author, a row of facts (chapters, rendered, runtime), one primary button (Play or Continue), secondary actions in a More menu.

Fixes:
- P2: Fix the chapter number in the resume line.
- P2: Move runtime and progress from the header pills to a facts row here (pairs with M1).
- P3: Cover without the frame; "Change cover" in the More menu or on hover.
- P3: Sentence case and no em dash.

### Contents stage and New chapter sheet

Shots: `book-contents-light-1440.png`, `book-contents-dark-390.png`, `new-chapter-light-1440.png`, `new-chapter-dark-1440.png`.

Critique:
- S5: the "Stage" column says "Ready" in a blue capsule for chapters that are not rendered; blue reads as active and "Ready" reads as done.
- S4 and S9: header row "#, TITLE, WORDS, STAGE, STATUS" with the STATUS column holding only kebab buttons; leading empty circles are selection checkboxes with no label.
- S2: four actions in the top row (Import manuscript with a "BROWSE" tag, Queue Remaining, + New chapter) plus "Sort A-Z" on a chapter list, where order is the book's order.
- S14: em dash in the bookmarks hint; "Queue Remaining" Title Case.
- S8 at 390: Stage, Status and the row actions are cut off; titles wrap.
- New chapter sheet (good): segmented Start blank / Upload / Paste and a prefilled "Chapter 4"; only nit is that it is a centred modal rather than a sheet attached to the window.

What Apple would do: an inset list (Music's track list): number, title with words as subtitle, trailing status capsule and chevron, swipe or context menu for actions. Selection appears only in Edit mode. Toolbar: "+ New chapter" primary, "Render remaining" secondary, import in the More menu.

Fixes:
- P2: Status capsule that says what is true: "Not rendered" (neutral), "Rendered" (green), "Changed" (orange).
- P2: Inset rows with trailing status and chevron; hide checkboxes until Select; row actions in a context menu (M1 shows the list).
- P2: At 390, keep the status capsule and the actions; drop the Words column first.
- P3: Remove "Sort A-Z" from the chapter list; move Import manuscript to the More menu.
- P4: Copy: "Render remaining", no em dash.

### Cast stage

Shots: `book-cast-light-1440.png`, `book-cast-dark-1440.png`, `book-cast-light-390.png`.

Critique:
- S9: a permanent add-character form (colour, name, speaker, Add) takes the top of the page.
- S10 and S3: "Narrator" shows twice (Book default row and a "Narrator" character using "Studio Narrator" with a prohibited-sign emoji). The emoji is the only sign that the voice cannot render, with no reason given.
- S5: every row carries the same green "Own voice" capsule, so it carries no meaning.
- S14: heading "Characters & Voices" while the tab says Cast; body mentions "the Production editor", which no longer exists.

What Apple would do: Contacts-style inset list with a "+" in the toolbar that opens a small sheet; trailing voice name, chevron to edit; a warning capsule only on rows with a problem.

Fixes:
- P2: Show unavailable voices with a capsule and reason ("Engine off") and a fix link, not an emoji.
- P2: Replace the inline add form with "+ Add character" opening a sheet.
- P3: Drop the "Own voice" capsule unless a row inherits; resolve the duplicate Narrator.
- P3: Copy: heading "Cast", remove "Production editor".
- Related, not duplicated: #517 (voice picker sheet, undo on voice change).

### Lexicon stage

Shots: `book-lexicon-light-1440.png`, `book-lexicon-dark-1440.png`.

Critique: S14 the tab is "Lexicon" and the card says "Pronunciation Lexicon"; S10 the empty state is a plain sentence with no example; S7 a card holding one line.

What Apple would do: Pronunciation as the tab name (users know the word), an inset list of word and respelling with a play button per row, an empty state that shows an example row.

Fixes:
- P3: Rename the tab "Pronunciation"; empty state with one example ("Briar, said like BRY-er") and the Add button.
- P4: Remove the card around a single empty line.

### Publish stage

Shots: `book-publish-light-1440.png`, `book-publish-dark-1440.png`.

Critique:
- S3 flow-walks-the-user: the empty state says "Assemblies are created from the Chapters tab" and offers "Go to Chapters to Assemble", while an "Assemble Project" button sits on this same page and there is no Chapters tab (it is Contents). A dead end with contradictory instructions.
- S14: "Project Assemblies", "Assemble Project" Title Case and jargon.
- S2: no statement of readiness (1 of 3 chapters rendered, so assembly would be partial).

What Apple would do: an Export sheet like Music's or GarageBand's "Share > Export": readiness checklist at top (chapters rendered, cover, metadata), one primary "Export audiobook" button, past exports as an inset list.

Fixes:
- P1: Fix the empty state: one "Export audiobook" path on this page, no pointer to a tab that does not exist.
- P2: Readiness rows at the top with the fix for each missing item.
- P3: Copy: "Exports" instead of "Assemblies", sentence case.

### Backups stage

Shots: `book-backups-light-1440.png`, `book-backups-dark-1440.png`.

Critique: S2 two buttons for the same action ("Create New Backup" header primary and "Create First Backup" in the empty state); S14 Title Case and "Project".

What Apple would do: Time Machine style list of dated snapshots with "Back up now" in the toolbar; or move backups into the book's More menu (M1).

Fixes:
- P3: One "Back up now" button; empty state text only.
- P3: Consider moving Backups out of the stage bar into the More menu (owner call, shown in M1).

### Chapter editor (toolbar, inspector, Cast, Listen, Revise, Write, Stage)

Shots: `editor-cast-light-1440.png`, `editor-cast-dark-1440.png`, `editor-listen-light-1440.png`, `editor-revise-light-1440.png`, `editor-write-light-1440.png`, `editor-stage-dark-1440.png`, `editor-more-menu-light-1440.png`, `editor-listen-light-390.png`, `editor-cast-light-390.png`. Mockup: `proofs/505/mockups/m3-chapter-editor-light.png`, `m3-chapter-editor-dark.png`.

Critique:
- E1, S13 and S8 at 390: the toolbar overflows (icons overlap, title truncates to "2 · The ..."), the mode control shows only the current mode, so Revise, Write and Stage cannot be reached on a phone.
- S10 and S11: in Cast mode the primary footer button reads "Disabled". It names its state, not its action, and gives no reason (engines off). In dark mode it is low contrast (unverified).
- S9: the toolbar has eleven controls: back, chapter menu, previous, next, jump to unrendered, bookmark, show bookmarks, More, then view options, play, a second More, and the inspector toggle. Two "..." menus.
- S9: the More menu lists placeholder tools ("Casting Call", "Script Supervisor", "Plugin") that do nothing yet.
- S7: the inspector's grey panel stops partway down the column, leaving white below. Revise mode's inspector holds one hint line.
- S4: Cast inspector stacks two segmented controls (Select / Voice / Stage / Cue, then Word / Sentence / Paragraph) plus an eyedropper.
- S4 and S15: Write mode mixes a serif caps header ("AUDIO RENDERED", "Edit Text") with monospace body text inside a card inside the page; the other modes use a serif reading face.
- S5: in Listen and Revise every line is underlined in grey, which reads as links or spelling marks.
- S9: Stage view lists the chapter's voices above the text while the inspector lists the same voices.
- S2: two play buttons (toolbar and the player bar).

What Apple would do: Pages and Logic. One unified toolbar: back, title with a chapter menu as the navigation title, the four-mode segmented control, then play, one More menu and the inspector toggle. The inspector is a full-height column. A blocked primary action stays labelled with its verb and a banner says why with a fix button. On iPhone, the modes go in a bottom bar and the inspector becomes a sheet.

Fixes:
- P1: Phone layout: bottom mode bar, voice sheet, compact toolbar (M3). Needs mockup M3 approval.
- P1: Blocked render: keep "Render chapter" as the label, disable it, and show a banner with the reason and an "Open Engines" fix (M3).
- P2: Cut the toolbar to title menu, mode control, play, one More, inspector; move previous, next, jump and bookmarks into the title menu (M3).
- P2: Hide placeholder tools from the More menu until they work (or gate them behind developer mode per the devMode convention).
- P2: Full-height inspector column; give Revise real content (the selected line, its takes) or hide the inspector in Revise.
- P3: One inspector segmented control; brush size becomes a menu.
- P3: Write mode in the same reading face as the other modes, no card in card, sentence-case header.
- P3: Underline only lines that carry a voice colour; plain text otherwise.
- P4: Drop the duplicate voices list from Stage view, or drop it from the inspector while Stage is on.
- Related, not duplicated: #517 (voice picker sheet, undo toast, overrides Show link, sample spinner), #366 (chapter switching).

### Reader

Shots: `reader-light-1440.png`, `reader-dark-1440.png`, `reader-light-390.png`.

Critique: S3 and S10: the page says "Not playing. Press play to follow along." and has no play control; only a fullscreen and a close button. A dead end. S13: close has focus on load (good), the fullscreen icon has no visible label.

What Apple would do: Apple Books' read-along or Music's lyrics view: the text visible from the start with the current line highlighted, and a compact player at the bottom.

Fixes:
- P1: Show the chapter text and a play control on open; highlight follows playback.
- P3: Label the fullscreen button.

### Queue drawer and Activity

Shots: `queue-drawer-light-1440.png`, `queue-drawer-dark-1440.png`, `activity-light-1440.png`, `activity-dark-1440.png`, `activity-light-390.png`.

Critique:
- S14: four names (Queue, Processing Queue, Activity, Global Queue); "Manage your batch audio generation tasks"; "COMPLETED / FAILED HISTORY" caps.
- S10: with nothing queued, "Pause All" / "Pause All Jobs" is still shown as a big tinted bar.
- S9: Activity's Stats column shows CPU, RAM, "Engine calibration: not calibrated, confidence unavailable" and a production tally. That is diagnostics in a user screen; the tally duplicates Settings > About.
- S2: drawer and page do the same job.

What Apple would do: Safari's or Music's downloads popover for the live queue, with a "Show all" leading to a full list. Diagnostics go to an About or Diagnostics pane.

Fixes:
- P2: One name, "Queue"; popover for live items, full page for history (M1). Needs mockup M1 approval.
- P2: Hide Pause when nothing is running.
- P3: Move CPU, RAM and calibration to Settings > About or behind developer mode; keep one production tally.
- P4: Sentence case for "Completed and failed".

### Voices library

Shots: `voices-light-1440.png`, `voices-dark-1440.png`, `voices-light-390.png`, `voices-disabled-dark-1440.png`, `voices-disabled-dark-390.png`. Mockup: `proofs/505/mockups/m4-voices-light.png`, `m4-voices-dark.png`.

Critique:
- S10 and S3: four voices exist, but the default filter "All (0)" excludes disabled voices and the page shows "No Voices Yet. Create your first voice". The empty state is false. The disabled cards (under "Disabled (4)") give no reason and no fix.
- S5: the Class, Gender and Age filter menus have purple, pink and yellow borders; colour as decoration.
- S9: five toolbar buttons (Export disabled, Import, New, Select, Recording Guide) plus My Voices / Discover pills with an emoji.
- S14: "premium AI audio" marketing copy; Title Case.
- S8 at 390: the filters stack at half width; the toolbar becomes five unlabeled icons.

What Apple would do: Contacts or Voice Memos: list on the left, detail on the right, search at the top, "+ New voice" in the toolbar, Import and Select in a More menu. Voices that cannot speak stay in the list with a status capsule; one banner explains the cause and offers the fix.

Fixes:
- P1: "All" includes every voice; disabled voices show an "Engine off" capsule and a banner with "Turn on XTTS" (M4). Needs mockup M4 approval.
- P2: List and detail layout (M4).
- P2: Toolbar: segmented My voices / Discover, Import and More, "+ New voice"; filters as one Filter menu.
- P3: Plain filter borders; copy without "premium AI".

### Voice editor

Shots: `voice-editor-light-1440.png`, `voice-editor-dark-1440.png`, `voice-editor-light-390.png`.

Critique:
- S4 and S7: the page leads with an avatar, an "Upload icon" button and an unlabeled clipboard icon, then a long form; the voice's sample, engine and status are not at the top.
- S5: CLASS purple, GENDER pink, AGE orange, ACCENT and LANGUAGE green labels. This follows design-system 1.16.0 (section headers tinted to their pill hue), so changing it reverses a documented decision; flagged for the owner.
- S10: LANGUAGE and STYLE show empty dashed chip groups with nothing to pick.
- S14: "LANGUAGES (BCP-47, comma-separated)" is jargon; "1-3 sentences describing this voice..." placeholder.
- S13: the clipboard icon button has no visible label.

What Apple would do: Contacts' edit card: header with avatar, name and the primary action (Play sample); then inset grouped sections (About, Sound) with label-value rows and menus; engine status as a row with a capsule.

Fixes:
- P2: Header with name, usage and "Play sample"; engine and status row near the top (M4).
- P2: Inset grouped form with label-value rows; language as a menu of names, not BCP-47 text.
- P3: Hide empty chip groups; label the clipboard button.
- P3: Owner call: keep or drop the tinted field labels (design-system 1.16.0).

### Engines

Shots: `engines-light-1440.png`, `engines-dark-1440.png`, `engines-light-390.png`. Mockup: `proofs/505/mockups/m5-settings-engines-light.png`, `m5-settings-engines-dark.png`.

Critique:
- S2 and S10: both engines are off and "UNVERIFIED", yet nothing on the page says "turn one on to make voices speak". This is the root of the blocked states elsewhere.
- S9: TTS server diagnostics take the top card (port number, health text) ahead of the engines.
- S5: "UNVERIFIED" all-caps orange capsules on every engine; "OFFICIAL" twice per registry card.
- S9: three secondary buttons (Import Plugin (.zip), Refresh Plugins, View Diagnostics) in a row.

What Apple would do: System Settings pane: a banner when nothing works, installed engines as rows with icon, subtitle, status capsule and a switch, available engines as rows with "Get", server status at the bottom, rarely used actions in a More menu.

Fixes:
- P2: "No engine is on" banner with a one-click fix (M5). Needs mockup M5 approval.
- P2: Engines first, server diagnostics last.
- P3: Sentence-case capsules ("Not checked"); one "Official" mark.
- P3: Import, refresh and diagnostics in a More menu.
- Related: #484 (engine icons from manifests).

### Integrations

Shots: `integrations-light-1440.png`, `integrations-dark-1440.png`, `integrations-light-390.png`.

Critique: S9 a developer guide with code paths, a security essay and numbered API sections fills a product page; S7 a card inside a card; S14 em dash, "Developer Integration Guide", "External TTS Gateway".

What Apple would do: a short settings pane: one switch ("Allow outside apps"), the key with Copy and Reset, a status row, and a "Developer guide" link to the docs.

Fixes:
- P3: Reduce to switch, key, status and a docs link; move the guide to the docs site or a disclosure (M5 shows it as "Outside apps" under Settings).
- P4: Copy fixes, no em dash.

### Settings (General, About)

Shots: `settings-light-1440.png`, `settings-dark-1440.png`, `settings-light-390.png`, `settings-about-light-1440.png`, `settings-about-dark-1440.png`.

Critique:
- S9 and S7: a hero card ("STUDIO CONTROLS / Settings") then an inner nav card (General, About) then the content card. Three layers before the first setting.
- S14: an info banner says engines are "managed under Platform", a sidebar heading, not a place.
- S2: About mixes version, plugin count, a production tally with Reset, and runtime diagnostics with LAN URLs.

What Apple would do: System Settings: sidebar list of panes, each pane an inset grouped list of rows with a control on the right. No hero.

Fixes:
- P2: Settings as grouped panes: General, Engines, Outside apps, About (M5). Needs mockup M5 approval.
- P3: Remove the hero card and the "Platform" banner.
- P3: About: version and licences; tally and diagnostics in their own sections.

### Startup and error states

Shots: `startup-error-light-1440.png`, `startup-error-dark-1440.png`, `startup-error-light-390.png`.

Critique: S14 the message shows the raw error ("Failed to fetch") and an em dash; S10 skeleton rows under the error suggest loading continues; Retry now is good (S11).

What Apple would do: a centred "Can't connect to Audiobook Studio" with one sentence on what to check ("Is the Studio window still open in Terminal?") and a Try again button.

Fixes:
- P3: Plain message with the next step; hide skeletons while in error.
- P4: No em dash.

## Mockups awaiting owner approval

| Mockup | Change | Files |
|---|---|---|
| M1 | App shell: stages as one toolbar control, sidebar for destinations, Queue as popover plus page, Activity folded in, Backups and import in More | `proofs/505/mockups/m1-app-shell-book-navigation.html`, `-light.png`, `-dark.png` |
| M2 | Library as a cover-first grid with one toolbar row | `proofs/505/mockups/m2-library.html`, `-light.png`, `-dark.png` |
| M3 | Chapter editor: one toolbar, blocked-render banner, phone bottom mode bar and voice sheet | `proofs/505/mockups/m3-chapter-editor.html`, `-light.png`, `-dark.png` |
| M4 | Voices: list and detail, blocked voices with reason, inset grouped voice editor | `proofs/505/mockups/m4-voices.html`, `-light.png`, `-dark.png` |
| M5 | Settings, Engines and Outside apps as System Settings panes with a "No engine is on" banner | `proofs/505/mockups/m5-settings-engines.html`, `-light.png`, `-dark.png` |

M1 also renames Lexicon to Pronunciation; that is a copy call the owner can take separately.

## Checklist steps not applied

- S16 motion-with-purpose: still screenshots cannot judge motion; not assessed.
- S17 to S19 (mockup approved, built matches mockup, walk the flow live) belong to the build that follows owner approval.
- Contrast (S6) was judged by eye only; numbers come from the #321 axe pass.
