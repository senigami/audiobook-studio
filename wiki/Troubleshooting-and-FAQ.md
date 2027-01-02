# Troubleshooting and FAQ

When something acts possessed, start here.

## Why did my render fail?

Open the Queue page (**Queue** in the sidebar, then **Show all**) and read the failed row. In the chapter itself, the workspace says how many lines failed and why, in plain words, and offers the next step: retry those lines, open the engine's settings, or switch voice.

Common causes:

- The engine isn't installed, isn't verified, or lost its API key. Check **Engines**.
- A cloud engine refused the request (wrong key, plan used up, too many requests). The message says which. When the plan is used up, the engine's row on the Engines page shows how much is left and when it resets.
- The engine rejected its own audio as cut off. Try the line again, or shorten it.
- The disk is full.

The full details are in `logs/studio.log`, under the reference code shown in the message.

## Why does the voice sound robotic?

- Use clean samples with no background noise or music.
- Keep the same distance from the microphone in every sample.
- Try a different set of samples, rebuild, and test again in the Voice Lab. Version history keeps the old build if the new one is worse.

See the [[Recording Guide]].

## Why can't I see a cloud engine like Voxtral or ElevenLabs?

They don't come with Studio. Install them under **Available to add** on the **Engines** page. A voice already set to one of them keeps its settings and says the engine isn't installed until you do.

## How do I fix a "long sentence" warning?

Open the chapter, switch to **Revise**, and use **Split in two** on the long line. Or edit the text in **Write** and add a full stop somewhere sensible.

## A phone on my network can look but not change anything

Turn on **LAN Access** under **Settings > General**, from the computer running Studio.

## My browser shows a page about a refused host

Studio only answers to `localhost`, names ending in `.localhost`, IP addresses and this computer's own name. To use another name (a router DNS name, for example), add it to `allowed_hosts` in your settings, or start Studio with `AUDIOBOOK_STUDIO_ALLOWED_HOSTS` set to a comma-separated list.

## Do old links still work?

Yes. `/project/<id>` and `/chapter/<id>` open the matching book tab or chapter, `/project/<id>/details` opens the book's **Book** tab, and `/settings/engines` and `/settings/api` go to **Engines** and **Outside apps**.

## How to

### Retry a failed job

1. Open the Queue page: **Queue** in the sidebar, then **Show all**.
2. Find the failed row (red label).
3. Press **Retry**.

### Rebuild a voice

1. Open **Voices** and click the voice.
2. In the Voice Lab, add or remove samples.
3. Press **Build** to rebuild, then **Test**.

### Set up Voxtral

1. Open **Engines**.
2. Under **Available to add**, install **Voxtral**, then expand its card.
3. Enter your Mistral API key and press **Verify**.
4. In the Voice Lab, set a voice's engine to Voxtral.

### Cast the narrator and characters

1. Open a book and go to its **Cast** tab.
2. The first row is the Narrator. Its voice reads every line nobody else claims.
3. Add characters for the dialogue and give each a voice, or press **Suggest voices** in a row's menu.

---

[[Home]] | [[Queue and Jobs]] | [[Voices and Voice Profiles]]
