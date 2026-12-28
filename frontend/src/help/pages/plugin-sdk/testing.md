---
title: Testing Your Plugin
summary: Tests travel with the plugin, so an engine proves itself wherever it lives.
---

> At a glance
> - Tests live in the plugin's `tests/` folder.
> - A contract test checks the required methods.
> - A fake context stands in for Studio.

## Plugin tests

**Keep tests in the plugin folder.** pytest picks them up with the app's tests, so the engine is checked in place.

## The contract test

**A contract test confirms the engine has the required methods** and behaves as the contract says. It's the quickest way to catch a broken plugin.

## Without Studio

**The SDK's fake context** lets you test handlers that report progress or look up voices, without running Studio.
