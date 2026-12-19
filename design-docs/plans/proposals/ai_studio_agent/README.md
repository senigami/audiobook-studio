# AI Studio Agent (post-2.0, 50,000 foot view)

## 1. The idea
Audiobook Studio gets an agent that lives inside the server and can call the Claude, Codex or Gemini CLIs (or an API key) on the user's behalf. It reads a manuscript, builds a small knowledge base about the book, and proposes characters, casting, emotions and cues. The user reviews every proposal; the agent never assigns or renders on its own.

## 2. Building blocks

**Provider registration.** A Settings page lists the local CLIs it found (claude, codex, agy) and any API keys the user adds. Each provider is off until switched on. A consent screen says plainly that chapter text will be sent to that vendor, and it is asked once per provider per book. Provider entries follow the same pattern as the engine registry (`app/engines/official_registry.py`, manifest plus version check). Keys stay local and are never logged.

**The in-server agent and jobs.** Each ask ("cast this chapter", "scan this book") is a `StudioTask` on the existing orchestrator (`app/orchestration/tasks/base.py`), so it gets the queue, progress, cancel and restart handling for free. The task spawns the CLI as a child process, streams its output back as events, and has a time limit and an output size limit. Results land as proposals the user accepts, never as direct writes.

**Indexes.** Three small lookups the agent queries instead of reading everything: the voice library (name, gender, age, accent, tags, sample), the cast so far (characters, assignments), and book knowledge (characters, scenes, threads per chapter). Rebuilt when the book changes.

**Reusable text-analysis scripts.** Plain scripts the agent calls, each with a fixed JSON output: find characters, split scenes, find dialogue and speakers, track plot threads, suggest emotion and delivery cues. Output is the Performance Script format (`chapter_segments.performance_data`; spec in `design-docs/specs/performance-script-format.md`, prompt drafts in `proposals/performance_script_model/02` and `05`). Re-running never overwrites user choices.

**What to borrow.**
- repo-hub `helper_jobs.py`: one job at a time, child process in its own session, stripped environment (only PATH, HOME and a few more), per-CLI argument sets (claude `--print` with `--restricted` and read-only tools; codex `exec -s read-only`; agy `--sandbox`), 180 second timeout, 256 KB output cap, "not signed in" detection from stderr.
- repo-hub `helper_prompts.py`: a fixed preface that says read-only, plus a secret scanner that refuses a prompt containing keys or tokens. `local_only.py`: loopback or paired device only for routes that spawn processes.
- repo-hub `outsource_backends.py` and `helper_jobs.cli_path`: find each CLI, check its version, allow a path override by environment variable.
- shadow_slave `.agent/prose-map/` (`tools/build.py`, `tools/prose.py`, `docs/03-corpus-and-prose-map.md`): a derived, rebuildable index with `char`, `scene`, `threads` queries. The model for our book knowledge index.
- shadow_slave `story/continuity/` (`characters.md`, `scenery.md`, `series-arc.md`, `chapter-index.md`) and `story/prompts/characters.txt`: what a book knowledge record contains, and existing character prompts.
- shadow_slave `.claude/skills/chapter-scan-group`, `volume-planning`, `visual-reference`: scene breakdowns, plot-thread ledger, character visuals.
- shadow_slave `story/personas/` (`author-voice.md`, `editor-continuity.md`, `editor-flow.md`, `editor-fidelity.md`) and agents Obel (canon keeper) and Tamar (verifier): rule sets for story work and the "report the collision, do not resolve it" habit.

## 3. What it would do for users
- AI casting call (#429): detect who speaks each line, propose characters, voices, emotions and cues for review.
- Audition (#430): the agent shortlists 2 to 4 voices for a line, the existing audition flow renders them.
- Pronunciation help (#428): scan for names and odd words, propose lexicon entries and scope (book, series, global).
- Cast consistency check: flag a character who changes voice or a line with an unclear speaker.
- Character sheets: auto-draft profiles and a voice brief per character.
- Chapter and book summaries, scene lists and "where is this character" lookups.
- Cue cleanup: suggest tuned pacing, pauses and emphasis across a chapter.
- Ask-the-book chat for authors (later, optional).

## 4. Phases
1. **Provider registry and consent** (small). Detect CLIs, add keys, consent screen, a "test connection" button. Unlocks: everything else; nothing sent yet.
2. **Agent job runner** (medium). `StudioTask` that runs a CLI safely, streams events, shows proposals in the UI. Unlocks: one working end-to-end ask, such as pronunciation scan (#428).
3. **Indexes and analysis scripts** (medium to large). Voice index, cast index, book knowledge index, character and scene scripts. Unlocks: AI casting call (#429) with emotion and cue suggestions.
4. **Audition and consistency** (small to medium). Shortlist voices, run audition (#430), cast checks. Unlocks: a full cast-and-hear loop.
5. **Extras** (open ended). Character sheets, summaries, ask-the-book.

## 5. Open questions for the owner
1. Should the default be local-only models and CLIs, with API keys as an advanced option?
2. Is one consent per provider per book right, or one per provider for good?
3. Should the agent ever write to the book itself (edit text, fix typos), or stay proposal-only for cast and cues?
4. Do we copy the shadow_slave scripts into this repo, or let users point Studio at their own book-knowledge folder?
5. Is there a monthly spend cap or token budget the agent must respect (as repo-hub tracks usage)?

## 6. Sources read
- /Users/stevendunn/GitHub/skill-arsenal/repo-hub/ (README.md, helper_jobs.py, helper_prompts.py, local_only.py, outsource_backends.py); note `~/.claude/repo-hub` holds only its data
- /Users/stevendunn/GitHub-Steven/shadow_slave/ (CLAUDE.md, docs/03-corpus-and-prose-map.md, .agent/prose-map/, story/continuity/, story/personas/, story/prompts/, .claude/skills/, .claude/agents/_shared/crew-doctrine.md)
- /Users/stevendunn/GitHub-Steven/audiobook-factory/ (design-docs/plans/proposals/performance_script_model/02 and 05, app/engines/official_registry.py, app/orchestration/tasks/, app/api/routers/voices*.py names only)
- GitHub issues #428, #429, #430 (#432 was named in the brief but not opened beyond the list; not checked)
