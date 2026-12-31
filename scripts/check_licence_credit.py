#!/usr/bin/env python3
"""Keeps the Studio Narrator credit line, the licence file names and the licence claims consistent.

Why: the credit line and the file names appear in many places (README, NOTICE.txt,
the voice licence, the About card, the wiki, the docs). One hand-edited copy
that drifts makes the licence say one thing and the app another.

Checks:
  R1 LICENSE.txt is the canonical Apache-2.0 text (sha256).
  R2 the required licence files exist.
  R3 a few files contain required strings.
  R4 every line with "AI voice:" carries the exact credit line.
  R5 known variants of the credit, the licence names and paths, and the contact URL fail.
  R6 no MIT claim about the project in the README and the Help pages.
  R7 every tracked .pth/.mp3/.wav/.zip is listed in THIRD_PARTY_NOTICES.md, by path or as `folder/*.mp3`.
  R8 package.json, frontend/package.json and pyproject.toml say Apache-2.0.

Known limit: a credit line wrapped across two lines is not detected. Only tracked
text files are scanned (git ls-files). Run from anywhere: python scripts/check_licence_credit.py
"""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

CREDIT = "AI voice: Studio Narrator, created from the voice of Steven L. Dunn"
COPYRIGHT = "Steven L. Dunn, Bright Oddity Press"
NOTICE_LINE = "Originally Audiobook Studio, by Steven L. Dunn, published by Bright Oddity Press, brightodditypress.com"
CONTACT_URL = "https://brightodditypress.com/contact"
APACHE_SHA256 = "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"

REQUIRED_FILES = [
    "LICENSE.txt",
    "NOTICE.txt",
    "TRADEMARKS.md",
    "THIRD_PARTY_NOTICES.md",
    "licenses/STUDIO-VOICE-LICENSE.md",
    "licenses/OFL-1.1.txt",
]

MUST_CONTAIN = {
    "NOTICE.txt": [COPYRIGHT, NOTICE_LINE],
    "README.md": ["Apache License 2.0", CREDIT, CONTACT_URL],
    "licenses/STUDIO-VOICE-LICENSE.md": [CREDIT, CONTACT_URL, "Studio Voice Licence"],
    "TRADEMARKS.md": ["Audiobook Studio"],
}

CREDIT_START = re.compile(r"\bai voice:", re.IGNORECASE)

VARIANTS = [
    (re.compile(r"(?<!AI )\bVoice: Steven L\. Dunn"), "old credit wording 'Voice: Steven L. Dunn'"),
    (re.compile(r"Voice by Steven L\. Dunn", re.IGNORECASE), "credit variant 'Voice by Steven L. Dunn'"),
    (re.compile(r"Narrated by Steven L\. Dunn", re.IGNORECASE), "credit variant 'Narrated by Steven L. Dunn'"),
    (re.compile(r"Studio Voice License\b"), "US spelling of the proper name (use 'Studio Voice Licence')"),
    (
        re.compile(r"(?<!STUDIO-)VOICE[-_]LICEN[CS]E\.md"),
        "voice licence file name variant (use licenses/STUDIO-VOICE-LICENSE.md)",
    ),
    (re.compile(r"STUDIO_VOICE_LICEN[CS]E"), "voice licence file name variant"),
    (re.compile(r"THIRD-PARTY-NOTICES|THIRD_PARTY_LICENSES"), "notices file name variant (use THIRD_PARTY_NOTICES.md)"),
    (re.compile(r"brightodditypress\.com/contact\.html"), "contact URL variant (use https://brightodditypress.com/contact)"),
]

MIT_CLAIM = re.compile(r"MIT[- ]licen[cs]ed|MIT License|License: MIT|License-MIT|licensed under (the )?MIT", re.IGNORECASE)
MIT_CHECKED_FILE = "README.md"
MIT_CHECKED_PREFIX = "frontend/src/help/pages/"

PROVENANCE_SUFFIXES = (".pth", ".mp3", ".wav", ".zip")
BINARY_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".woff", ".woff2", ".mp3", ".wav", ".pth", ".zip", ".pdf",
}
SKIP_FILES = {
    "LICENSE.txt",
    "licenses/OFL-1.1.txt",
    "package-lock.json",
    "frontend/package-lock.json",
    "scripts/check_licence_credit.py",
    "tests/test_check_licence_credit.py",
}
SKIP_PREFIXES = ("docs/demo/", "frontend/node_modules/", "frontend/playwright-report/", ".memory/")
MAX_BYTES = 2_000_000


def _tracked_files(root: Path) -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=root, capture_output=True, check=True).stdout
    return [p for p in out.decode("utf-8").split("\0") if p]


def _read(path: Path) -> str | None:
    try:
        if not path.is_file() or path.stat().st_size > MAX_BYTES:
            return None
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None


def _skipped(rel: str) -> bool:
    return (
        rel in SKIP_FILES
        or rel.startswith(SKIP_PREFIXES)
        or Path(rel).suffix.lower() in BINARY_SUFFIXES
    )


def check(root: Path, files: list[str] | None = None, apache_sha256: str = APACHE_SHA256) -> list[str]:
    root = Path(root)
    tracked = files if files is not None else _tracked_files(root)
    errors: list[str] = []

    for rel in REQUIRED_FILES:
        if not (root / rel).is_file():
            errors.append(f"{rel}: required file is missing")

    license_path = root / "LICENSE.txt"
    if license_path.is_file():
        digest = hashlib.sha256(license_path.read_bytes()).hexdigest()
        if digest != apache_sha256:
            errors.append(f"LICENSE.txt: not the canonical Apache-2.0 text (sha256 {digest})")

    for rel, needles in MUST_CONTAIN.items():
        text = _read(root / rel)
        if text is None:
            continue
        for needle in needles:
            if needle not in text:
                errors.append(f"{rel}: must contain {needle!r}")

    for rel in tracked:
        if _skipped(rel):
            continue
        text = _read(root / rel)
        if text is None:
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if CREDIT_START.search(line) and CREDIT not in line:
                errors.append(f"{rel}:{number}: credit line differs from the canonical wording")
            for pattern, why in VARIANTS:
                if pattern.search(line):
                    errors.append(f"{rel}:{number}: {why}")

    for rel in [MIT_CHECKED_FILE, *(path for path in tracked if path.startswith(MIT_CHECKED_PREFIX))]:
        text = _read(root / rel)
        if text is None:
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if MIT_CLAIM.search(line):
                errors.append(f"{rel}:{number}: MIT claim about the project (it is Apache-2.0)")

    notices = _read(root / "THIRD_PARTY_NOTICES.md") or ""
    for rel in tracked:
        folder, _, name = rel.rpartition("/")
        # A folder of clips made the same way may be one row: `folder/*.mp3`.
        group = f"`{folder}/*.{name.rpartition('.')[2]}`"
        if rel.lower().endswith(PROVENANCE_SUFFIXES) and rel not in notices and group not in notices:
            errors.append(f"{rel}: tracked asset is missing from THIRD_PARTY_NOTICES.md")

    for rel in ("package.json", "frontend/package.json"):
        text = _read(root / rel)
        if text is None:
            continue
        try:
            value = json.loads(text).get("license")
        except json.JSONDecodeError:
            value = None
        if value != "Apache-2.0":
            errors.append(f"{rel}: license field is not Apache-2.0")
    pyproject = _read(root / "pyproject.toml")
    if pyproject is not None:
        try:
            value = tomllib.loads(pyproject).get("project", {}).get("license")
        except tomllib.TOMLDecodeError:
            value = None
        if value != "Apache-2.0":
            errors.append("pyproject.toml: license field is not Apache-2.0")

    return errors


def main() -> int:
    errors = check(ROOT)
    if errors:
        print("Licence and credit consistency check FAILED:", file=sys.stderr)
        for error in errors:
            print(f"  {error}", file=sys.stderr)
        return 1
    print("Licence and credit consistency check passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
