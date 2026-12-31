# Changelog

Repo release versions for Audiobook Studio. One entry per cut, newest first.

This is the **release ledger**: what the whole repo was, at a version, on a date. It is not the
product narrative. `wiki/Changelog.md` is the user-facing story of what changed and why, written for
readers of the app rather than readers of the repo, and the two move independently on purpose.

A release version moves **only on the owner's explicit approval**. Component versions
(`package.json`, `frontend/package.json`, `pyproject.toml`, and every versioned contract: plugin
manifest, SDK, event envelope, voice bundle, casting card) bump continuously as their own content
changes and are allowed to disagree with this number and with each other. Treating a component bump
as if it advanced the repo's release is the mistake this file exists to prevent. The policy is stated
once in `CLAUDE.md` under "Versioning".

Cutting a release means three things happen together: an entry lands here, a `vX.Y.Z` git tag is
created, and any living "current state" document is refreshed to describe that release rather than an
unspecified "current".

## 2.0.1 - 2026-12-31

Bug fixes on top of 2.0.0, plus four cloud engines listed as beta on the Engines page (#799). Tag
`v2.0.1`. Milestone `2.0.1` lists every issue. What changed for people using the app is in
`wiki/Changelog.md`. No schema migration and no contract version change.

## 2.0.0 - 2026-12-31

The first release of the Studio 2.0 line, following `v1.8.5` (2026-04-06). Tag `v2.0.0`. Work ran from
2026-04-08, almost nine months. What changed for people using the app is in `wiki/Changelog.md`.
