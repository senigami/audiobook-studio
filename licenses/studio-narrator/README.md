# Studio Narrator voice files (2.0 and later)

This folder holds the convention for the Studio Narrator voice released with Audiobook Studio 2.0. The new `latent.pth` is not in this repository yet. It is made from a new private recording, and it is tracked on the 2.0 demo ticket (#343).

The old Studio Narrator files in `demo/demo.zip` (Audiobook Studio 1.x) were released under CC0 1.0. They are not covered by the Studio Voice Licence and never will be.

## When the new files are added

1. Put the new voice files in a folder named `Studio Narrator` (inside the demo bundle's `voices/` folder, and inside any voice bundle exported from it).
2. Put a copy of `licenses/STUDIO-VOICE-LICENSE.md` in that same folder, with the same filename, `STUDIO-VOICE-LICENSE.md`, next to `latent.pth`. The licence applies to files that travel with a copy of it.
3. Add the new `latent.pth` path to the provenance table in `THIRD_PARTY_NOTICES.md` (the check script `scripts/check_licence_credit.py` fails if a tracked `.pth`, `.mp3`, `.wav` or `.zip` is missing from it).
4. Do not reuse, trim or re-encode the old CC0 recording as the source for the new latent.
5. The credit line is in the licence (section 4). Quote it only from there.
