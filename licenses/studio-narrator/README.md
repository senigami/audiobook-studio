# Studio Narrator voice files

This folder holds the convention for a future Studio Narrator recording under the Studio Voice Licence. No such file exists yet. The Studio Narrator voice in Audiobook Studio 2.0 is the CC0 1.0 one from 1.8.5, and these rules don't apply to it.

## Where the files live and the rules for them

1. The voice file (`latent.pth`) sits in a folder named `Studio Narrator` (inside the demo bundle's `voices/` folder, and inside any voice bundle exported from it).
2. A copy of `licenses/STUDIO-VOICE-LICENSE.md` sits in that same folder, with the same filename, `STUDIO-VOICE-LICENSE.md`, next to `latent.pth`. The licence applies to files that travel with a copy of it.
3. The `latent.pth` path has an entry in the provenance table in `THIRD_PARTY_NOTICES.md` (the check script `scripts/check_licence_credit.py` fails if a tracked `.pth`, `.mp3`, `.wav` or `.zip` is missing from it).
4. The credit line is in the licence (section 4). Quote it only from there.
