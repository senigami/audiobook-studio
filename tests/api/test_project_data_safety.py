import io
import os
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core.config import get_chapter_dir, get_project_dir
from app.db.chapters import create_chapter, update_chapter
from app.db.models import Job
from app.db.projects import create_project
from app.db.state import clear_all_jobs, put_job


@pytest.fixture
def client():
    return TestClient(app)


class _RecordingOrchestrator:
    def __init__(self, on_cancel=None):
        self.cancelled = []
        self._on_cancel = on_cancel

    def cancel(self, job_id):
        if self._on_cancel:
            self._on_cancel()
        self.cancelled.append(job_id)
        return True


def _chapter_with_audio(pid, audio=b"RIFF-original"):
    cid = create_chapter(pid, "Chapter 1", "text")
    chapter_dir = get_chapter_dir(pid, cid)
    chapter_dir.mkdir(parents=True, exist_ok=True)
    (chapter_dir / "chapter.wav").write_bytes(audio)
    update_chapter(cid, audio_status="done", audio_file_path="chapter.wav", audio_generated_at=1.0)
    return cid, chapter_dir


def _running_job(cid, pid):
    put_job(Job(id=f"job-{cid}", chapter_id=cid, project_id=pid, chapter_file=cid,
                created_at=1.0, status="running", engine="xtts"))


def test_backup_download_with_cjk_title_returns_valid_header(client):
    pid = create_project("日本語の本")
    _chapter_with_audio(pid)

    response = client.get(f"/api/projects/{pid}/backup-bundle/download")

    assert response.status_code == 200
    disposition = response.headers["content-disposition"]
    disposition.encode("latin-1")
    assert "filename*=UTF-8''%E6%97%A5" in disposition
    assert zipfile.ZipFile(io.BytesIO(response.content)).testzip() is None


def test_download_removes_its_temp_archive_and_save_writes_a_file(client):
    from app.core.config import TRANSIENT_DIR

    pid = create_project("Streamed")
    _chapter_with_audio(pid)

    assert client.get(f"/api/projects/{pid}/backup-bundle/download").status_code == 200
    assert not list((TRANSIENT_DIR / "backup-downloads").glob("*"))

    from app.api.routers import projects_helpers

    targets = []
    real_write = projects_helpers._write_backup_archive

    def spy(bundle, target_path):
        targets.append(target_path)
        real_write(bundle, target_path)
        assert target_path.is_file()

    # The archive is built as a file beside its final name, not in memory.
    with patch.object(projects_helpers, "_write_backup_archive", side_effect=spy):
        saved = client.post(f"/api/projects/{pid}/backup-bundle/save").json()
    assert [t.parent for t in targets] == [get_project_dir(pid) / "backups"]
    assert targets[0].name.endswith(".part")
    backup = get_project_dir(pid) / "backups" / saved["filename"]
    assert backup.is_file() and zipfile.is_zipfile(backup)
    assert not list(backup.parent.glob("*.part"))


def test_failed_archive_leaves_no_final_or_partial_file(client):
    pid = create_project("Fails")
    _chapter_with_audio(pid)

    with patch("zipfile.ZipFile.writestr", side_effect=OSError("disk full")):
        response = client.post(f"/api/projects/{pid}/backup-bundle/save")

    assert response.status_code == 500
    assert not list((get_project_dir(pid) / "backups").glob("*"))


def test_restore_refuses_chapter_with_active_job_and_keeps_audio(client):
    clear_all_jobs()
    pid = create_project("Busy")
    cid, chapter_dir = _chapter_with_audio(pid, audio=b"RIFF-backed-up")
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    (chapter_dir / "chapter.wav").write_bytes(b"RIFF-being-rendered")
    _running_job(cid, pid)

    response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 409
    assert response.json()["busy_chapter_ids"] == [cid]
    assert (chapter_dir / "chapter.wav").read_bytes() == b"RIFF-being-rendered"
    clear_all_jobs()


def test_restore_failing_mid_write_keeps_previous_audio(client):
    pid = create_project("Crash")
    cid, chapter_dir = _chapter_with_audio(pid, audio=b"RIFF-backed-up")
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    live = chapter_dir / "chapter.wav"
    live.write_bytes(b"RIFF-current")

    def broken_copy(src, dst, *args, **kwargs):
        dst.write(b"RIF")
        raise OSError("power cut")

    with patch("app.api.routers.projects_restore.shutil.copyfileobj", side_effect=broken_copy):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 500
    assert live.read_bytes() == b"RIFF-current"
    assert not list(chapter_dir.glob("*.part"))


def test_deleting_a_chapter_cancels_its_job_before_files_go(client):
    clear_all_jobs()
    pid = create_project("Delete chapter")
    cid, chapter_dir = _chapter_with_audio(pid)
    _running_job(cid, pid)
    seen = {}
    fake = _RecordingOrchestrator(on_cancel=lambda: seen.setdefault("dir_present", chapter_dir.exists()))

    with patch("app.orchestration.scheduler.orchestrator.create_orchestrator", return_value=fake):
        response = client.delete(f"/api/chapters/{cid}")

    assert response.status_code == 200
    assert fake.cancelled == [f"job-{cid}"]
    assert seen["dir_present"] is True
    clear_all_jobs()


def test_deleting_a_project_cancels_its_jobs_before_files_go(client):
    clear_all_jobs()
    pid = create_project("Delete project")
    cid, _chapter_dir = _chapter_with_audio(pid)
    _running_job(cid, pid)
    project_dir = get_project_dir(pid)
    seen = {}
    fake = _RecordingOrchestrator(on_cancel=lambda: seen.setdefault("dir_present", project_dir.exists()))

    with patch("app.orchestration.scheduler.orchestrator.create_orchestrator", return_value=fake):
        response = client.delete(f"/api/projects/{pid}")

    assert response.status_code == 200
    assert fake.cancelled == [f"job-{cid}"]
    assert seen["dir_present"] is True
    assert not project_dir.exists()
    clear_all_jobs()


def _backed_up_chapter_with_timing(client, name):
    import json

    from tests.api.test_project_backup_restore import _valid_timing_sidecar

    pid = create_project(name)
    cid, chapter_dir = _chapter_with_audio(pid, audio=b"RIFF-backed-up")
    (chapter_dir / "chapter.timing.json").write_text(json.dumps(_valid_timing_sidecar(cid, 1000.0)))
    update_chapter(cid, audio_generated_at=1000.0)
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]

    # State after the backup was taken: newer audio and timing the restore must not half-replace.
    (chapter_dir / "chapter.wav").write_bytes(b"RIFF-newer")
    (chapter_dir / "chapter.timing.json").write_text(json.dumps(_valid_timing_sidecar(cid, 2000.0)))
    update_chapter(cid, audio_generated_at=2000.0)
    return pid, cid, chapter_dir, filename


def _generated_at(cid):
    from app.db.chapters import get_chapter

    return get_chapter(cid)["audio_generated_at"]


def test_restore_with_failing_timing_write_changes_nothing(client):
    pid, cid, chapter_dir, filename = _backed_up_chapter_with_timing(client, "Timing fails")
    timing_before = (chapter_dir / "chapter.timing.json").read_bytes()

    with patch("app.api.routers.projects_restore.write_timing_sidecar", side_effect=OSError("disk full")):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 500
    assert (chapter_dir / "chapter.wav").read_bytes() == b"RIFF-newer"
    assert (chapter_dir / "chapter.timing.json").read_bytes() == timing_before
    assert _generated_at(cid) == 2000.0
    assert not [p for p in chapter_dir.iterdir() if p.suffix in {".part", ".undo", ".restore"} or ".restore." in p.name]


def _row_state(cid):
    from app.db.chapters import get_chapter

    row = get_chapter(cid)
    return (row["audio_status"], row["audio_file_path"], row["audio_generated_at"])


def _fail_when(predicate):
    real = os.replace

    def replace(src, dst, *args, **kwargs):
        if predicate(str(src)):
            raise OSError("injected failure")
        return real(src, dst, *args, **kwargs)

    return replace


_FAILING_STEPS = {
    "undo_copy": lambda: [
        patch("app.api.routers.projects_restore.os.link", side_effect=OSError("no hardlinks")),
        patch("app.api.routers.projects_restore.shutil.copyfile", side_effect=OSError("disk full")),
    ],
    "audio_swap": lambda: [patch("app.api.routers.projects_restore.os.replace", side_effect=_fail_when(lambda s: s.endswith(".restore.part")))],
    "timing_swap": lambda: [patch("app.api.routers.projects_restore.os.replace", side_effect=_fail_when(lambda s: s.endswith(".restore")))],
    "row_update": lambda: [patch("app.api.routers.projects_restore.update_chapter", side_effect=RuntimeError("db locked"))],
}


@pytest.mark.parametrize("had_audio", [True, False], ids=["prior-audio", "no-prior-audio"])
@pytest.mark.parametrize("step", list(_FAILING_STEPS))
def test_restore_failing_at_any_step_puts_the_before_state_back(client, step, had_audio):
    from contextlib import ExitStack

    from app.db.reconcile import reconcile_project_audio

    if step == "undo_copy" and not had_audio:
        pytest.skip("no live audio exists, so no undo copy is ever attempted")

    pid, cid, chapter_dir, filename = _backed_up_chapter_with_timing(client, f"Step {step} {had_audio}")
    if not had_audio:
        (chapter_dir / "chapter.wav").unlink()
        (chapter_dir / "chapter.timing.json").unlink()
        update_chapter(cid, audio_status="unprocessed", audio_file_path=None, audio_generated_at=None)

    def snapshot():
        return {p.name: p.read_bytes() for p in chapter_dir.iterdir() if p.is_file()}

    files_before, row_before = snapshot(), _row_state(cid)

    with ExitStack() as stack:
        for patcher in _FAILING_STEPS[step]():
            stack.enter_context(patcher)
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 500
    assert snapshot() == files_before
    assert _row_state(cid) == row_before
    reconcile_project_audio(pid)
    assert snapshot() == files_before
    assert _row_state(cid) == row_before


def test_two_saves_in_the_same_second_end_as_two_distinct_valid_archives(tmp_path):
    import threading

    from app.api.routers import projects_helpers
    from app.api.routers.projects_helpers import _create_backup_archive, _get_project_service

    pid = create_project("Same second")
    _chapter_with_audio(pid)
    bundle = _get_project_service().create_backup_bundle(pid)
    target = tmp_path / "same-name.zip"
    real_write = projects_helpers._write_backup_archive
    both_written = threading.Barrier(2, timeout=10)
    results = []

    def write_then_wait(bundle_arg, path):
        real_write(bundle_arg, path)
        both_written.wait()  # both archives are fully written before either is renamed into place

    def save():
        try:
            results.append(_create_backup_archive(bundle, target))
        except Exception as exc:  # pragma: no cover - failure path of the assertion below
            results.append(exc)

    with patch.object(projects_helpers, "_write_backup_archive", side_effect=write_then_wait):
        threads = [threading.Thread(target=save) for _ in range(2)]
        [t.start() for t in threads]
        [t.join() for t in threads]

    assert sorted(p.name for p in results) == ["same-name.zip", "same-name_2.zip"]
    for path in results:
        assert zipfile.ZipFile(path).testzip() is None
    assert not list(tmp_path.glob("*.part"))


def test_failed_put_back_keeps_the_undo_file_and_still_restores_the_other_file(client, caplog):
    pid, cid, chapter_dir, filename = _backed_up_chapter_with_timing(client, "Put back fails")
    timing_before = (chapter_dir / "chapter.timing.json").read_bytes()
    real = os.replace

    def replace(src, dst, *args, **kwargs):
        if str(src).endswith(".restore.undo") and str(dst).endswith(".timing.json"):
            raise OSError("cannot put timing back")
        return real(src, dst, *args, **kwargs)

    with patch("app.api.routers.projects_restore.update_chapter", side_effect=RuntimeError("db locked")), \
         patch("app.api.routers.projects_restore.os.replace", side_effect=replace):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 500
    assert (chapter_dir / "chapter.wav").read_bytes() == b"RIFF-newer"
    kept = [p for p in chapter_dir.iterdir() if ".timing.json." in p.name and p.name.endswith(".restore.undo")]
    assert len(kept) == 1 and kept[0].read_bytes() == timing_before
    assert not [p for p in chapter_dir.iterdir() if p.name.startswith("chapter.wav.") and p.name.endswith(".undo")]


def test_multi_chapter_restore_that_fails_part_way_lists_what_was_restored(client):
    import json

    from app.db.chapters import update_chapter as real_update
    from tests.api.test_project_backup_restore import _valid_timing_sidecar

    clear_all_jobs()
    pid = create_project("Two chapters")
    first, first_dir = _chapter_with_audio(pid, audio=b"RIFF-first-backed-up")
    second, second_dir = _chapter_with_audio(pid, audio=b"RIFF-second-backed-up")
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    (first_dir / "chapter.wav").write_bytes(b"RIFF-first-newer")
    (second_dir / "chapter.wav").write_bytes(b"RIFF-second-newer")

    calls = []

    def fail_on_second(chapter_id, **kwargs):
        calls.append(chapter_id)
        if len(calls) == 2:
            raise RuntimeError("db locked")
        return real_update(chapter_id, **kwargs)

    with patch("app.api.routers.projects_restore.update_chapter", side_effect=fail_on_second):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 500
    body = response.json()
    assert body["restored_chapter_ids"] == [calls[0]]
    assert body["failed_chapter_id"] == calls[1]
    restored_dir = first_dir if calls[0] == first else second_dir
    failed_dir = second_dir if calls[0] == first else first_dir
    assert (restored_dir / "chapter.wav").read_bytes().endswith(b"backed-up")
    assert (failed_dir / "chapter.wav").read_bytes().endswith(b"newer")


def test_chapter_deleted_between_the_check_and_the_commit_is_not_restored_or_recreated(client):
    from app.api.routers import projects_restore
    from app.db.chapters import delete_chapter

    clear_all_jobs()
    pid = create_project("Deleted mid restore")
    cid, chapter_dir = _chapter_with_audio(pid)
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    real_commit = projects_restore.commit_restored_chapter

    def delete_then_commit(*args, **kwargs):
        delete_chapter(cid)
        return real_commit(*args, **kwargs)

    with patch.object(projects_restore, "commit_restored_chapter", side_effect=delete_then_commit):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 200
    body = response.json()
    assert body["restored_chapter_ids"] == []
    assert body["skipped_chapter_ids"] == [cid]
    # Nothing was written for the deleted chapter: no audio, no timing, no staged or undo files.
    assert not [p for p in chapter_dir.rglob("*") if p.is_file()]


def test_restore_refuses_a_chapter_whose_job_is_still_cancelling(client):
    clear_all_jobs()
    pid = create_project("Cancelling")
    cid, chapter_dir = _chapter_with_audio(pid, audio=b"RIFF-backed-up")
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    (chapter_dir / "chapter.wav").write_bytes(b"RIFF-live")
    put_job(Job(id=f"job-{cid}", chapter_id=cid, project_id=pid, chapter_file=cid,
                created_at=1.0, status="cancelling", engine="xtts"))

    response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 409
    assert (chapter_dir / "chapter.wav").read_bytes() == b"RIFF-live"
    clear_all_jobs()


def test_restore_whose_row_update_reports_the_row_gone_is_undone_and_not_reported(client):
    pid, cid, chapter_dir, filename = _backed_up_chapter_with_timing(client, "Row gone at commit")
    timing_before = (chapter_dir / "chapter.timing.json").read_bytes()

    with patch("app.api.routers.projects_restore.update_chapter", return_value=False):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 500
    body = response.json()
    assert body["restored_chapter_ids"] == []
    assert body["failed_chapter_id"] == cid
    assert (chapter_dir / "chapter.wav").read_bytes() == b"RIFF-newer"
    assert (chapter_dir / "chapter.timing.json").read_bytes() == timing_before


def test_job_that_appears_for_a_later_chapter_after_the_first_check_gives_409_with_restored_list(client):
    clear_all_jobs()
    pid = create_project("Late job")
    first, first_dir = _chapter_with_audio(pid, audio=b"RIFF-first-backed-up")
    second, second_dir = _chapter_with_audio(pid, audio=b"RIFF-second-backed-up")
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    (first_dir / "chapter.wav").write_bytes(b"RIFF-first-newer")
    (second_dir / "chapter.wav").write_bytes(b"RIFF-second-newer")
    calls = []

    def second_lookup_finds_a_job(chapter_ids):
        calls.append(list(chapter_ids)[0])
        return set(chapter_ids) if len(calls) == 2 else set()

    with patch("app.api.routers.projects_restore.chapter_ids_with_active_jobs", side_effect=second_lookup_finds_a_job):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 409
    body = response.json()
    assert body["restored_chapter_ids"] == [calls[0]]
    assert body["busy_chapter_ids"] == [calls[1]]
    restored_dir = first_dir if calls[0] == first else second_dir
    busy_dir = second_dir if calls[0] == first else first_dir
    assert (restored_dir / "chapter.wav").read_bytes().endswith(b"backed-up")
    assert (busy_dir / "chapter.wav").read_bytes().endswith(b"newer")


def _tree(root):
    return sorted(str(p.relative_to(root)) for p in root.rglob("*")) if root.exists() else None


def test_restore_racing_a_chapter_delete_creates_nothing(client):
    from app.api.routers import projects_backups
    from app.db.chapters import delete_chapter

    clear_all_jobs()
    pid = create_project("Chapter deleted first")
    cid, chapter_dir = _chapter_with_audio(pid)
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    real_restore = projects_backups.restore_chapter
    seen = {}

    def delete_then_restore(*args, **kwargs):
        delete_chapter(cid)
        seen["after_delete"] = _tree(get_project_dir(pid))
        return real_restore(*args, **kwargs)

    with patch.object(projects_backups, "restore_chapter", side_effect=delete_then_restore):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 200
    assert response.json()["skipped_chapter_ids"] == [cid]
    assert _tree(get_project_dir(pid)) == seen["after_delete"]


def test_restore_racing_a_project_delete_does_not_recreate_the_chapter_folder(client):
    from app.api.routers import projects_backups
    from app.db.projects import delete_project

    clear_all_jobs()
    pid = create_project("Project deleted first")
    cid, chapter_dir = _chapter_with_audio(pid)
    filename = client.post(f"/api/projects/{pid}/backup-bundle/save").json()["filename"]
    real_restore = projects_backups.restore_chapter

    def delete_then_restore(*args, **kwargs):
        delete_project(pid)
        return real_restore(*args, **kwargs)

    with patch.object(projects_backups, "restore_chapter", side_effect=delete_then_restore):
        response = client.post(f"/api/projects/{pid}/backups/{filename}/restore")

    assert response.status_code == 200
    assert response.json()["skipped_chapter_ids"] == [cid]
    assert not chapter_dir.exists()
