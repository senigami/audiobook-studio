"""Every bundled engine marks its credential settings secret so the settings API masks them."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from tests.engines.bundled_engines import bundled_engine_dirs

CREDENTIAL_NAME = re.compile(r"(api_key|token|secret|password)$")


def _schemas():
    for engine_dir in bundled_engine_dirs():
        path = engine_dir / "settings_schema.json"
        if path.is_file():
            yield pytest.param(path, id=engine_dir.name)


@pytest.mark.parametrize("schema_path", list(_schemas()))
def test_credential_settings_are_marked_secret(schema_path: Path):
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    props = schema.get("properties", {})
    unmarked = [
        name
        for name, prop in props.items()
        if isinstance(prop, dict)
        and (CREDENTIAL_NAME.search(name) or prop.get("format") == "password")
        and prop.get("secret") is not True
    ]
    assert unmarked == [], f"{schema_path.parent.name}: credential settings not marked secret: {unmarked}"
