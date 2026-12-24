# Publishing a TTS plugin for Audiobook Studio

So you've built a voice engine and want other people to use it. This page walks through getting it from a folder on your machine to a GitHub repository anyone can install from, and how an engine ends up on Studio's official list.

For the engine contract itself (the methods, hooks and settings), see the [Plugin Guide](plugin-guide.md). For what review looks for, see the [Plugin Submission Guidelines](plugin-submission-guidelines.md).

## Where engines live

Every engine is a plugin folder named `tts_<engine_id>` inside Studio's `tts_engines/` folder. Studio ships with two of them, XTTS (the local engine) and Mixed (which lets one chapter use several engines). Everything else, including the official cloud engines, lives in its own GitHub repository and installs from the Engines page:

- ElevenLabs: [senigami/studio-tts-elevenlabs](https://github.com/senigami/studio-tts-elevenlabs)
- Voxtral: [senigami/studio-tts-voxtral](https://github.com/senigami/studio-tts-voxtral)

Your engine works the same way. One repository, one engine.

## Start from the template

The template lives at [`docs/plugin-sdk/plugin-template/`](plugin-template/). It's a small, working cloud-style engine called Cloud Mock that writes real audio, so you can see the whole path before you replace the insides.

| File | What it's for |
| --- | --- |
| `manifest.json` | Who the engine is and what it can do. Studio reads it before running any of your code. |
| `interface.py` | The stable entry point. It re-exports the engine class that `entry_class` names. |
| `plugin/server/engine.py` | The engine itself (`CloudMockEngine`). Replace the mock synthesis with your real calls. |
| `plugin/core/`, `plugin/studio/` | Suggested places for shared code and custom job handlers. Not required. `plugin/studio/handler.py` is an example only and isn't wired into the manifest. |
| `settings_schema.json` | The settings form Studio draws for your engine. It must be a JSON object at the top level. |
| `requirements.txt` | Your Python dependencies. Studio lists them before install and offers **Install Deps** when they're missing. |
| `tests/test_contract.py` | A first test that renders a line and checks the audio file exists. |

To make it yours:

1. Copy the folder and give it a new home.
2. In `manifest.json`, change `engine_id`, `display_name`, `version`, `entry_class`, `capabilities`, `author`, `license` and `homepage` (the template's `homepage` points at Studio, not at your engine).
3. Rename `CloudMockEngine` to your own class, and keep `interface.py` and `entry_class` pointing at it.
4. Describe your settings in `settings_schema.json` and your packages in `requirements.txt`.
5. Write a `README.md` that says what the engine needs (API keys, a GPU, model downloads) and how its model is licensed.

## The manifest

Studio checks the manifest on every install and every load, before any plugin code runs. A plugin that fails a check doesn't load, and the Engines page says why.

**Required**

| Field | Rule |
| --- | --- |
| `studio_tts_manifest` | `"1.0"` |
| `engine_id` | Lower-case letters and digits, starting with a letter, 2 to 15 characters. The installed folder is `tts_<engine_id>`. |
| `display_name` | The name people see in Studio. |
| `entry_class` | `module:ClassName`, such as `interface:MyEngine`. |
| `capabilities` | A list that includes `"synthesis"`. You can add `"preview"` and `"voice_cloning"`. |
| `sdk_version` | Same major version as the Studio plugin SDK, and a minor version no newer than it. The template uses `"1.0"`. |
| `contract_version`, `settings_schema_version`, `event_envelope_version` | Each `"1.0"`. |

**Worth adding**

- `version`: your engine's own `MAJOR.MINOR.PATCH` version. It shows in the install dialog.
- `min_studio`: the oldest Studio your engine runs on, such as `"2.0.0"`. A Studio older than that refuses the plugin and names both versions.
- `homepage`: shown as a **View Documentation** link when someone opens your engine's settings. (The **Website** row there comes from the official list, so only official engines get one.)
- `behavior`, `resource`, `languages`, `local`, `cloud`, `network`: how Studio should handle your engine. See [Manifest And Hook Declaration Rules](plugin-guide.md#manifest-and-hook-declaration-rules).

**The `distribution` block** tells Studio where the engine comes from. It's optional, and every field inside it is optional too, but each one has to be the right type:

```json
"distribution": {
  "host": "github",
  "base_url": "https://github.com",
  "repo": "your-name/studio-tts-yourengine",
  "git_url": "https://github.com/your-name/studio-tts-yourengine.git",
  "topic": "audiobook-studio-tts",
  "pin_ref": null,
  "official": false
}
```

`host`, `base_url`, `repo`, `git_url` and `topic` are strings, `pin_ref` is a string or `null`, and `official` is `true` or `false`. Leave `official` as `false`: only engines on the official list set it to `true` (see below).

### About `built_in`

You'll see `"built_in": true` in the Mixed engine's manifest. **Leave it out of yours.** Studio decides which engines are built in, and today that's only Mixed. If another manifest sets `built_in`, Studio logs a warning and ignores it.

Built in means two things: the engine can't be uninstalled, and it can be turned on without passing **Verify** first. Every other engine, XTTS included, has to pass **Verify** before its switch turns on.

## Shape the repository

Studio installs a repository by cloning it, so the layout matters:

- `manifest.json` sits at the **root** of the repository, not in a subfolder. The root of the repo becomes the `tts_<engine_id>` folder.
- No symlinks anywhere in the repo. Studio refuses a repository that has one.
- `settings_schema.json` and `requirements.txt` are optional, and also go at the root.
- Don't commit model weights. Download them the first time they're needed.
- Name the repository `studio-tts-<name>` so people can tell what it is. Studio doesn't require this name.
- Add the GitHub topic `audiobook-studio-tts` so people can find it. Studio doesn't search by topic today.

Before you share it, run the tests from a Studio checkout. Copy your folder to `tts_engines/tts_<engine_id>/` and run:

```bash
./venv/bin/python -m pytest tts_engines/tts_<engine_id>/tests
```

Then use **Refresh plugins** from the **...** menu on the Engines page, open your engine, and press **Verify** and **Run Test**.

## Share it with a link

Once the repository is public, anyone can install it. On **Settings > Engines**, under **Available to add**, they paste your link into **Install from GitHub** and press **Install**.

Studio accepts only plain `https://github.com/<owner>/<repo>` links. A trailing `.git` or `/` is fine. Links with a username, password, query or `#fragment` are refused, and so are other hosts.

What happens next:

1. Studio clones the latest commit of your default branch into a staging folder. Nothing is installed yet.
2. It refuses the repo if it contains symlinks, has no `manifest.json` at the root, or its manifest or settings schema fails the checks above. It also refuses an `engine_id` that's already installed.
3. A **Trust this plugin?** dialog shows the engine's name, source link, id, version and every dependency in `requirements.txt`. It's marked **Community**: not reviewed, latest code. Any dependency that installs from a `git+`, `http://` or `https://` address is marked **REMOTE**.
4. **Install Plugin** moves it into `tts_engines/tts_<engine_id>/` and loads it. **Cancel** throws the staged copy away.

People installing from a link get whatever is on your default branch at that moment, so keep it working.

## The official list

The engines under **Available to add** come from [`app/engines/official_registry.json`](https://github.com/senigami/audiobook-studio/blob/studio-2.0/app/engines/official_registry.json) in this repository. Each entry names a repository and pins one exact commit:

```json
{
  "id": "tts_voxtral",
  "name": "Voxtral (Mistral AI)",
  "summary": "Cloud voice cloning from Mistral. Needs a Mistral API key with billing set up.",
  "trust_level": "official",
  "repo_url": "https://github.com/senigami/studio-tts-voxtral.git",
  "commit": "df9221e72b67baff6fd28848a1684a567fdd19e7",
  "version": "1.0.0",
  "homepage": "https://github.com/senigami/studio-tts-voxtral",
  "tags": ["cloud"],
  "min_studio": "2.0.0",
  "requirements": ["Mistral API key with billing"]
}
```

`id`, `name`, `summary`, `trust_level`, `repo_url`, `commit` and `version` are required. `homepage`, `docs_url`, `icon` and `min_studio` are optional text, and `tags`, `compatibility` and `requirements` are optional lists of text. Studio checks the file every time it reads it, and one bad entry makes the whole list fail to load:

- `id` looks like `tts_<engine_id>` and appears only once.
- `trust_level` is `"official"`. Community repositories are never listed.
- `repo_url` is an `https://github.com/<owner>/<repo>` address owned by the project's GitHub account, `senigami`. No other owner can be official.
- `commit` is a full 40-character lower-case commit SHA, never a branch or a tag.
- `version` is `MAJOR.MINOR.PATCH`.

### How the pin works

When someone presses **Get**, Studio looks the repository up in the list and finds its pinned commit. It clones the repository without checking anything out, checks out exactly that commit, and reads back which commit it landed on. If that isn't the pinned one, the install stops. The dialog then says **Official** and "installs the reviewed version (pinned commit)".

The same thing happens if someone pastes an official repository's link into **Install from GitHub**: Studio still installs the pinned commit, not the latest one. If the list can't be read, nothing is pinned and the install is treated as a community one.

### What CI checks

On every pull request, `scripts/check_registry_pins.py` reads `manifest.json` from each engine's repository at its pinned commit and fails if:

- the commit doesn't exist, has no manifest, or isn't on the repository's default branch
- `tts_<engine_id>` in the manifest doesn't match the entry's `id`
- the manifest's `version` doesn't match the entry's `version`
- the manifest's `distribution.git_url` doesn't name the entry's `repo_url`
- the manifest's `distribution.official` isn't `true`

### Releasing a new version of an official engine

1. In the engine's repository, bump `version` in `manifest.json` and merge the change to the default branch.
2. In Audiobook Studio, open a pull request that changes that entry's `commit` to the new commit and its `version` to match.
3. CI checks the new pin against the engine's repository before it can merge.

People who already have the engine keep the version they installed. Studio doesn't update installed engines on its own.

### Getting your engine on the list

Official engines live in their own `senigami/studio-tts-<name>` repositories, because the list only accepts repositories the project owns. If you'd like your engine to join it, open an issue on Audiobook Studio describing the engine first. The [Plugin Submission Guidelines](plugin-submission-guidelines.md) cover what review looks at. Until then, your own repository and a pasted link work for anyone.

## The trust model, in short

Plugins aren't sandboxed. Once installed, a plugin runs with the same access as Studio, including your files and the network. That's why every install shows the source and the dependencies first and waits for a yes.

- **Official** means the project owns the repository and has checked the exact commit people get.
- **Community** means nobody has reviewed it, and people get your latest code.

Either way, keep your plugin inside its lane: no imports from Studio's `app` package, no reading or writing files outside your plugin folder and the output path Studio hands you (Studio keeps your settings for you), and say plainly in your README what goes over the network. More in the Plugin Guide's [Security Boundary and Trust Model](plugin-guide.md#security-boundary-and-trust-model).
