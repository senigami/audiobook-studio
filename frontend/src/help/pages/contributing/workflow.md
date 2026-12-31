---
title: Contribution Workflow
summary: Contributions follow a simple branch-and-pull-request flow, one focused change at a time.
---

> At a glance
> - Fork or branch, then open a pull request.
> - One focused change per PR; squash-merged.
> - Development happens on the `studio-2.0` branch.

## The flow

**Fork, branch from `studio-2.0`, and open a pull request against it.** Keep each PR to one change; they're squash-merged to keep history clean.

## Review

**Expect review on correctness, scope and tests.** A change to behavior updates its spec in `design-docs/specs/` in the same PR. See [Testing & Verification](contributing/testing-verification) and [Engineering Rules](contributing/agent-rules).
