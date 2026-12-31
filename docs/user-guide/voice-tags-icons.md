# Voice Tags and Icons

A library of forty voices called "Voice 1" through "Voice 40" is a library nobody can cast from.
Every voice can carry attributes from a fixed list, free tags, and a square picture. They power
search, filtering, and the **Suggest voices** ranking on the Cast tab.

---

## Tag taxonomy

Attributes come from a fixed taxonomy (`design-docs/specs/voice-taxonomy.json`, v2.0). The table
below lists each field, its cardinality, and the accepted values.

| Field | Cardinality | Accepted values |
|---|---|---|
| `class` | one, **required** | `human` `synthetic` `creature` `character` `deity` |
| `gender` | one, **required** | `feminine` `masculine` `neutral` `ambiguous` `not-applicable` |
| `age` | one, **required** | `child` `teen` `young-adult` `adult` `middle-aged` `senior` `ageless` |
| `accent` | one, optional | `none` `us-general` `us-southern` `us-nyc` `us-midwest` `us-african-american` `british-rp` `british-cockney` `british-northern` `scottish` `irish` `welsh` `australian` `new-zealand` `canadian` `south-african` `indian` `caribbean` `european` `other` |
| `language[]` | many, optional | `english` `spanish` `french` `german` `italian` `portuguese` `polish` `turkish` `russian` `dutch` `czech` `arabic` `chinese` `japanese` `korean` `hindi` `hungarian` `other` |
| `style[]` | many, optional | `conversational` `narration` `characters` `social-media` `educational` `advertisement` `entertainment` |
| `tone[]` | many, optional | `warm` `friendly` `calm` `soothing` `cheerful` `upbeat` `energetic` `confident` `authoritative` `professional` `serious` `somber` `dramatic` `intense` `epic` `mysterious` `menacing` `sinister` `playful` `quirky` `sarcastic` `deadpan` `gentle` `wise` `sensual` `melancholic` `heroic` `villainous` |
| `timbre[]` | many, optional | `deep` `low` `high-pitched` `bright` `rich` `resonant` `booming` `smooth` `velvety` `silky` `clear` `crisp` `soft` `breathy` `husky` `raspy` `gravelly` `gritty` `rough` `nasal` `thin` `light` `robotic` `distorted` |
| `pace` | one, optional | `slow` `measured` `moderate` `brisk` `fast` `variable` |
| `use_case[]` | many, optional | `audiobook` `narration` `character-dialogue` `storytelling` `documentary` `e-learning` `meditation` `news` `podcast` `advertising` `gaming` `animation` `assistant` `ivr` |
| `quality[]` | many, optional | `studio-quality` `clean` `denoised` `hi-fi` `phone-quality` `vintage` `multilingual` `expressive` `fast-inference` |

`language[]` is a catalog-search facet (e.g. "voices that can deliver Spanish") and is separate
from the top-level `languages[]` array on `voice.json` (BCP-47 language codes).

`class`, `gender`, and `age` are required for a voice to be considered fully tagged and
to rank well in voice suggestions. A voice that is missing any of these three shows a
**"Not tagged"** chip on its card and is left out of attribute filtering until it is tagged.

In addition to controlled attributes, `tags[]` holds any number of free-form strings such
as `cowboy`, `wizard`, or `grandmother`. Free tags follow the pattern `^[a-z0-9][a-z0-9-]*$`
(lowercase, hyphen-separated). If a value that belongs to a controlled field (for example
`class`) is not a recognized enum value, the loader demotes it to a free tag rather than
dropping it, so no data is lost on import.

The `use_case` field maps to Hugging Face tags with the prefix `as-use-`, for example
`audiobook` becomes `as-use-audiobook` in the exported README YAML front-matter.

---

## Icon requirements

Each voice can have a square cover image stored as `icon.png` in the voice folder. The
server enforces these rules on upload:

- **Format:** PNG (the server normalizes other common formats to PNG on save).
- **Aspect ratio:** exactly 1:1. Uploads that are not square return HTTP 422. The upload
  shows a crop step before sending.
- **Recommended size:** 512x512 px or larger.

The `image` field in `voice.json` holds the relative path, typically `"icon.png"`. If the
field is absent or the file is missing, Studio shows a placeholder avatar.

---

## Tagging a voice: step-by-step walkthrough

### Spotting an untagged voice

When a voice is missing `class`, `gender`, or `age`, its card on the Voices page shows a small
**"Not tagged"** chip below the voice name. Clicking the chip opens the Edit Metadata
modal directly.

### Opening the editor

1. Find the voice on the **Voices** page, or open it in the Voice Lab.
2. Open its menu (the three-dot button).
3. Select **Edit Metadata**.

The Edit Metadata modal has three sections: **Description**, **Attributes**, and
**Free tags**.

### Filling in attributes

- **Class, Gender, Age** are dropdown selects. All three are required before you can save.
  The save button stays disabled until all three have a value.
- **Accent, Pace** are single-select dropdowns (optional).
- **Tone, Timbre, Use case, Quality** are multi-chip selects. Click a chip to toggle it on
  or off. You can select as many as apply.

### Adding free tags

The **Free tags** field accepts comma-separated or space-separated lowercase words. Tags
autocomplete from values already used elsewhere in your catalog. Press Enter or comma to
confirm a tag. Tags that contain uppercase letters or spaces are normalized automatically
(converted to lowercase, spaces replaced with hyphens).

### Uploading an icon

1. Click the avatar placeholder or the **Upload icon** button in the modal.
2. If the image is not square, a crop step appears. Frame the picture and confirm.
3. Click **Save** to write `icon.png` to the voice folder and update `voice.json`.

### Saving

Click **Save**. The modal closes and the voice's card updates straight away. The "Not
tagged" chip disappears once all three required attributes (`class`, `gender`, `age`) are
set.

---

## Search and filtering

The Voices page search filters by `name`, `description`, and `tags[]` simultaneously.
Attribute filter pills above the voice list let you narrow by `class`, `gender`, `age`,
and `use_case`. Multiple values within one field are treated as OR; values across different
fields are treated as AND. Voices that have no attributes set still appear in unfiltered
views but are excluded when any attribute filter is active.

---

## Voice suggestions

On the book's **Cast** tab, open a character's menu and choose **Suggest voices**. Studio
scores your library against the character and lists the best matches with a short reason
for each. `class`, `gender` and `age` matches count most; `tone`, `timbre` and `accent`
words that appear in the character's description add a little. A voice with none of that
but a description gets a small fallback score. No voice is ever assigned automatically; you click a card to confirm
the choice.
