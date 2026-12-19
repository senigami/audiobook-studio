"""An upgrade can leave a manifest-less folder where an engine used to be; it must not block an install."""
from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.tts_server.plugin_staging import clear_leftover_folder


def test_a_folder_with_no_manifest_is_removed(tmp_path):
    target = tmp_path / "tts_voxtral"
    (target / "__pycache__").mkdir(parents=True)
    (target / "__pycache__" / "x.pyc").write_bytes(b"x")

    clear_leftover_folder(tmp_path, target)

    assert not target.exists()


def test_a_folder_with_a_manifest_is_a_real_conflict(tmp_path):
    target = tmp_path / "tts_voxtral"
    target.mkdir()
    (target / "manifest.json").write_text("{}", encoding="utf-8")

    with pytest.raises(HTTPException) as exc:
        clear_leftover_folder(tmp_path, target)

    assert exc.value.status_code == 409
    assert (target / "manifest.json").is_file()


def test_a_symlink_is_refused_and_its_target_untouched(tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "keep.txt").write_text("k", encoding="utf-8")
    plugins = tmp_path / "plugins"
    plugins.mkdir()
    link = plugins / "tts_voxtral"
    link.symlink_to(outside, target_is_directory=True)

    with pytest.raises(HTTPException) as exc:
        clear_leftover_folder(plugins, link)

    assert exc.value.status_code == 409
    assert (outside / "keep.txt").is_file()
    assert link.is_symlink()


def test_a_symlink_to_a_sibling_inside_the_plugins_dir_is_refused(tmp_path):
    sibling = tmp_path / "other"
    sibling.mkdir()
    (sibling / "keep.txt").write_text("k", encoding="utf-8")
    link = tmp_path / "tts_voxtral"
    link.symlink_to(sibling, target_is_directory=True)

    with pytest.raises(HTTPException) as exc:
        clear_leftover_folder(tmp_path, link)

    assert exc.value.status_code == 409
    assert (sibling / "keep.txt").is_file()


def test_a_folder_outside_the_plugins_dir_is_refused(tmp_path):
    plugins = tmp_path / "plugins"
    plugins.mkdir()
    elsewhere = tmp_path / "tts_voxtral"
    elsewhere.mkdir()

    with pytest.raises(HTTPException):
        clear_leftover_folder(plugins, elsewhere)

    assert elsewhere.exists()


def test_an_absent_target_is_a_no_op(tmp_path):
    clear_leftover_folder(tmp_path, tmp_path / "tts_voxtral")


def test_a_leftover_folder_does_not_block_a_pinned_install(tmp_path):
    from tests.tts_server.test_pinned_install import _git, _manifest

    work = tmp_path / "work"
    work.mkdir()
    (work / "interface.py").write_text("class PinDemoEngine:\n    pass\n", encoding="utf-8")
    _git("init", "-q", "-b", "main", cwd=work)
    (work / "manifest.json").write_text(__import__("json").dumps(_manifest("1.0.0")), encoding="utf-8")
    _git("add", "-A", cwd=work)
    _git("commit", "-q", "-m", "one", cwd=work)
    plugins = tmp_path / "plugins"
    (plugins / "tts_pindemo" / "__pycache__").mkdir(parents=True)

    from app.tts_server import plugin_staging

    plugin_staging._staging.clear()
    body = plugin_staging._clone_and_stage(f"file://{work}", plugins)
    result = plugin_staging.confirm_staged_plugin(token=body["staging_token"], plugins_dir=plugins)

    assert result["ok"] is True
    assert (plugins / "tts_pindemo" / "manifest.json").is_file()
