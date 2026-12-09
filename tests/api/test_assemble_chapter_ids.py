import json

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.db.projects import create_project

client = TestClient(app)


@pytest.mark.parametrize("bad", ["not-json", json.dumps({"a": 1}), json.dumps([1, 2]), json.dumps("abc")])
def test_assemble_rejects_malformed_chapter_ids(clean_db, bad):
    pid = create_project("P")
    from app.db.chapters import create_chapter

    create_chapter(pid, "C1")

    response = client.post(f"/api/projects/{pid}/assemble", data={"chapter_ids": bad})

    assert response.status_code == 400
    assert "chapter_ids" in response.json()["error"]
    assert "Traceback" not in response.text
