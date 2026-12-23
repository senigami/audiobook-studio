# Comparison and Cost

Hosted voice platforms are good. ElevenLabs in particular has a polished workflow, strong voices out of the box, and solid tools for multi-voice books and paragraph-level fixes. Studio can even use ElevenLabs voices itself, as an optional engine with your own key.

The difference is what happens on the fifth pass through chapter nine. With a hosted platform, every fix spends credits. With Studio's local engine, it spends electricity.

Where Studio is strongest:

- **No generation bill** once you're set up
- **Private:** your manuscript and voices stay on your computer
- **You own the files:** projects, voices and output are folders you can back up and move
- **Fixes are free:** re-render a line as many times as it takes

The [showcase page](https://senigami.github.io/audiobook-studio/) has a visual version of this comparison. This page has the pricing assumptions behind it.

## Side by side

| | Audiobook Studio (local engine) | ElevenLabs Studio |
| --- | --- | --- |
| Cost over time | Free to run; your own hardware | Subscription and credits |
| Privacy | Files stay on your computer | Cloud |
| Ownership | Local project files and voices | Platform account |
| Casting | Per character, painted onto words, lines or paragraphs | Per section, paragraph and character |
| Fixes | Re-render one line; the rest keeps its audio | Regenerate a paragraph or word in the cloud |
| Setup | More involved | Easier to start |
| Out-of-the-box polish | Good with careful samples | Usually stronger |

## Why fixes are the whole story

An audiobook is never one pass. You fix pronunciations, adjust pacing, try another take, audition dialogue voices, re-render after cleaning up the text, and tweak a cloned voice until it's right.

So the real cost of a hosted platform isn't the manuscript. It's the manuscript **plus every correction after it**.

## Pricing used here

Public ElevenLabs pricing and credit rules as of **March 24, 2026**:

- **Starter:** `$5/month` for `30k` credits
- **Creator:** `$22/month` for `100k` credits
- **Pro:** `$99/month` for `500k` credits
- **Scale:** `$330/month` for `2M` credits
- **Flash/Turbo models:** `1 text character = 0.5 credits`
- **Other models:** `1 text character = 1 credit`

Sources:

- [ElevenLabs pricing](https://elevenlabs.io/pricing)
- [What are credits?](https://help.elevenlabs.io/hc/en-us/articles/27562020846481-What-are-credits)
- [ElevenLabs Studio / Projects](https://elevenlabs.io/projects)

## Cost per 1,000 characters

| Production type | Lowest realistic plan | Credit rule | Cost per 1,000 chars |
| --- | --- | --- | ---: |
| Standard single voice | Starter | `0.5 credits/char` | about `$0.08` |
| Custom cloned voice | Creator | `0.5 credits/char` | about `$0.11` |
| Higher-cost models | Creator | `1 credit/char` | about `$0.22` |

A single-voice pass isn't free, cloned voices need a higher plan, and the heavier models cost more again.

## A full-length book

The benchmark here is a **600,000-character book**.

### Usage cost

| Production type | Clean pass | With moderate corrections (1.5x) |
| --- | ---: | ---: |
| Standard single voice | about `$50` | about `$75` |
| Custom cloned voice | about `$66` | about `$99` |
| Higher-cost models | about `$132` | about `$198` |

### What you actually pay in a month

Nobody pays a fractional "book cost." You pay for a plan tier with enough credits to finish the book that month.

| Scenario | Credits needed | Plan in practice | Monthly spend |
| --- | ---: | --- | ---: |
| Flash/Turbo, clean pass | `300k` | Pro | `$99` |
| Flash/Turbo, moderate corrections | `450k` | Pro | `$99` |
| Flash/Turbo, heavy iteration | `600k` | Scale, or several months | `$330` or several months |
| Higher-cost model, clean pass | `600k` | Scale, or several months | `$330` or several months |
| Higher-cost model, with corrections | `900k` | Scale | `$330` |

## The honest tradeoff

ElevenLabs is easier to start with and often sounds more polished right away. Studio asks more of you in setup and in recording good samples.

If what you care about is privacy, owning your files, no generation bill, and fixing a long book line by line until it's right, Studio is a very good fit.

---

[[Home]] | [[Voices and Voice Profiles]] | [[Queue and Jobs]]
