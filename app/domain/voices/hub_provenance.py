"""Where a voice came from on the Hugging Face Hub (voice-bundles.md §8.1).

Stored as ``provenance.hub`` in voice.json:
``{"version": 1, "imported": record, "published": record}``, each record being
``{"repo_id", "revision", "license"}``.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from .huggingface import validate_hub_id
from .manifest import load_voice_manifest, save_voice_manifest

logger = logging.getLogger(__name__)

HUB_PROVENANCE_VERSION = 1
_RECORD_KINDS = ("imported", "published")
_MAX_LEN = 512


def hub_record(repo_id: str, revision: Any, license_id: Any) -> dict[str, Any]:
    """Build one record from Hub-supplied values; anything unusable is stored as unknown."""

    def _text(value: Any) -> str | None:
        return value if isinstance(value, str) and 0 < len(value) <= _MAX_LEN else None

    return {"repo_id": validate_hub_id(repo_id), "revision": _text(revision), "license": _text(license_id)}


def validate_hub_provenance(block: Any) -> list[str]:
    """Return what is wrong with a ``provenance.hub`` block (empty means valid)."""
    if not isinstance(block, dict) or block.get("version") != HUB_PROVENANCE_VERSION:
        return [f"provenance.hub must be an object with version {HUB_PROVENANCE_VERSION}"]

    errors: list[str] = []
    for kind, record in block.items():
        if kind == "version":
            continue
        if kind not in _RECORD_KINDS or not isinstance(record, dict) or set(record) != {"repo_id", "revision", "license"}:
            errors.append(f"provenance.hub.{kind} is not a repo_id, revision and license record")
            continue
        try:
            validate_hub_id(record["repo_id"])
        except ValueError:
            errors.append(f"provenance.hub.{kind}.repo_id is not a repo id")
        for field in ("revision", "license"):
            value = record[field]
            if value is not None and (not isinstance(value, str) or len(value) > _MAX_LEN):
                errors.append(f"provenance.hub.{kind}.{field} must be a short string or null")
    return errors


def record_publication(voice_dir: Path, record: dict[str, Any]) -> bool:
    """Save where a voice was published. False when it could not be saved."""
    manifest = load_voice_manifest(voice_dir)
    if not manifest:
        return False
    provenance = manifest.get("provenance")
    provenance = dict(provenance) if isinstance(provenance, dict) else {}
    block = provenance.get("hub", {"version": HUB_PROVENANCE_VERSION})
    if validate_hub_provenance(block):
        # It may come from a newer Studio, so it is not ours to overwrite.
        logger.warning("Not recording publication over an unreadable provenance.hub in %s", voice_dir.name)
        return False
    provenance["hub"] = {**block, "published": record}
    manifest["provenance"] = provenance
    return save_voice_manifest(voice_dir, manifest)
