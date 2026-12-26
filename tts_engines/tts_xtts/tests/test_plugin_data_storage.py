"""#648: XTTS writes its latent cache and model only under its own plugin data folder."""

from __future__ import annotations

import os
import wave
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from tts_engines.tts_xtts.plugin.core import plugin_storage as ps
from tts_engines.tts_xtts.plugin.core.implementation import (
    get_speaker_latent_path,
    migrate_speaker_latent_to_profile,
)


def _write_wav(path: Path) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(b"\x00\x00" * 2400)


def _make_model(folder: Path, files=ps.REQUIRED_MODEL_FILES) -> Path:
    folder.mkdir(parents=True)
    for name in files:
        (folder / name).write_bytes(b"x" * 8)
    return folder


# ---------------------------------------------------------------- latent cache


def test_render_with_reference_audio_writes_nothing_under_home_cache(tmp_path, monkeypatch):
    """A reference wav with no voice profile caches its latent in plugin data, never ~/.cache."""
    torch = pytest.importorskip("torch")
    np = pytest.importorskip("numpy")
    import tts_engines.tts_xtts.plugin.core.xtts_inference as xtts_inference  # noqa: PLC0415

    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    plugin_data = tmp_path / "plugin_data" / "xtts"
    monkeypatch.setenv("STUDIO_PLUGIN_DATA_DIR", str(plugin_data))

    ref = tmp_path / "ref.wav"
    _write_wav(ref)
    model = MagicMock()
    model.get_conditioning_latents.return_value = (torch.zeros(1, 4), torch.zeros(1, 4))
    model.inference.return_value = {"wav": np.zeros(24000, dtype=np.float32)}
    tts = MagicMock()
    tts.synthesizer.split_into_sentences.return_value = ["Hello."]
    job = {
        "text": "Hello.", "speaker_wav": str(ref), "out_path": str(tmp_path / "out.wav"),
        "language": "en", "speed": 1.0, "temperature": 0.75, "repetition_penalty": 2.0,
        "task_id": "t648",
    }

    with patch.object(xtts_inference, "_get_torch_modules", return_value=(torch, None)):
        xtts_inference._run_serve_job(job, tts, model, device="cpu")

    assert model.get_conditioning_latents.called
    assert not (home / ".cache" / "audiobook-studio").exists()
    cached = list((plugin_data / "latent_cache").glob("*.pth"))
    assert len(cached) == 1


def test_no_plugin_data_dir_means_no_shared_latent_cache(monkeypatch):
    import tts_engines.tts_xtts.plugin.core.xtts_inference as xtts_inference  # noqa: PLC0415

    monkeypatch.delenv("STUDIO_PLUGIN_DATA_DIR", raising=False)
    assert xtts_inference._latent_cache_dir() is None


def test_server_side_latent_path_uses_plugin_data(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_PLUGIN_DATA_DIR", str(tmp_path / "xtts"))
    path = get_speaker_latent_path("/some/ref.wav")
    assert path.parent == tmp_path / "xtts" / "latent_cache"
    assert ".cache" not in path.parts


def test_server_side_latent_path_matches_the_subprocess_key(tmp_path, monkeypatch):
    """Both sides hash the same way, so the server finds what the subprocess wrote."""
    import hashlib  # noqa: PLC0415

    monkeypatch.setenv("STUDIO_PLUGIN_DATA_DIR", str(tmp_path / "xtts"))
    key = hashlib.md5(os.path.abspath("/some/ref.wav").encode()).hexdigest()
    assert get_speaker_latent_path("/some/ref.wav").name == f"{key}.pth"


def test_migrate_to_profile_reads_the_plugin_data_cache(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_PLUGIN_DATA_DIR", str(tmp_path / "xtts"))
    cached = get_speaker_latent_path("/some/ref.wav")
    cached.parent.mkdir(parents=True)
    cached.write_text("latent")
    profile = tmp_path / "VoiceA"
    profile.mkdir()
    migrate_speaker_latent_to_profile("/some/ref.wav", profile)
    assert (profile / "latent.pth").read_text() == "latent"


def test_inference_subprocess_env_carries_the_plugin_data_dir(tmp_path, monkeypatch):
    from tts_engines.tts_xtts.plugin.core import implementation  # noqa: PLC0415

    monkeypatch.delenv("STUDIO_PLUGIN_DATA_DIR", raising=False)
    with patch("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data"):
        env = implementation._subprocess_env()
    assert env["STUDIO_PLUGIN_DATA_DIR"] == str(tmp_path / "plugin_data" / "xtts")


# ------------------------------------------------------------------ coqui paths


def test_coqui_default_folder_matches_coquis_rules(tmp_path):
    home = tmp_path / "h"
    assert ps.coqui_user_data_dir({}, "darwin", home) == home / "Library" / "Application Support" / "tts"
    assert ps.coqui_user_data_dir({}, "linux", home) == home / ".local" / "share" / "tts"
    assert ps.coqui_user_data_dir({"XDG_DATA_HOME": str(tmp_path / "x")}, "linux", home) == (tmp_path / "x").resolve() / "tts"
    assert ps.coqui_user_data_dir({"TTS_HOME": str(tmp_path / "t"), "XDG_DATA_HOME": "/x"}, "darwin", home) == (tmp_path / "t").resolve() / "tts"


def test_prepare_model_home_sets_tts_home_and_moves_from_the_old_default(tmp_path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setattr(ps.Path, "home", classmethod(lambda cls: home))
    monkeypatch.setattr(ps.sys, "platform", "darwin")
    old = _make_model(home / "Library" / "Application Support" / "tts" / ps.MODEL_FOLDER_NAME)
    env = {"STUDIO_PLUGIN_DATA_DIR": str(tmp_path / "plugin_data" / "xtts")}

    assert ps.prepare_model_home(env) == "moved"

    assert env["TTS_HOME"] == str(tmp_path / "plugin_data" / "xtts" / "models")
    new = tmp_path / "plugin_data" / "xtts" / "models" / "tts" / ps.MODEL_FOLDER_NAME
    assert ps.model_is_valid(new)
    assert not old.exists()
    assert ps.prepare_model_home(env) == "present"


def test_prepare_model_home_without_plugin_data_dir_changes_nothing():
    env: dict[str, str] = {}
    assert ps.prepare_model_home(env) is None
    assert env == {}


def test_a_user_tts_home_is_treated_as_the_old_location(tmp_path):
    old_home = tmp_path / "mytts"
    _make_model(old_home / "tts" / ps.MODEL_FOLDER_NAME)
    env = {"STUDIO_PLUGIN_DATA_DIR": str(tmp_path / "pd"), "TTS_HOME": str(old_home)}
    assert ps.prepare_model_home(env) == "moved"
    assert ps.model_is_valid(tmp_path / "pd" / "models" / "tts" / ps.MODEL_FOLDER_NAME)


# --------------------------------------------------------------- the one-time move


def test_move_takes_only_the_xtts_folder(tmp_path):
    old, new = tmp_path / "old" / "tts", tmp_path / "new" / "tts"
    _make_model(old / ps.MODEL_FOLDER_NAME)
    bark = _make_model(old / "tts_models--multilingual--multi-dataset--bark", files=("a.pth",))
    assert ps.migrate_legacy_model(new, old) == "moved"
    assert ps.model_is_valid(new / ps.MODEL_FOLDER_NAME)
    assert not (old / ps.MODEL_FOLDER_NAME).exists()
    assert (bark / "a.pth").exists()
    assert not (new / "tts_models--multilingual--multi-dataset--bark").exists()


def test_nothing_to_move(tmp_path):
    assert ps.migrate_legacy_model(tmp_path / "new", tmp_path / "old") == "no_legacy"
    assert not (tmp_path / "new").exists()


def test_model_already_in_the_new_place_leaves_the_old_one_alone(tmp_path):
    old, new = tmp_path / "old", tmp_path / "new"
    _make_model(old / ps.MODEL_FOLDER_NAME)
    _make_model(new / ps.MODEL_FOLDER_NAME)
    assert ps.migrate_legacy_model(new, old) == "present"
    assert ps.model_is_valid(old / ps.MODEL_FOLDER_NAME)


def test_incomplete_old_download_is_not_moved(tmp_path):
    old, new = tmp_path / "old", tmp_path / "new"
    _make_model(old / ps.MODEL_FOLDER_NAME, files=("config.json",))
    assert ps.migrate_legacy_model(new, old) == "legacy_invalid"
    assert (old / ps.MODEL_FOLDER_NAME / "config.json").exists()
    assert not (new / ps.MODEL_FOLDER_NAME).exists()


def test_folder_without_the_files_does_not_count_as_present(tmp_path):
    old, new = tmp_path / "old", tmp_path / "new"
    (new / ps.MODEL_FOLDER_NAME).mkdir(parents=True)  # empty shell
    _make_model(old / ps.MODEL_FOLDER_NAME)
    assert ps.migrate_legacy_model(new, old) == "blocked"
    assert ps.model_is_valid(old / ps.MODEL_FOLDER_NAME)


def test_cross_volume_move_copies_validates_then_deletes_the_old(tmp_path, monkeypatch):
    old, new = tmp_path / "old", tmp_path / "new"
    _make_model(old / ps.MODEL_FOLDER_NAME)
    monkeypatch.setattr(ps, "_same_volume_move", lambda s, d: False)
    assert ps.migrate_legacy_model(new, old) == "moved"
    assert ps.model_is_valid(new / ps.MODEL_FOLDER_NAME)
    assert not (old / ps.MODEL_FOLDER_NAME).exists()
    assert not list(new.glob(".moving-*"))


def test_failed_copy_keeps_the_old_model_and_clears_only_its_own_temp(tmp_path, monkeypatch):
    old, new = tmp_path / "old", tmp_path / "new"
    _make_model(old / ps.MODEL_FOLDER_NAME)
    monkeypatch.setattr(ps, "_same_volume_move", lambda s, d: False)

    def boom(src, dst, *a, **k):
        Path(dst).mkdir(parents=True)
        (Path(dst) / "config.json").write_text("half")
        raise OSError("disk full")

    monkeypatch.setattr(ps.shutil, "copytree", boom)
    assert ps.migrate_legacy_model(new, old) == "failed"
    assert ps.model_is_valid(old / ps.MODEL_FOLDER_NAME)
    assert not (new / ps.MODEL_FOLDER_NAME).exists()
    assert not list(new.glob(".moving-*"))


def test_an_interrupted_copy_leaves_no_model_and_the_next_run_recovers(tmp_path, monkeypatch):
    old, new = tmp_path / "old", tmp_path / "new"
    _make_model(old / ps.MODEL_FOLDER_NAME)
    stale = new / ".moving-leftover"
    stale.mkdir(parents=True)
    (stale / "model.pth").write_text("partial")
    assert not ps.model_is_valid(new / ps.MODEL_FOLDER_NAME)  # a temp folder is never "present"
    assert ps.migrate_legacy_model(new, old) == "moved"
    assert not stale.exists()
    assert ps.model_is_valid(new / ps.MODEL_FOLDER_NAME)


# ------------------------------------------------------------ review fixes (#653)

# Hard-coded on purpose: what coqui 0.27.5 actually downloads for xtts_v2
# (TTS/.models.json plus hash.md5). Do not derive this from the module constant.
_REAL_XTTS_V2_FILES = ("model.pth", "config.json", "vocab.json", "hash.md5", "speakers_xtts.pth")


def test_a_real_coqui_xtts_v2_folder_is_recognised_and_moved(tmp_path):
    old, new = tmp_path / "old", tmp_path / "new"
    _make_model(old / ps.MODEL_FOLDER_NAME, files=_REAL_XTTS_V2_FILES)
    assert ps.migrate_legacy_model(new, old) == "moved"
    assert (new / ps.MODEL_FOLDER_NAME / "hash.md5").exists()


def test_without_hash_md5_the_folder_is_not_a_model(tmp_path):
    folder = _make_model(tmp_path / ps.MODEL_FOLDER_NAME, files=("model.pth", "config.json", "vocab.json"))
    assert not ps.model_is_valid(folder)


def test_an_empty_tts_home_counts_as_set_like_coqui(tmp_path):
    assert ps.coqui_user_data_dir({"TTS_HOME": "", "XDG_DATA_HOME": "/x"}, "linux", tmp_path) == Path("").resolve() / "tts"


def test_a_second_process_waits_for_the_move_and_does_not_clear_its_temp(tmp_path, monkeypatch):
    import threading  # noqa: PLC0415

    fcntl = pytest.importorskip("fcntl")
    assert ps.fcntl is fcntl
    old, new = tmp_path / "old", tmp_path / "new"
    _make_model(old / ps.MODEL_FOLDER_NAME, files=_REAL_XTTS_V2_FILES)
    monkeypatch.setattr(ps, "_same_volume_move", lambda s, d: False)
    inside, release, results = threading.Event(), threading.Event(), []
    real_copy = ps.shutil.copytree

    def slow_copy(src, dst, *a, **k):
        real_copy(src, dst, *a, **k)
        inside.set()
        release.wait(5)

    monkeypatch.setattr(ps.shutil, "copytree", slow_copy)
    first = threading.Thread(target=lambda: results.append(("first", ps.migrate_legacy_model(new, old))))
    first.start()
    assert inside.wait(5)
    second = threading.Thread(target=lambda: results.append(("second", ps.migrate_legacy_model(new, old))))
    second.start()
    second.join(0.5)
    assert second.is_alive()  # blocked on the lock
    assert list(new.glob(".moving-*"))  # the first copy's temp is intact
    release.set()
    first.join(5)
    second.join(5)
    assert dict(results) == {"first": "moved", "second": "present"}
