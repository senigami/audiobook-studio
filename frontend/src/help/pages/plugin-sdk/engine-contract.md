---
title: Engine Contract & Hooks
summary: An engine implements a small, published contract: five required methods and a few optional ones.
---

> At a glance
> - `info / check_env / check_request / synthesize / settings_schema`.
> - Optional: `preview`, `check_output`, `shutdown`.
> - Signatures are checked when the plugin loads.

## The five required methods

```
class MyEngine(StudioTTSEngine):
    def info(self): ...             # metadata for the registry
    def check_env(self): ...        # can this engine run here?
    def check_request(self, req): ...  # check a request before running it
    def synthesize(self, req): ...  # write audio to req.output_path
    def settings_schema(self): ...  # JSON Schema for the settings form
```

## Optional overrides

- `preview(req)`: a quick preview (defaults to `synthesize`).
- `check_output(req, result)`: reject bad audio with a reason (defaults to accepting it).
- `shutdown()`: clean up on unload (defaults to doing nothing).

An engine with ready-made voices declares the `stock_voices` feature and lists them with `list_voices(settings)`.

An engine that can tell how much of an account's allowance is spent declares the `account_usage` feature and returns an `AccountUsage` from `account_usage(settings)` (SDK 1.8). It is drawn as a bar; set `period_starts_at` (SDK 1.9) only when your service states how long the period is, and today is marked on it. When the allowance is gone, put an `AllowanceExhaustedError` in `TTSResult.exception` so Studio says so in plain words.

## Rules

**Engines run in the TTS Server, not the app.** Don't import app modules, start background threads at import, or write outside the plugin's folders and the output path. Voice building goes through the same contract.
