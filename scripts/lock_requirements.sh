#!/bin/bash
# Refresh the pinned install constraints (#323 PK9).
#
#   requirements.lock                        pins for the app venv (from requirements.txt)
#   tts_engines/tts_xtts/requirements.lock   pins for the XTTS env (from its requirements.txt)
#
# run.sh and run.ps1 install each requirements.txt with `-c <its lock>`, so every
# install gets the versions resolved here. The requirements.txt files stay the loose,
# hand-edited source; edit them, then run this script and commit both files together.
#
# Each lock is a clean universal resolve for Python 3.11 (every OS in one file, with
# environment markers; --upgrade ignores the old lock, so nothing carries over), made
# with uv. uv is a maintainer tool only; users never need it.
#
# The XTTS lock leaves out the CUDA runtime wheels (nvidia-*, cuda-*, triton): which ones torch
# needs depends on the PyTorch index the launcher picks (cpu, cu128 or PyPI), so pinning
# the PyPI set would break a CUDA install. torch itself is pinned and matches the
# index's local build (2.11.0 matches 2.11.0+cpu and 2.11.0+cu128).
#
# Usage: scripts/lock_requirements.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
cd "$ROOT"

command -v uv >/dev/null 2>&1 || {
  echo "uv is required to refresh the locks: https://docs.astral.sh/uv/" >&2
  exit 1
}

compile() {
  uv pip compile "$1" \
    --universal \
    --python-version 3.11 \
    --refresh \
    --upgrade \
    --no-annotate \
    --custom-compile-command "scripts/lock_requirements.sh" \
    -o "$2"
}

compile requirements.txt requirements.lock

XTTS_LOCK=tts_engines/tts_xtts/requirements.lock
compile tts_engines/tts_xtts/requirements.txt "$XTTS_LOCK"
# uv has no glob for --no-emit-package; drop the CUDA runtime wheels here.
grep -v -E '^(nvidia-|cuda-|triton==)' "$XTTS_LOCK" > "$XTTS_LOCK.tmp"
mv "$XTTS_LOCK.tmp" "$XTTS_LOCK"

echo "Updated requirements.lock and $XTTS_LOCK"
