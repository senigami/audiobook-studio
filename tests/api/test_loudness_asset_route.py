"""GET .../assets/loudness serves cached measurements, measures on a miss, and the
chapter list reports ACX status from the cache alone.

``measure_loudness`` (the ffmpeg boundary) is replaced; the route is the unit under test.
"""
import json

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core import config
from app.db.chapters import create_chapter, update_chapter
from app.db.projects import create_project
from app.engines import audio_qa
from app.engines.audio_qa import LOUDNESS_SIDECAR_VERSION

client = TestClient(app)

MEASURED = {
    "rms_db": -20.5, "noise_floor_db": -72.1, "true_peak_db": -4.8, "integrated_lufs": -20.1,
    "loudness_range": 3.2, "threshold_lufs": -30.5, "target_offset": 0.1,
}


def _chapter_with_audio(title="C1"):
    pid = create_project("P1")
    cid = create_chapter(pid, title, "Text")
    chapter_dir = config.get_chapter_dir(pid, cid)
    chapter_dir.mkdir(parents=True, exist_ok=True)
    wav = chapter_dir / "chapter.wav"
    wav.write_bytes(b"RIFF....fake wav data")
    update_chapter(cid, audio_status="done", audio_file_path="chapter.wav")
    return pid, cid, wav


def _write_sidecar(wav, measured=MEASURED, version=LOUDNESS_SIDECAR_VERSION):
    stat = wav.stat()
    wav.with_suffix(".loudness.json").write_text(json.dumps({
        "version": version,
        "source": {"size_bytes": stat.st_size, "mtime_ns": stat.st_mtime_ns},
        "measured": measured,
    }))


def _never(_path):
    raise AssertionError("must not measure")


def _status_of(pid, cid):
    chapters = client.get(f"/api/projects/{pid}/chapters").json()
    return next(c["acx_status"] for c in chapters if c["id"] == cid)


def test_first_request_measures_caches_and_reports_each_check(clean_db, monkeypatch):
    pid, cid, wav = _chapter_with_audio()
    calls = []
    monkeypatch.setattr(audio_qa, "measure_loudness", lambda p: calls.append(p) or dict(MEASURED))

    response = client.get(f"/api/projects/{pid}/chapters/{cid}/assets/loudness")

    assert response.status_code == 200
    body = response.json()
    assert body["measured"] == MEASURED
    assert body["acx"]["verdict"] == "pass"
    assert [c["id"] for c in body["acx"]["checks"]] == ["rms", "peak", "noise_floor"]
    assert response.headers["cache-control"] == "no-store"
    assert len(calls) == 1 and wav.with_suffix(".loudness.json").exists()


def test_a_fresh_sidecar_is_served_without_measuring(clean_db, monkeypatch):
    pid, cid, wav = _chapter_with_audio()
    _write_sidecar(wav, {**MEASURED, "rms_db": -30.0})
    monkeypatch.setattr(audio_qa, "measure_loudness", _never)

    body = client.get(f"/api/projects/{pid}/chapters/{cid}/assets/loudness").json()

    assert body["acx"]["verdict"] == "fail"


def test_a_stale_sidecar_is_measured_again(clean_db, monkeypatch):
    pid, cid, wav = _chapter_with_audio()
    _write_sidecar(wav, {**MEASURED, "rms_db": -30.0})
    wav.write_bytes(b"RIFF....a newer render of the chapter")
    monkeypatch.setattr(audio_qa, "measure_loudness", lambda _p: dict(MEASURED))

    body = client.get(f"/api/projects/{pid}/chapters/{cid}/assets/loudness").json()

    assert body["measured"]["rms_db"] == -20.5


def test_no_audio_and_no_measurement_are_not_found(clean_db, monkeypatch):
    pid = create_project("P1")
    cid = create_chapter(pid, "C1", "Text")
    assert client.get(f"/api/projects/{pid}/chapters/{cid}/assets/loudness").status_code == 404

    pid, cid, _wav = _chapter_with_audio()
    monkeypatch.setattr(audio_qa, "measure_loudness", lambda _p: None)
    assert client.get(f"/api/projects/{pid}/chapters/{cid}/assets/loudness").status_code == 404


@pytest.mark.parametrize("hostile", ["..%2F..%2Fsecrets", "%2e%2e", "a%5Cb", "..%5C..%5Cx"])
def test_hostile_chapter_ids_and_filenames_are_refused(clean_db, monkeypatch, hostile):
    pid, cid, _wav = _chapter_with_audio()
    monkeypatch.setattr(audio_qa, "measure_loudness", _never)

    by_id = client.get(f"/api/projects/{pid}/chapters/{hostile}/assets/loudness")
    by_name = client.get(f"/api/projects/{pid}/chapters/{cid}/assets/loudness?filename={hostile}")

    assert by_id.status_code in (400, 403, 404)
    assert by_name.status_code in (400, 403, 404)


def test_the_chapter_list_reads_status_from_the_cache_and_never_measures(clean_db, monkeypatch):
    pid, cid, wav = _chapter_with_audio()
    monkeypatch.setattr(audio_qa, "measure_loudness", _never)

    assert _status_of(pid, cid) == "unknown"
    _write_sidecar(wav)
    assert _status_of(pid, cid) == "pass"
    _write_sidecar(wav, {**MEASURED, "true_peak_db": -3.2})
    assert _status_of(pid, cid) == "warn"
    _write_sidecar(wav, {**MEASURED, "noise_floor_db": -40.0})
    assert _status_of(pid, cid) == "fail"
    wav.write_bytes(b"RIFF....rendered again since it was measured")
    assert _status_of(pid, cid) == "unknown"


def test_a_chapter_with_no_audio_reads_unknown(clean_db):
    pid = create_project("P1")
    cid = create_chapter(pid, "C1", "Text")
    assert _status_of(pid, cid) == "unknown"
