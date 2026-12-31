"""Tests for scripts/check_licence_credit.py.

Mocks nothing: the script is run against small temporary trees. The credit
line below is written out in full on purpose; it must not be imported from the
script, so a wrong constant in the script cannot make these tests agree with it.
"""
import hashlib
import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "check_licence_credit.py"

CREDIT = "AI voice: Studio Narrator, created from the voice of Steven L. Dunn"
NOTICE_LINE = (
    "Originally Audiobook Studio, by Steven L. Dunn, published by Bright Oddity Press, brightodditypress.com"
)


def _load():
    spec = importlib.util.spec_from_file_location("check_licence_credit", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


mod = _load()


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _good_tree(root: Path):
    """Write a tree that satisfies every rule. Returns (files, license_sha256)."""
    license_text = "stand-in for the Apache text\n"
    _write(root, "LICENSE.txt", license_text)
    _write(root, "NOTICE.txt", f"Copyright 2026 Steven L. Dunn, Bright Oddity Press\n{NOTICE_LINE}\n")
    _write(root, "TRADEMARKS.md", "Audiobook Studio\n")
    _write(root, "THIRD_PARTY_NOTICES.md", "demo/demo.zip\n")
    _write(
        root,
        "licenses/STUDIO-VOICE-LICENSE.md",
        f"Studio Voice Licence\n\n    {CREDIT}\n\nhttps://brightodditypress.com/contact\n",
    )
    _write(root, "licenses/OFL-1.1.txt", "ofl\n")
    _write(root, "README.md", f"Apache License 2.0\n\n> {CREDIT}\n\nhttps://brightodditypress.com/contact\n")
    _write(root, "package.json", json.dumps({"name": "x", "license": "Apache-2.0"}))
    _write(root, "frontend/package.json", json.dumps({"name": "y", "license": "Apache-2.0"}))
    _write(root, "pyproject.toml", '[project]\nname = "z"\nlicense = "Apache-2.0"\n')
    _write(root, "demo/demo.zip", "zip")
    files = [
        "LICENSE.txt", "NOTICE.txt", "TRADEMARKS.md", "THIRD_PARTY_NOTICES.md",
        "licenses/STUDIO-VOICE-LICENSE.md", "licenses/OFL-1.1.txt", "README.md",
        "package.json", "frontend/package.json", "pyproject.toml", "demo/demo.zip",
    ]
    return files, hashlib.sha256(license_text.encode("utf-8")).hexdigest()


def _errors(root: Path, files, sha):
    return mod.check(root, files=files, apache_sha256=sha)


def test_clean_tree_passes(tmp_path):
    files, sha = _good_tree(tmp_path)
    assert _errors(tmp_path, files, sha) == []


@pytest.mark.parametrize(
    ("text", "rule"),
    [
        ("AI voice: Studio Narrator, by Steven L. Dunn\n", "credit line"),
        ("Please credit: Voice: Steven L. Dunn\n", "old credit wording"),
        ("See the Studio Voice License.\n", "US spelling"),
        ("https://brightodditypress.com/contact.html\n", "contact URL variant"),
    ],
)
def test_altered_credit_or_licence_wording_fails(tmp_path, text, rule):
    files, sha = _good_tree(tmp_path)
    _write(tmp_path, "wiki.md", text)
    errors = _errors(tmp_path, files + ["wiki.md"], sha)
    assert any(e.startswith("wiki.md:1:") and rule in e for e in errors)


def test_voice_licence_filename_variant_fails_but_canonical_name_passes(tmp_path):
    files, sha = _good_tree(tmp_path)
    _write(tmp_path, "a.md", "see VOICE-LICENSE.md\n")
    _write(tmp_path, "b.md", "see licenses/STUDIO-VOICE-LICENSE.md\n")
    errors = _errors(tmp_path, files + ["a.md", "b.md"], sha)
    assert any(e.startswith("a.md:1:") for e in errors)
    assert not any(e.startswith("b.md") for e in errors)


def test_mit_claim_in_readme_fails(tmp_path):
    files, sha = _good_tree(tmp_path)
    _write(
        tmp_path,
        "README.md",
        f"Apache License 2.0\n[![License: MIT](x)](y)\n> {CREDIT}\nhttps://brightodditypress.com/contact\n",
    )
    errors = _errors(tmp_path, files, sha)
    assert any(e.startswith("README.md:2:") for e in errors)


def test_license_hash_mismatch_fails(tmp_path):
    files, _ = _good_tree(tmp_path)
    errors = _errors(tmp_path, files, "0" * 64)
    assert any(e.startswith("LICENSE.txt:") for e in errors)


def test_untracked_provenance_fails(tmp_path):
    files, sha = _good_tree(tmp_path)
    _write(tmp_path, "voices/x.pth", "binary")
    errors = _errors(tmp_path, files + ["voices/x.pth"], sha)
    assert any(e.startswith("voices/x.pth:") for e in errors)


def test_missing_required_file_fails(tmp_path):
    files, sha = _good_tree(tmp_path)
    (tmp_path / "licenses" / "OFL-1.1.txt").unlink()
    errors = _errors(tmp_path, files, sha)
    assert any(e.startswith("licenses/OFL-1.1.txt:") for e in errors)


def test_missing_license_field_fails(tmp_path):
    files, sha = _good_tree(tmp_path)
    _write(tmp_path, "package.json", json.dumps({"name": "x"}))
    errors = _errors(tmp_path, files, sha)
    assert any(e.startswith("package.json:") for e in errors)


def test_mit_claim_in_a_help_page_fails(tmp_path):
    files, sha = _good_tree(tmp_path)
    page = "frontend/src/help/pages/contributing/license.md"
    _write(tmp_path, page, "---\ntitle: License\n---\nThe project is MIT licensed.\n")
    errors = _errors(tmp_path, [*files, page], sha)
    assert any(e.startswith(f"{page}:4: MIT claim") for e in errors)


def test_a_folder_row_covers_its_clips_and_no_other_type(tmp_path):
    files, sha = _good_tree(tmp_path)
    _write(tmp_path, "THIRD_PARTY_NOTICES.md", "demo/demo.zip\n`clips/*.mp3`\n")
    clips = ["clips/a.mp3", "clips/a.wav", "clips/deeper/b.mp3"]
    for rel in clips:
        _write(tmp_path, rel, "x")
    errors = _errors(tmp_path, files + clips, sha)
    assert [e.split(":")[0] for e in errors] == ["clips/a.wav", "clips/deeper/b.mp3"]
