# Voice Bundle & Voice Directory Contract

```
spec_version: 1.21.1
status: active
sources:
  - app/domain/voices/manifest.py
  - app/domain/voices/migration.py
  - app/domain/voices/bundles.py
  - app/db/speakers.py
  - app/api/routers/voices_metadata.py
  - app/db/projects.py
  - design-docs/specs/voice.schema.json
  - design-docs/specs/voice-taxonomy.json
  - design-docs/specs/engine-bundle-template
  - design-docs/specs/voice-bundle-template
```

> **TL;DR:** Voice assets live in a versioned two-level directory (`{VoiceName}/{VariantName}/`); portable bundles are zips with the same layout; all preview audio is MP3, reference samples are WAV, render output is WAV.

## Changelog

| 1.21.1  | 2027-01-02 | §6.6 (#115): checking a publish again while its sample is being made reuses that job instead of starting another. |
| 1.21.0  | 2027-01-01 | §6.6 (#115): an upload must match the preview the user confirmed, a new repo is private unless Public is chosen, and an imported voice's licence carries over when republished. |
| 1.20.0  | 2027-01-01 | §11.3: the stock voice picker gets a language menu and language headings, driven only by the voices' `language` label (#805). |
| 1.19.0 | 2027-01-01 | **Hub consent, provenance and search limits (#115).** New §6.6: publishing is preview then confirm, `POST /upload` requires `consent: true`, search returns `{version, results, has_more}` capped at 50 with the author taken from the repo id, and import downloads the revision it records. §8.1: optional `provenance.hub` (version 1). |
| 1.18.0 | 2026-12-30 | New §6.5 "Hugging Face repo layout". §11.2: the icon prompt's home is `iconPrompt.ts`. Removed pointers to the deleted planning folder. |
| 1.17.0 | 2026-12-29 | **Voices made in Studio export (#713).** §6.1/§6.3/§6.4: export works out `spec`, `spec_version`, `image` and `samples` when the stored `voice.json` lacks them, names the missing tags in its error, and carries `icon.png`. Import accepts `icon.png` and gives the copy a new `id` when the id is taken. |
| 1.16.1 | 2026-12-27 | Correction: import checks versions; strict schema validation runs on export. |
| 1.16.0  | 2026-12-23 | §11 rewritten for the Voices redesign (M4, #547 #548). The catalog grid and the separate Voice Lab page are one page: a voice list beside the voice editor, routed at `/voices/:id?` (`/voices` opens the first voice on a wide window; at phone width the list and the editor take turns). The list shows every voice under "All": a voice whose engine is off stays listed with an "Engine off" capsule, and one banner names the cause and offers the fix ("Turn on <engine>" when one engine would fix them, else Open Engines). Filters (engine, class, gender, age, tags) sit in one Filter menu. The editor header holds the name, "Used in N books" (new `GET /api/voices/usage`, §11.4) and Play sample; everything else is in one More menu. Below it: Sound rows (engine and its state, samples, variants), then About and Details as inset grouped label-value rows, Language as a menu of language names that still stores BCP-47 tags, and an empty many-value field reads "None". Deleting a voice from the editor keeps the page mounted, so the Undo window is the same as the list's. No bundle, data-shape or taxonomy change. |
| 1.15.0  | 2026-12-17 | §11.3: for an engine that declares the `stock_voices` feature (plugin-contract.md 1.14.0), the variant's engine-config panel replaces the free-text REMOTE VOICE ASSET ID box with a searchable voice picker (list from `GET /api/engines/{id}/voices`, search by name or label, a play/pause button per voice with a preview, still a field to paste an id). The choice saves to the same `voice_asset_id` setting and reaches synthesis unchanged. Engines without the flag keep the plain id box. |
| 1.14.0  | 2026-12-14 | §11.1: the copied icon prompt is now the owner's avatar style prompt (vector portrait, charcoal background, studio light from the upper left), kept verbatim in `iconPrompt.ts`, with the voice's description on its `Character:` line (archetype, composed and name-only paths; a placeholder when there is no voice). The prompt text's tracked home is a planning file since removed (#353). |
| 1.13.0  | 2026-12-09 | §6.3/§6.4 import hardening (#354): the upload is capped at the plugin upload ceiling (413). `import_voice_bundle()` rejects any member name containing a backslash or colon, requires each write target to resolve inside the staging root, caps member count and total uncompressed bytes through the `plugin_staging` bounded helpers, streams each member to disk in bounded chunks (never `ZipFile.read`), requires `voice.json` to declare a supported version (`spec_version` major 1, or the legacy `version` 2) and `bundle.json`, when present, to declare `schema_version` 1. The HTTP route runs the import in a threadpool. |
| 1.12.0  | 2026-07-15 | §11 spec sync for voices-variants-round2 (tasks 001–009): the 4-tab Voice Lab shell (Overview/Samples/Variants/Test, `VoiceDetailTabs`) is retired — §11 status note, §11.2's page-composition table, and the icon-controls row now describe the shipped shape: a `<details open>` disclosure panel (voice-level metadata, ex-`OverviewTab`) above a single variant switcher (`VariantsSection`/`VariantsTab`) rendering one `VariantEditor`, which now also owns per-variant engine-config, test-text, and Record-mode sample capture (previously spread across the deleted `TestTab`/`SamplesTab`). Icon upload/replace moved off the old standalone Overview-tab section onto `VoiceDetailHeader`'s avatar directly (`useIconUpload`, upload/replace button + drag-and-drop on the image); the "copy icon prompt" button (§11.2, unchanged behavior) now sits next to it there instead of in `IconUpload.tsx`/Overview tab. §11.1's catalog-card content set corrected to match `VoiceCatalogCard`: default-voice status renders as a star badge (not a text pill), the avatar's ▶/⏸ preview is a hover/focus-reveal overlay (not a separate inline element), Build (or the phase-appropriate primary CTA) is the sole always-visible action button, and the ⋯ `ActionMenu` is Rename Voice / Export Voice Bundle / Set as App Default / Delete. No data-shape, bundle-contract, or taxonomy change — presentation-only correction. |
| 1.11.0  | 2026-07-15 | §11.1's "Copy icon prompt" bullet incorrectly claimed catalog-card scope; the feature is Voice-Lab-only (owner decision, restated here to close DC-013). Restored the never-mounted icon-prompt affordance as an icon-only button next to the existing icon upload control in the Voice Lab Overview tab (`IconUpload.tsx`), reusing `buildIconPrompt()` (`frontend/src/pages/VoiceLab/iconPrompt.ts`, unchanged) unmodified. Hover/keyboard-focus reveals the built prompt via a native `title` tooltip; click copies to the clipboard, with a visible error on a rejected clipboard write. The orphaned old `VoiceIconControls.tsx` implementation (a separate "Copy icon prompt" text button, zero live imports) was deleted rather than re-mounted. |
| 1.10.0  | 2026-07-15 | Added `performance_tags` (array, optional) to §4.2 variant `profile.json` schema — per-variant, user-extensible tone/pace descriptors, normalized server-side (`.strip().lower().replace(' ', '-')`, de-duplicated) in `update_speaker_settings`. Distinct from the character-level `attributes.tone`/`.pace` closed enum. Writable through the existing `POST /api/speaker-profiles/{name}/settings` allowlist and surfaced by both `get_speaker_settings` and `list_speaker_profiles`. |
| 1.9.0   | 2026-07-12 | Owner follow-up to 1.8.0's "residual, flagged, not fixed" note: a resolved-variant with no `sample.mp3` no longer exports a 0-byte sample. `POST /api/voices/huggingface/export` now checks the variant's sample first; if missing, it submits the same sample-generation job the Voice Lab "Test"/"Generate" button does (`app/api/routers/voices_helpers.submit_sample_test_job()`, extracted from `voices_actions.py`'s `/{name}/test` endpoint so both routes share one implementation — not duplicated) and returns `{"status": "generating", "job_id", "message"}` instead of a bundle. `POST /upload` (which calls export internally) propagates the same signal rather than trying to upload a bundle that was never built. The Voice Lab Publish modal shows a "Generating sample…" state and auto-retries the publish every 4s (bounded at 20 attempts, ~80s) until the job completes, then proceeds automatically — no separate manual step. Verified live: the extracted job-submission function produces an identical response (job id + correct audio_url) via the pre-existing `/test` endpoint against real voice data, confirming the extraction preserved behavior exactly. |
| 1.8.0   | 2026-07-12 | Closes the final task (engine-asset inclusion) of the Hugging Face voice-upload workstream — the owner directly resolved the scoping question this session rather than leaving it deferred: a published sample must come from the same variant whose engine asset (`latent.pth`) is published, never mixed across variants/models. New `_resolve_publish_variant()` helper (`app/api/routers/voices_huggingface.py`) picks one variant using the exact same default-variant fallback chain as `bundles.export_voice_bundle` (`state.json`'s `default_variant` → a directory literally named `Default` → first alphabetically); both the sample and any `MODEL_ASSET_NAMES` file are now read from that one variant. `export_hf_voice_bundle()` gains `engine_assets` (writes `assets/<engine_id>/<filename>`, additive/optional) and `sample_engine_id` (appends a `## Sample` section to the generated README naming the model, without modifying `bundles.generate_readme_md`). **Also fixed in the same change** (surfaced while resolving the variant question): the export endpoint's sample lookup previously checked the voice root for `samples/preview.mp3`/`sample.mp3`, paths that don't exist on any real installed voice — samples live inside each variant's own subdirectory — so every real export had silently shipped a 0-byte sample and a README with no playable `widget:` block; confirmed via a live re-export of a real voice both before (0 bytes, no widget) and after (265KB sample, widget present) this fix. The plan's additive `variant_name` override (option (b)) was not built — not requested; only always-resolve-the-default-variant (option (a)) shipped. |
| 1.7.0   | 2026-07-12 | Closes the Hugging Face voice-upload workstream's tasks 002 and 003 (task 004 remained owner-gated at the time; later closed by 1.8.0). **002:** `export_hf_voice_bundle()` (`app/domain/voices/huggingface.py`) now includes the generated `README.md` (reusing `bundles.generate_readme_md`, not duplicating it) and the voice's `icon.png` when present, both additive/optional. When a real sample is being published but the local `voice.json` has no `samples[]` (the common case — only the v1-schema migration ever wrote it), the export synthesizes a `{"path": "samples/preview.mp3", "primary": true}` entry for both the bundle's `voice.json` and the README, so the on-Hub manifest and its own model-card widget agree with each other instead of shipping a non-playable card. **003:** `HFHubClient.upload_files()` switched from N sequential `upload_file()` calls keyed on filename (flattened structure, non-atomic, plus a separate best-effort tag-card push) to one `HfApi.upload_folder()` call — one atomic commit, directory structure preserved (`samples/preview.mp3` no longer becomes `preview.mp3` at repo root), `repo_type="model"` now explicit on both `create_repo` and `upload_folder`. Signature change (`files: list[Path]` → `folder_path: Path`) rippled through `upload_voice_to_hub()` and the `/upload` router (which now passes its extracted bundle directory straight through instead of building a flattened file list). **Frontend wiring completed in the same change:** a new Settings → General → Publishing panel to configure the `huggingface_token` (redacted round-trip, matches the existing `_SECRET_FIELDS` pattern); Voice Lab's "Publish to Hugging Face" control replaced from a disabled "planned" placeholder pill with a real button opening a modal (repo-id input → `POST /api/voices/huggingface/upload` → success state with a Hub link + commit id, or the 422/502 error message surfaced verbatim). Verified live against the real backend: the no-token 422 path, and a real export producing a zip containing `voice.json` + `samples/preview.mp3` + `README.md` + `icon.png`. |
| 1.6.0   | 2026-07-12 | §11 icon upload closes two real gaps found while implementing the D2 crop UI. (1) **`GET /api/voices/{id}/icon` didn't exist** — only the upload `POST` was ever built, so every icon `<img>` in the catalog/Voice Lab had 404'd since the feature originally shipped; added `GET /api/voices/{id}/icon` (`app/api/routers/voices_metadata.py`, `find_secure_file`-contained, 404 when no icon uploaded) actually serving the saved PNG. (2) D2's "crop UI (or error if non-square)" was previously only the reject branch; a non-square source image now opens `IconCropModal` (drag-to-reposition + zoom-slider, canvas-cropped client-side to a square PNG) instead of round-tripping to the server for a 422 — square sources still upload directly, unchanged. Confirms PNG (not JPG) is and remains the correct icon format per this spec and `docs/user-guide/voice-tags-icons.md`; a stale TASKS.md checklist item referencing "JPG" was a wording error, not a spec conflict. |

| Version | Date       | Change                  |
|---------|------------|-------------------------|
| 1.5.1   | 2026-07-03 | Hardening for the HF import download path (`HFHubClient.download_files` in `app/domain/voices/huggingface.py`): filenames from `list_repo_files` are now independently validated with `safe_basename` (rejects path-traversal/absolute-path filenames) before reaching `hf_hub_download`, rather than relying solely on the installed `huggingface_hub` library's own sanitization. Filenames are also pre-filtered to an allowlist (`.wav`/`.mp3`/`.flac`/`.ogg`/`.json`, matching the router's existing audio filter + the `voice.json` manifest) and capped at 20 files per repo before any download call is made, so an oversized or malicious repo listing can't trigger unbounded synchronous downloads. Not covered: no per-file or total byte-size cap — a single oversized file that still matches the extension allowlist can still be downloaded in full (accepted gap, follow-up work). |
| 1.5.0   | 2026-07-03 | §8.1 `provenance` now has a real, live populator: `POST /api/voices/huggingface/import` (`app/api/routers/voices_huggingface.py`, backed by `app/domain/voices/huggingface.py`'s live `HFHubClient`) writes `{"source": "imported", "author": <hub author or org>, "consent_ack": true, "created_at": <iso timestamp>}` through the existing `PATCH /api/voices/{id}/metadata` path after a Hugging Face voice download completes — `source` is `"imported"`, never `"huggingface"` (not a valid enum value). No schema/validator change; this only retires the "no populator yet" note from 1.3.0. |
| 1.4.0   | 2026-07-03 | Phase G (taxonomy v2.0): §8 taxonomy table gains `language` (many-optional, spoken/deliverable languages — distinct from the top-level BCP-47 `languages[]` hard-filter) and `style` (many-optional, delivery style e.g. conversational/narration/characters). Both are additive-only free-multi-value facets wired through the same `validate_and_degrade_attributes`/`validate_attributes_strict` path as `tone`/`timbre`; unknown values degrade to free tags on lenient load and reject with 422+valid-values on strict PATCH. `voice-taxonomy.json` bumped to `taxonomy_version: "2.0"`; `voice.schema.json` `attributes` gains optional `language`/`style` array properties (no `additionalProperties` change; existing `attributes` blocks without these fields remain valid). HF README generator (`app/domain/voices/bundles.py`) emits `as-language-*`/`as-style-*` tags when present. Voice Lab Edit Metadata modal and catalog pill rendering are unaffected code-wise — pills already walk `attributes` generically (`voicePillsFromMetadata`), so the new fields render as `extended`-hue pills with no component changes. |
| 1.3.0   | 2026-07-03 | §8 documents `provenance` (voice.schema.json §provenance) as genuinely read/write through the live metadata endpoints: `GET /api/voices`, `GET /api/voices/{id}`, and `GET /api/voices/search` return it verbatim when present (no fabricated default when absent); `PATCH /api/voices/{id}/metadata` accepts and strictly validates it (`validate_provenance_strict` in `app/domain/voices/taxonomy.py` — unknown fields/values → 422, mirroring `validate_attributes_strict`; free-form string fields capped at 512 chars). No shape change to `voice.schema.json` (the field's shape was already declared there); this only wires the previously-unwired write path. Write is whole-block replace, not merge; no tamper-evidence on `source`/`consent_ack` (acceptable for the current single-user threat model). Population (e.g. by a future HuggingFace import module) is explicitly out of scope and decoupled from this change. |
| 1.2.0   | 2026-06-16 | §8 taxonomy table replaced with actual facets/vocabularies from voice-taxonomy.json (added class/timbre/pace/use_case/quality; replaced age_range→age, corrected gender values, dropped style/emotion_range); §6.3 import validation restated to match code (validates against voice.schema.json, not integer version:2); §6.1/§6.3 WAV samples marked as opt-in (include_source_wavs), MP3 preview is the required per-variant audio asset; §6.1 bundle root contents updated (added bundle.json, README.md; noted .voice.zip extension); §5 get_profile_wavs signature and sort-order corrected (profile_name_or_id arg, lexicographic order); §11 Voice Lab status updated (page and all sections exist, TARGET label removed) |
| 1.1.0   | 2026-06-13 | Added §11 "Voice catalog & Voice Lab UI" — presentation contract for the catalog card content set and the Voice Lab page (TARGET); cross-refs design-system.md for pill tints and §8 for taxonomy values |
| 1.0.0   | 2026-06-10 | Initial canonical spec  |

---

## 1. Purpose

This spec is the binding reference for:

- The on-disk directory layout for voices (V2 nested format).
- JSON schema shapes for `voice.json` and `profile.json`.
- The portable voice bundle (zip) format.
- Audio format rules for every voice-related asset type.
- Voice resolution logic (how a name/variant string maps to a directory).
- Speaker vs. voice profile semantics.
- Attribute taxonomy, tagging requirements, and casting card contracts.

Code that disagrees with this spec is a bug in one or the other.

---

## 2. Audio Format Rules (Owner Directive — Binding)

| Asset type                        | Format | Notes                                      |
|-----------------------------------|--------|--------------------------------------------|
| Reference audio samples (in-dir)  | WAV    | Numbered: `1.wav`, `2.wav`, … up to 5      |
| UI preview / sample audio         | MP3    | `sample.mp3` or `samples/preview.mp3`      |
| Portable bundle preview           | MP3    | `sample.mp3` inside the bundle zip         |
| Chapter / book render output      | WAV    | Produced by synthesis; never MP3           |
| Portable voice bundle container   | ZIP    | Always contains MP3 preview; WAV references are opt-in (`include_source_wavs=True`) |

**MUST NOT** store render output as MP3.
**MUST NOT** store reference samples as MP3 inside the live voices directory.
**MUST** include `sample.mp3` in every bundle exported for distribution.

---

## 3. On-Disk Directory Layout (V2 Nested)

```
voices/
  {VoiceName}/
    voice.json              # V2 root metadata
    {VariantName}/
      profile.json          # Variant metadata
      1.wav                 # Reference audio (numbered, 1–5)
      2.wav
      sample.mp3            # Preview audio shown in UI
      latent.pth            # Engine-specific cached state (optional, engine-owned)
```

- `{VoiceName}` is the display name used in URLs and casting.
- `{VariantName}` is typically `Default` for single-variant voices; additional variants hold engine-specific or stylistic alternatives.
- Numbered WAV files (`1.wav` … `5.wav`) are preferred over `sample.wav`. `get_profile_wavs()` returns comma-separated paths to numbered files first.
- `latent.pth` is engine-specific cached synthesis state; it MUST be treated as opaque by all code outside the owning engine plugin.

**MUST** maintain the two-level `{VoiceName}/{VariantName}/` hierarchy for all V2 voices.
**MUST NOT** place `profile.json` directly under `{VoiceName}/` (that would be the legacy flat layout).

---

## 4. JSON Schemas

> **Two distinct `voice.json` shapes.** The runtime nested-directory `voice.json`
> documented in §4.1 is what the live app reads/writes (`app/domain/voices/manifest.py`,
> `migration.py`): an integer `version: 2` plus `name`/`id`/`default_variant`. The
> separate `design-docs/specs/voice.schema.json` describes the **canonical engine-agnostic
> distribution bundle** format (`spec`, string `spec_version`, `samples`, `attributes`,
> …) used for the HuggingFace voice repo — it does **not** validate the runtime
> §4.1 shape. Do not conflate the two. The distribution-bundle format is **post-v1**
> for the import/export path; the runtime shape below is current.

### 4.1 `voice.json` (runtime root metadata, version 2)

```json
{
  "version": 2,
  "name": "Voice Name",
  "id": "uuid-v4",
  "default_variant": "Default"
}
```

| Field             | Type    | Required | Description                                    |
|-------------------|---------|----------|------------------------------------------------|
| `version`         | integer | Yes      | Schema version; MUST be `2` for V2 voices      |
| `name`            | string  | Yes      | Display name; matches the directory name       |
| `id`              | string  | Yes      | UUID v4; stable across renames                 |
| `default_variant` | string  | Yes      | Name of the variant used when none is specified|

**MUST** include `"version": 2` in all V2 voice metadata.
**MUST NOT** omit `default_variant`; resolution falls back to `"Default"` only when the field is absent and a `Default/` subdirectory exists.

### 4.2 `profile.json` (variant metadata)

```json
{
  "variant_name": "Default",
  "engine": "engine_id",
  "speaker_id": "uuid"
}
```

| Field          | Type   | Required | Description                                          |
|----------------|--------|----------|------------------------------------------------------|
| `variant_name` | string | Yes      | Must match the parent directory name                 |
| `engine`       | string | Yes      | Engine plugin ID that owns this variant              |
| `speaker_id`   | string | Yes      | Stable UUID linking variant to a Speaker DB record   |
| `performance_tags` | array of strings | No | User-extensible per-variant performance tags (tone/pace descriptors), distinct from the character-level `attributes.tone` |

**MUST NOT** branch on `engine` value in core queue/route/UI code; engine-specific behavior belongs in the engine plugin.

---

## 5. Voice Resolution Logic

Given a voice string, the backend resolves it to a variant directory in this order:

1. **Explicit variant** — string is `"Voice Name - Variant"`:
   - Look up `voices/Voice Name/Variant/profile.json`.
2. **Name only** — string is `"Voice Name"`:
   - Read `voices/Voice Name/voice.json` → use `default_variant`.
   - Look up `voices/Voice Name/{default_variant}/profile.json`.
3. **Legacy fallback** — no `voice.json` present:
   - Fall back to `voices/{name}/` flat layout (V1 compatibility path).

`get_profile_wavs(profile_name_or_id)` (`app/db/speakers.py`) resolves the profile directory from a profile name or speaker ID, then returns a comma-separated string of absolute paths for all `.wav` files in that directory (excluding `sample.wav`), sorted in **lexicographic** order. If no numbered WAVs are present, `sample.wav` is returned as the fallback; returns `None` if the profile cannot be resolved.

**MUST** resolve through `voice.json` for all V2 voices; never hard-code variant names in callers.
**MUST NOT** use raw filesystem existence checks as a proxy for voice validity; check `voice.json` schema version.

---

## 6. Portable Voice Bundle (Zip)

A voice bundle is a self-contained zip distributed or imported as a unit.

### 6.1 Required contents

Exported bundles use the `.voice.zip` extension (e.g. `VoiceName.voice.zip`).

```
VoiceName.voice.zip
  voice.json       # Distribution manifest (voice.schema.json format — no integer version field)
  bundle.json      # Export manifest (schema_version, created_at, variants, included_asset_classes)
  README.md        # Generated HuggingFace-compatible README (auto-generated from voice.json)
  icon.png         # The voice's icon, when it has one
  Default/
    profile.json
    sample.mp3     # Preview audio (MP3) — required per-variant audio asset
```

### 6.2 Optional contents

```
  Default/
    1.wav … 5.wav  # Numbered source WAV reference samples (opt-in: include_source_wavs=True)
    latent.pth     # Engine latent cache (engine MUST regenerate if absent)
```

Numbered WAV reference samples are included only when the export API is called with `include_source_wavs=True` (default: `False`). The default export ships only the MP3 preview (plus latent cache if present).

### 6.3 Bundle invariants

**MUST** include `voice.json` at the zip root.
**MUST** include at least one `profile.json` (i.e. at least one variant) in the bundle.
**MUST** include `sample.mp3` per variant for UI preview (the required per-variant audio asset).
**MAY** include numbered `.wav` reference samples per variant when exported with `include_source_wavs=True`; these are not required for a valid bundle.
**MUST NOT** include render output (chapter/book WAV files) in the bundle.
**MUST NOT** require `latent.pth`; engines regenerate it from reference samples if missing.
**MUST** validate versions on import (`_validate_bundle_versions`): `voice.json` carries a `spec_version` with major 1, or the legacy `version: 2`; `bundle.json`, when present, carries `schema_version: 1`. Strict validation against `design-docs/specs/voice.schema.json` runs on export, not on import.

### 6.4 Import and export

- Export: `export_voice_bundle()` strips runtime-only fields (`version`, `default_variant`, `_untagged`, `_taxonomy_version`) from `voice.json` before writing, so the exported manifest conforms to `voice.schema.json`. Numbered WAV sources are included only when `include_source_wavs=True`. A voice made in Studio does not store `spec`, `spec_version`, `image` or `samples`; export fills them in (`samples` lists each variant's `{Variant}/sample.mp3`, default variant first and `primary`). A stored `samples` entry counts only when its file is in the zip. Class, Gender, Age and a language must be set by the user: when one is missing, or no variant has a sample, export answers 400 with a message that says what to do, and the Voices page shows it as a notice.
- Import: `import_voice_bundle()` validates zip structure and path safety before extraction; path traversal in zip entries MUST be rejected (no `../` components, no backslash or colon in a member name, every target inside the staging root). Member count and total uncompressed size are capped, and `voice.json` and `bundle.json` versions are validated before anything is written. When another installed voice already has the bundle's `id`, the copy gets a new one. A bundle without `icon.png` imports with no `image`, so the voice shows its letter avatar. The `voice.json` in a bundle uses the distribution schema shape, not the runtime `"version": 2` integer shape.

---

### 6.5 Hugging Face repo layout

Voices are shared as Hugging Face Hub **model** repos holding loose files at the repo root (not a zip):

```
voice.json            # the voice's stored manifest
README.md             # generated model card
samples/preview.mp3   # the sample the card plays
icon.png              # when the voice has one
assets/<engine_id>/   # precomputed engine files, when the published variant has them
```

- **Discovery:** the tag `audiobook-studio-voice`. Upload sets it, and Studio's search filters on it.
- **Card tags:** `audiobook-studio-voice`, `audiobook-studio-spec-v1`, `text-to-speech`, one `as-<field>-<value>` tag per attribute (`class`, `gender`, `age`, `accent`, `pace`, `language`, `style`, `tone`, `timbre`, `quality`, and `use` for `use_case`), then the free tags.
- **Import from the Hub** takes the repo's audio files as reference samples and fills the description, languages and tags from the model card. It does not read `voice.json` or `assets/`.
- **Versioning `spec_version` (`MAJOR.MINOR`):** adding an optional field is a minor change; renaming, removing or retyping a required field is a major change. Zip import refuses a major other than 1 (§6.3).

### 6.6 Studio's Hub endpoints (`/api/voices/huggingface`)

- **Search** (`GET /search`) returns `{"version": 1, "results": [{hub_id, author, tags, likes}], "has_more"}` with at most 50 results. `author` is the part of `hub_id` before the slash.
- **Import** (`POST /import`) needs `consent: true`, and downloads the exact revision whose card it read.
- **Publish** is two calls. `POST /upload/preview` `{voice_id, hub_id}` builds the bundle and returns `{"version": 1, "status": "ready", "repo_id", "visibility": "new"|"public"|"private", "files", "sample_included", "preview_id"}`, or `status: "generating"` while a missing sample is made; asking again during that time answers with the same job and never starts a second one. It uploads nothing. `POST /upload` `{voice_id, hub_id, consent, preview_id, private}` MUST refuse (422) any request whose `consent` is not the JSON value `true`, and MUST refuse (409, fixed message) when `preview_id` does not match the bundle it just built: `preview_id` covers the repo id, the repo's visibility and every file's name and content. The dialog then shows the new preview with that message. The upload sends exactly the folder that was checked. `private` defaults to `true` and applies only to a new repo; an existing repo keeps its visibility. Source recordings are never in the bundle.
- **Licence carry-over.** The published `voice.json`, README and `provenance.hub.published` use the voice's own `license`, else `provenance.hub.imported.license` when it is a plain licence id (letters, digits, `. _ + -`, at most 64).

---

## 7. Speaker vs. Voice Profile

| Concept          | Definition                                                                 |
|------------------|----------------------------------------------------------------------------|
| **Speaker**      | Named entity (person or character); stored in the `speakers` DB table      |
| **SpeakerProfile** | A variant used for synthesis; maps to one `{VariantName}/profile.json`   |

One Speaker can have multiple SpeakerProfiles (e.g., one per engine, or stylistic variants). The `speaker_id` in `profile.json` is the foreign key linking back to the Speaker row.

**MUST NOT** conflate a Speaker with a single profile; casting logic selects a profile from among a speaker's available profiles.

---

## 8. Attribute Taxonomy

Voices are tagged using the attribute vocabulary defined in `design-docs/specs/voice-taxonomy.json`. The table below reflects the exact facets and value vocabularies in that file. The JSON Schema for the distribution bundle (`design-docs/specs/voice.schema.json`) enforces the same vocabulary and marks `class`, `gender`, and `age` as required fields inside `attributes`.

| Attribute    | Cardinality    | Required | Value vocabulary (from voice-taxonomy.json)                                                                             |
|--------------|----------------|----------|-------------------------------------------------------------------------------------------------------------------------|
| `class`      | one-required   | **Yes**  | `human`, `synthetic`, `creature`, `character`, `deity`                                                                  |
| `gender`     | one-required   | **Yes**  | `feminine`, `masculine`, `neutral`, `ambiguous`, `not-applicable`                                                       |
| `age`        | one-required   | **Yes**  | `child`, `teen`, `young-adult`, `adult`, `middle-aged`, `senior`, `ageless`                                             |
| `accent`     | one-optional   | No       | `none`, `us-general`, `us-southern`, `us-nyc`, `us-midwest`, `us-african-american`, `british-rp`, `british-cockney`, `british-northern`, `scottish`, `irish`, `welsh`, `australian`, `new-zealand`, `canadian`, `south-african`, `indian`, `caribbean`, `european`, `other` |
| `language`   | many-optional  | No       | `english`, `spanish`, `french`, `german`, `italian`, `portuguese`, `polish`, `turkish`, `russian`, `dutch`, `czech`, `arabic`, `chinese`, `japanese`, `korean`, `hindi`, `hungarian`, `other` |
| `style`      | many-optional  | No       | `conversational`, `narration`, `characters`, `social-media`, `educational`, `advertisement`, `entertainment`            |
| `tone`       | many-optional  | No       | `warm`, `friendly`, `calm`, `soothing`, `cheerful`, `upbeat`, `energetic`, `confident`, `authoritative`, `professional`, `serious`, `somber`, `dramatic`, `intense`, `epic`, `mysterious`, `menacing`, `sinister`, `playful`, `quirky`, `sarcastic`, `deadpan`, `gentle`, `wise`, `sensual`, `melancholic`, `heroic`, `villainous` |
| `timbre`     | many-optional  | No       | `deep`, `low`, `high-pitched`, `bright`, `rich`, `resonant`, `booming`, `smooth`, `velvety`, `silky`, `clear`, `crisp`, `soft`, `breathy`, `husky`, `raspy`, `gravelly`, `gritty`, `rough`, `nasal`, `thin`, `light`, `robotic`, `distorted` |
| `pace`       | one-optional   | No       | `slow`, `measured`, `moderate`, `brisk`, `fast`, `variable`                                                             |
| `use_case`   | many-optional  | No       | `audiobook`, `narration`, `character-dialogue`, `storytelling`, `documentary`, `e-learning`, `meditation`, `news`, `podcast`, `advertising`, `gaming`, `animation`, `assistant`, `ivr` |
| `quality`    | many-optional  | No       | `studio-quality`, `clean`, `denoised`, `hi-fi`, `phone-quality`, `vintage`, `multilingual`, `expressive`, `fast-inference` |

`language` (v2.0) is distinct from the top-level BCP-47 `languages[]` array documented in §4.1 —
`languages[]` drives the casting hard-filter (§9), while attribute `language` is a taxonomy-facet
tag for catalog search/filtering (e.g. "voices that can do a Spanish accent/delivery" independent
of the primary spoken language used for casting). A `tags` free-text array (pattern
`^[a-z0-9][a-z0-9-]*$`) is also available for anything the controlled sections cannot hold.

- **Untagged voices MUST NOT produce an error.** Show a warning icon in the UI; do not block synthesis.
- `class`, `gender`, and `age` become required when the user edits and saves a voice (required-on-edit), and are required for a valid distribution bundle (enforced by `voice.schema.json`).
- Casting card recommendations use these attributes to score voice-to-character fit.

### 8.1 `provenance`

`provenance` (`voice.schema.json` §provenance: `source`, `author`, `consent_ack`, `created_at`, and the optional `hub` block below) records where a voice came from. It is read/write through the same live metadata endpoints as `attributes`/`tags`/`description`:

- `GET /api/voices`, `GET /api/voices/{id}`, `GET /api/voices/search` return `provenance` verbatim when present; a voice with no `provenance` block omits the key rather than fabricating a default.
- `PATCH /api/voices/{id}/metadata` accepts a `provenance` object and strictly validates it (`validate_provenance_strict` in `app/domain/voices/taxonomy.py`): `source` MUST be one of `recorded`/`cloned`/`imported`/`designed`; unknown fields or wrong types → 422, mirroring the `attributes` strict-validation pattern (§C2). Free-form string fields (`author`, `created_at`) are capped at 512 characters.
- **The write is whole-block REPLACE, not merge.** `PATCH {"provenance": {"source": "recorded"}}` fully replaces any existing `provenance` block — a partial object silently drops fields not included in the request. Callers that want to update one field must resend the full block.
- **This endpoint only persists what it is given — it does not populate `provenance` itself.** Population is owned by whichever caller sets it. As of 1.5.0, `POST /api/voices/huggingface/import` (`app/api/routers/voices_huggingface.py`) is a live, wired populator: it writes through this same `PATCH` path after a Hugging Face download, decoupled from the field definition/validation here. There is no tamper-evidence on `source`/`consent_ack` today — any client with PATCH access can assert an arbitrary provenance claim (e.g. mark a cloned voice `source: "recorded"`). Acceptable for the current single-user local-first threat model; revisit if `provenance` becomes load-bearing for a trust decision.
- **`provenance.hub`** records the Hugging Face side: `{"version": 1, "imported": record, "published": record}`, both records optional, each exactly `{"repo_id", "revision", "license"}` (`revision` and `license` are `null` when unknown). Import writes `imported`; a successful publish writes `published` with the commit it made and keeps `imported`. It is validated on load (`app/domain/voices/hub_provenance.py`): an unreadable block or another `version` is left out of the loaded voice, stays on disk, and is not overwritten by a publish. A voice without it loads as before. The voice's details show it.

---

## 9. Casting Card Contract

A casting card is the recommendation payload returned by the casting API for matching a voice variant to a character.

> The upstream stage that would produce the `character` brief this contract's caller
> (`cast_voices()`) scores against is tracked in #429.

| Field             | Type    | Description                                              |
|-------------------|---------|----------------------------------------------------------|
| `voice_id`        | string  | UUID from `voice.json`                                   |
| `variant_name`    | string  | Matched variant                                          |
| `score`           | float   | Fit score 0.0–1.0                                        |
| `attribute_match` | object  | Per-attribute match detail                               |
| `reason`          | string  | Human-readable justification (optional)                  |

**MUST NOT** hard-code engine IDs in casting logic; scoring is attribute-based.

---

## 10. Legacy (V1) Compatibility

The flat V1 layout (`voices/{name}/sample.wav`, `voices/{name}/config.json`) is supported only by the read path for migration. The migration path converts V1 voices to V2 on first access or via explicit migration API.

**MUST NOT** write new voices in V1 format.
**MUST NOT** delete V1 voices without migrating them first.

---

## 11. Voices Page UI (list and voice editor)

This section owns the **presentation** of the voice data defined above (§3–§9). It does
not redefine any data shape: attribute values come from the taxonomy in §8, the casting
card payload is §9, and the bundle/export contract is §6. Where this section needs a
visual rule (pill tints, category colours) it **cross-references**
`design-docs/specs/design-system.md` rather than restating it.

> **Status — shipped (M4, #547 #548).** One page, `frontend/src/pages/Voices/VoicesPage.tsx`,
> routed at **`/voices/:id?`**: the voice list (`VoiceList.tsx`) beside the voice editor
> (`frontend/src/pages/VoiceLab/VoiceDetail.tsx`), as in Contacts. The catalog card grid
> and the separate Voice Lab page are retired. On a wide window `/voices` opens the first
> voice; at phone width (768px and below) the list and the editor take turns and the
> editor has a back button. On a wide window `/voices` moves to the first voice's own URL
> (`replace`), so searching or filtering never swaps the open editor. An id that names no
> voice, speaker or voice folder goes back to `/voices`; the redirect waits for speakers and
> voice details, and a known speaker id waits for its profiles.
>
> Canonical design source: `proofs/505/mockups/m4-voices.html` (owner-approved).

### 11.1 Toolbar and voice list

| Element         | Content                                                                                                   |
|-----------------|-----------------------------------------------------------------------------------------------------------|
| Toolbar         | Segmented **My voices / Discover**, Import (icon button, voice bundle `.zip`), More (Export voice…, Select voices, Recording guide), and **New voice**. In the window toolbar on a wide window; its own row at 1024px and below; at 480px and below New voice shows only its plus sign |
| Search + Filter | A search field and one **Filter** menu holding Engine (All, each ready engine, Engine off, each with its count) plus Class, Gender, Age and Tags. The button shows how many filters apply; Clear filters resets them |
| Row             | Avatar (uploaded icon or initial), name, subtitle "Class · Engine · N variants", then trailing: a star for the app default, an **Engine off** (warning) or **Building** (neutral) capsule. The selected row is `aria-current`; in select mode rows toggle and a bulk bar offers Export and Delete |
| Banner          | When any voice can't speak: "N voices can't speak yet" with one sentence for why and one fix, worded from the engines' own names and states (never their ids). One named engine that can be turned on gets **Turn on <engine>**; otherwise **Open Engines** |
| Empty states    | No voices: "No voices yet" with New voice. Voices but no matches: "No matches" with Clear filters |

- **"All" is every voice.** A voice whose engine is off or missing is not hidden behind a
  filter; it stays listed with its capsule, and the banner says how to fix it.
- **Pill tints** are a presentation concern owned by `design-docs/specs/design-system.md`.
  Filter controls use plain borders (no category tint).
- Untagged voices still render (warning affordance per §8), they MUST NOT error.

**MUST** decide "can speak" from the engine's own state (enabled and ready; a variant with
no engine falls back to the first ready engine), never from an engine id.

### 11.2 Voice editor

| Region          | Content                                                                                          |
|-----------------|--------------------------------------------------------------------------------------------------|
| Header          | Avatar (drop an image on it to upload the icon), name, usage line ("Used in N books", "Not used in a book yet"), and the primary action: **Play sample** (Pause while playing; **Build voice** when there is no sample yet and the voice can be built; disabled with "This voice's engine is off" otherwise). One More menu: Build voice, Rename voice…, Upload/Replace icon…, Copy icon prompt, Export voice…, Publish to Hugging Face…, Set as app default, Delete voice |
| Sound           | Inset rows: **Engine** (display name and an On / Off / Not ready / Not installed capsule; opens Engines), **Samples** (recording count) and **Variants** (names); the last two move focus to the variant editor |
| About           | Inset label-value rows: Description, Class*, Gender*, Age* and Accent as menus, **Language** as a menu of language names (shown through `Intl.DisplayNames`, stored as BCP-47 tags for casting) |
| Details         | Character (the library quick-pick, overwrites class, gender and age), the many-value fields (Language tags, Style, Use case, Quality) as removable pills with an add button, and free Tags. An empty field reads "None" |
| Save            | Explicit Save: disabled until something changes, while class, gender or age is missing ("Class, gender and age are needed to save."), and again after a save. A 422 shows the server's text as sent |
| Variant editor  | Unchanged from before: the variant switcher and one `VariantEditor` (samples, Record mode, build, engine settings, stock voice picker §11.3, test line, Add variant, Move variant) |

- An Unassigned voice (variants with no speaker) finds its details by name; Save, the icon
  and Publish use that voice folder's id, never the list's made-up `unassigned-` id.
- Save sends description and tags as they stand, so an empty description or no tags clears them.
- Field labels keep their category tint (design-system 1.16.0).
- **Copy icon prompt** is the owner's avatar style prompt, verbatim, with only its
  `Character:` line built from the voice (archetype appearance, then composed attribute
  description, then the quoted voice name; `[CHARACTER_DESCRIPTION]` with no voice). The
  prompt text lives in `frontend/src/pages/VoiceLab/iconPrompt.ts`.
- **Delete voice** hides the voice and its variants at once and shows the Undo toast; the
  request goes out after the undo window. Deleting the open voice returns to `/voices` on
  the same mounted page (the page-fade key is the same for every `/voices` path), so the
  undo window is not cut short.
- **Export** is the §6 bundle contract; HF publish ships the same layout.

**MUST** drive previews from MP3 preview audio, never the WAV reference samples (§2).
**MUST** route export through the §6 bundle contract.
**MUST NOT** branch on engine ID in the page's layout or behaviour; engine specifics live
behind the variant's engine settings (§4.2) and the engines' own display names and states.

### 11.3 Stock voice picker (engines that offer a voice list)

In a variant's engine-config panel, the voice choice depends on what the engine declares,
never on its id:

- **Engine declares `stock_voices`** (plugin-contract.md 1.14.0): a searchable list from
  `GET /api/engines/{id}/voices` replaces the REMOTE VOICE ASSET ID box. Search matches
  name, labels and category. Each voice with a `preview_url` has a play/pause button that
  plays on the shared player (scope `preview`, one preview at a time). Clicking a row
  chooses it. A field below it still takes a pasted id, because a shared or cloned voice
  is a valid id that no list shows. A failed list shows the server's plain message, and
  the paste field keeps working.
- **Otherwise** (cloud engine or `voice_asset_id` capability): the plain id box, unchanged.

When any voice states `labels.language` (a BCP-47 tag; `_` is read as `-`), the picker adds
a native **Language** menu of plain names (`Intl.DisplayNames`, "English (United Kingdom)")
with **All languages**, groups the rows under language headings (voices that state none under
"Language not stated") and shows the name in place of the tag in each row. It starts on the
saved voice's language, else the browser's when the list has it, else all languages. Search
works within the choice. With no `language` label on any voice there is no menu or heading.
Accent and other labels never count as a language. The listbox has one tab stop; Up, Down,
Home and End move between voices, Enter or Space chooses.

Either way the value saves as the variant's `voice_asset_id` and reaches synthesis through
the usual synthesis-settings path.

### 11.4 Voice usage (`GET /api/voices/usage`)

The editor's usage line comes from one read-only endpoint:

```json
{ "version": 1, "profiles": { "<profile name>": ["<project id>", "..."] } }
```

A profile counts as used by a book when the book, any of its chapters, any of its
characters, or any of its lines names it (`speaker_profile_name`). Each list holds
distinct project ids, sorted. The page counts a voice's books as the union across its
variants, so a book that uses two variants of one voice counts once.
