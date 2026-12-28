---
title: Testing & Verification
summary: A change is done when it's verified: backend, lint and frontend.
---

> At a glance
> - pytest for the backend and plugins.
> - ruff for Python lint.
> - vitest and the build for the frontend.
> - Bug fixes come with a test that fails without the fix.

## What to run

- **pytest:** backend and plugin tests.
- **ruff:** Python lint.
- **vitest and the build:** frontend tests (run the files you touched, not the whole suite at once).

## The bar

**Changes ship with tests.** A bug-fix test must fail when the fix is reverted. Mock only at boundaries, and never wait on fixed sleeps. The full standard is in `design-docs/specs/testing-standards.md`. Plugin tests live with their plugin; see [Testing Your Plugin](plugin-sdk/testing).
