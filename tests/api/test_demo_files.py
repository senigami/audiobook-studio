"""Help shows scenes from /demo in frames, so /demo must never answer with the real app."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.web import _mount_demo


def _client(directory):
    app = FastAPI()
    _mount_demo(app, directory)

    @app.get("/{path:path}")
    def catch_all(path: str):
        return {"real": "app"}

    return TestClient(app)


def test_a_missing_demo_folder_is_not_found_rather_than_the_app(tmp_path):
    client = _client(tmp_path / "gone")
    for address in ("/demo/", "/demo/index.html", "/demo/assets/x.js"):
        assert client.get(address).status_code == 404


def test_the_demo_page_is_not_cached_and_its_hashed_files_may_be(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<p>demo</p>", encoding="utf-8")
    (tmp_path / "assets" / "a-1234.js").write_text("1", encoding="utf-8")
    client = _client(tmp_path)
    for address in ("/demo/", "/demo/index.html"):
        response = client.get(address)
        assert response.status_code == 200
        assert "no-store" in response.headers["cache-control"]
    assert "no-store" not in client.get("/demo/assets/a-1234.js").headers.get("cache-control", "")
