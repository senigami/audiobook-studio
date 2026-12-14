"""Routes that parse a JSON body by hand refuse any other content type."""
import json

import pytest
from fastapi.testclient import TestClient

from app.api.web import app as fastapi_app

_HEADERS = {"Host": "127.0.0.1:8123"}


@pytest.fixture
def client():
    return TestClient(fastapi_app)


_ROUTES = [
    ("put", "/api/segments/seg-1", {"text_content": "x"}),
    ("post", "/api/chapters/ch-1/sync-segments", {"text": "x"}),
    ("post", "/api/speaker-profiles/Nobody/settings", {"speed": 1.0}),
    ("post", "/api/speaker-profiles/Nobody/versions/ab-test", {"version_a_id": "a", "version_b_id": "b", "test_text": "t"}),
]


@pytest.mark.parametrize(("method", "path", "body"), _ROUTES)
def test_text_plain_body_is_refused_with_415(client, method, path, body):
    from unittest.mock import patch

    with patch("app.api.routers.chapters.update_segment") as update, \
            patch("app.api.routers.chapters.sync_chapter_segments") as sync, \
            patch("app.api.routers.voices_actions.update_speaker_settings") as speaker:
        response = getattr(client, method)(
            path, content=json.dumps(body), headers={**_HEADERS, "Content-Type": "text/plain"}
        )

    assert response.status_code == 415
    update.assert_not_called()
    sync.assert_not_called()
    speaker.assert_not_called()


@pytest.mark.parametrize(("method", "path", "body"), _ROUTES)
def test_form_body_is_refused_with_415(client, method, path, body):
    response = getattr(client, method)(path, data={k: str(v) for k, v in body.items()}, headers=_HEADERS)

    assert response.status_code == 415


def test_json_body_still_reaches_the_segment_route(client):
    from unittest.mock import patch

    with patch("app.api.routers.chapters.update_segment", return_value=True) as update:
        response = client.put("/api/segments/seg-1", json={"text_content": "hello"}, headers=_HEADERS)

    assert response.status_code == 200
    update.assert_called_once_with("seg-1", text_content="hello")
