import os

import pytest
from fastapi.testclient import TestClient
from app.api.web import app
from app.core.config import get_project_m4b_dir
from app.db import create_project

client = TestClient(app)

def test_project_audiobook_history_endpoint(tmp_path):
    # 1. Setup project
    pid = create_project("History Test")

    # 2. Create mock m4b files in the project's m4b dir
    m4b_dir = get_project_m4b_dir(pid)
    m4b_dir.mkdir(parents=True, exist_ok=True)

    f1 = m4b_dir / "v1.m4b"
    f1.write_text("audio v1")
    # Set explicit mtime to guarantee ordering without sleeping
    t1 = 1_700_000_000.0
    os.utime(f1, (t1, t1))

    f2 = m4b_dir / "v2.m4b"
    f2.write_text("audio v2")
    t2 = t1 + 60.0
    os.utime(f2, (t2, t2))

    # 3. Call the new endpoint
    response = client.get(f"/api/projects/{pid}/audiobooks")
    assert response.status_code == 200
    data = response.json()

    # 4. Verify data structure and sorting (newest first)
    assert len(data) == 2
    assert data[0]["filename"] == "v2.m4b"
    assert data[1]["filename"] == "v1.m4b"

    assert "created_at" in data[0]
    assert "size_bytes" in data[0]
    assert data[0]["size_bytes"] == len("audio v2")
    assert data[0]["url"] == f"/projects/{pid}/m4b/v2.m4b"
    assert data[0]["download_filename"] == "v2.m4b"


def test_project_audiobook_history_prefers_title_for_download_filename(tmp_path, monkeypatch):
    pid = create_project("Download Name Test")
    m4b_dir = get_project_m4b_dir(pid)
    m4b_dir.mkdir(parents=True, exist_ok=True)
    out = m4b_dir / "The Lantern on Briar Hill_cc00ce37_2026-03-26_12-53-25.m4b"
    out.write_text("audio")

    class DummyCompleted:
        def __init__(self, stdout: str):
            self.stdout = stdout

    def fake_run(*args, **kwargs):
        return DummyCompleted('{"format":{"duration":"60","tags":{"title":"The Lantern on Briar Hill"}}}')

    monkeypatch.setattr("subprocess.run", fake_run)

    response = client.get(f"/api/projects/{pid}/audiobooks")
    assert response.status_code == 200
    data = response.json()
    assert data[0]["filename"] == "The Lantern on Briar Hill_cc00ce37_2026-03-26_12-53-25.m4b"
    assert data[0]["download_filename"] == "The Lantern on Briar Hill.m4b"

@pytest.mark.parametrize("scoped", [True, False])
def test_delete_audiobook(scoped):
    pid = create_project("Delete Test")
    m4b_dir = get_project_m4b_dir(pid)
    m4b_dir.mkdir(parents=True, exist_ok=True)
    neighbor = get_project_m4b_dir(create_project("Neighbor"))
    neighbor.mkdir(parents=True, exist_ok=True)

    filename = f"to_delete_{pid}.m4b"
    stem = filename.removesuffix(".m4b")
    owned = [m4b_dir / name for name in (filename, stem + ".jpg", filename + ".description")]
    unrelated = [m4b_dir / (stem + ".description"), m4b_dir / "sibling.m4b",
                 neighbor / (filename + ".description"), neighbor / "outside.webp"]
    if scoped:
        unrelated.append(neighbor / filename)
    for path in owned + unrelated:
        path.write_text("test data")
    linked_cover = m4b_dir / (stem + ".webp")
    linked_cover.symlink_to(neighbor / "outside.webp")

    response = client.delete(f"/api/audiobook/{filename}", params={"project_id": pid} if scoped else {})
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "message": f"Deleted {filename}"}
    assert all(not path.exists() for path in owned)
    assert all(path.read_text() == "test data" for path in unrelated)


@pytest.mark.parametrize("scoped", [True, False])
@pytest.mark.parametrize("filename", ["..%5Cescape.m4b", "..%2Fescape.m4b"])
def test_delete_audiobook_rejects_traversal(scoped, filename):
    pid = create_project("Traversal Test")
    outside = get_project_m4b_dir(pid).parent / "escape.m4b"
    outside.parent.mkdir(parents=True, exist_ok=True)
    outside.write_text("outside")
    response = client.delete(f"/api/audiobook/{filename}", params={"project_id": pid} if scoped else {})
    assert response.status_code == 403
    assert response.json() == {"status": "error", "message": "Invalid filename"}
    assert outside.read_text() == "outside"
