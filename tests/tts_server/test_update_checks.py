"""Which updates are offered, and what a requirements file has to meet."""
from importlib import metadata
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.engines import official_registry, plugin_updates
from app.tts_server.plugin_manifest import _check_dependencies

INSTALLED = [{"engine_id": "fixture", "version": "1.0.0"}]


def test_an_update_for_another_system_is_neither_offered_nor_installed(monkeypatch):
    entry = {"id": "tts_fixture", "name": "F", "version": "1.1.0", "platforms": ["nowhere"]}
    monkeypatch.setattr(official_registry, "get_official_registry", lambda: [entry])

    assert plugin_updates.available_updates(INSTALLED) == []
    assert plugin_updates.update_source("fixture", INSTALLED) is None


@pytest.fixture
def installed_2_0(monkeypatch):
    def distribution(name):
        if name != "somepkg":
            raise metadata.PackageNotFoundError(name)
        return SimpleNamespace(version="2.0.0")

    monkeypatch.setattr(metadata, "distribution", distribution)


def _check(tmp_path: Path, text: str, **kwargs):
    (tmp_path / "requirements.txt").write_text(text, encoding="utf-8")
    return _check_dependencies(tmp_path, **kwargs)


@pytest.mark.parametrize("line", [
    "somepkg>=2.0", "somepkg", "somepkg[extra]<3  # a note", "somepkg==2.0.0 --hash=sha256:abc",
    "absent-pkg; python_version < '2.0'",
])
def test_requirements_that_are_met_or_do_not_apply_pass(tmp_path, installed_2_0, line):
    assert _check(tmp_path, line) == (True, [])


def test_a_version_outside_the_specifier_is_unmet(tmp_path, installed_2_0):
    assert _check(tmp_path, "somepkg>=3.0", strict=True) == (False, ["somepkg>=3.0"])


def test_an_unreadable_file_refuses_an_update_but_does_not_stop_a_load(tmp_path):
    (tmp_path / "requirements.txt").write_bytes(b"\xff\xfe\x00bad")

    assert _check_dependencies(tmp_path) == (True, [])
    assert _check_dependencies(tmp_path, strict=True) == (False, ["requirements.txt"])


def test_at_load_a_version_outside_the_range_is_a_warning_and_not_a_block(tmp_path, caplog):
    import importlib.metadata

    (tmp_path / "requirements.txt").write_text("packaging<1\n", encoding="utf-8")

    with caplog.at_level("WARNING", logger="app.tts_server.plugin_manifest"):
        assert _check_dependencies(tmp_path) == (True, [])

    assert "packaging<1" in caplog.text
    assert importlib.metadata.version("packaging") in caplog.text
    assert _check_dependencies(tmp_path, strict=True) == (False, ["packaging<1"])
