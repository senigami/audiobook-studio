"""The TTS Server app refuses cross-site writes and unexpected Host headers."""
import io
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

import app.tts_server.server as server_mod


@pytest.fixture
def client():
    return TestClient(server_mod.app)


def _import(client, headers):
    return client.post(
        "/plugins/import",
        files={"file": ("plugin.zip", io.BytesIO(b"PK"), "application/zip")},
        headers=headers,
    )


def test_cross_site_plugin_import_is_refused_and_nothing_is_installed(client):
    with patch.object(server_mod.plugin_staging, "import_plugin_zip") as install:
        response = _import(client, {"Host": "127.0.0.1:7862", "Origin": "http://evil.example"})

    assert response.status_code == 403
    install.assert_not_called()


def test_foreign_host_is_refused_on_every_method(client):
    assert client.get("/engines", headers={"Host": "evil.example:7862"}).status_code == 400
    assert _import(client, {"Host": "evil.example:7862"}).status_code == 400


def test_the_main_apps_own_client_calls_pass(client):
    """tts_client sends a loopback Host and no Origin."""
    with patch.object(server_mod.plugin_staging, "import_plugin_zip", return_value={"ok": True}) as install:
        response = _import(client, {"Host": "127.0.0.1:7862"})

    assert response.status_code == 200
    install.assert_called_once()
    assert client.get("/engines", headers={"Host": "localhost:7862"}).status_code != 400


def test_sec_fetch_site_cross_site_delete_is_refused(client):
    response = client.delete(
        "/engines/anything", headers={"Host": "127.0.0.1:7862", "Sec-Fetch-Site": "cross-site"}
    )

    assert response.status_code == 403
