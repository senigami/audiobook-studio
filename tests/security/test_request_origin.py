"""Cross-site write refusal and Host allow-list on the HTTP API."""
import io
import socket
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app as fastapi_app


@pytest.fixture
def client():
    return TestClient(fastapi_app)


@pytest.fixture
def bridge():
    fake = MagicMock()
    fake.import_plugin.return_value = {"status": "ok"}
    with patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=fake):
        yield fake


def _import(client, headers):
    return client.post(
        "/api/engines/import",
        files={"file": ("plugin.zip", io.BytesIO(b"PK"), "application/zip")},
        headers=headers,
    )


class TestCrossSiteWrites:
    def test_foreign_origin_is_refused_and_import_never_runs(self, client, bridge):
        response = _import(client, {"Host": "127.0.0.1:8123", "Origin": "http://evil.example"})

        assert response.status_code == 403
        assert "detail" in response.json()
        bridge.import_plugin.assert_not_called()

    def test_origin_equal_to_host_is_not_refused(self, client, bridge):
        response = _import(client, {"Host": "127.0.0.1:8123", "Origin": "http://127.0.0.1:8123"})

        assert response.status_code == 200
        bridge.import_plugin.assert_called_once()

    def test_origin_on_another_port_is_refused(self, client, bridge):
        response = _import(client, {"Host": "127.0.0.1:8123", "Origin": "http://127.0.0.1:9999"})

        assert response.status_code == 403
        bridge.import_plugin.assert_not_called()

    def test_null_origin_is_refused(self, client, bridge):
        response = _import(client, {"Host": "127.0.0.1:8123", "Origin": "null"})

        assert response.status_code == 403
        bridge.import_plugin.assert_not_called()

    def test_no_origin_is_not_refused(self, client, bridge):
        response = _import(client, {"Host": "127.0.0.1:8123"})

        assert response.status_code == 200
        bridge.import_plugin.assert_called_once()

    def test_sec_fetch_site_cross_site_delete_is_refused(self, client):
        response = client.delete(
            "/api/projects/does-not-exist",
            headers={"Host": "127.0.0.1:8123", "Sec-Fetch-Site": "cross-site"},
        )

        assert response.status_code == 403

    def test_foreign_origin_on_a_read_is_not_refused(self, client):
        response = client.get(
            "/api/engines/registry",
            headers={"Host": "127.0.0.1:8123", "Origin": "http://evil.example"},
        )

        assert response.status_code == 200


class TestHostAllowList:
    @pytest.mark.parametrize("method", ["get", "post"])
    def test_unknown_host_is_refused(self, client, method):
        response = getattr(client, method)("/api/engines/registry", headers={"Host": "evil.example"})

        assert response.status_code == 400

    @pytest.mark.parametrize(
        "host",
        ["127.0.0.1:8123", "localhost:8123", "192.168.1.20:8123", "[::1]:8123", "LocalHost"],
    )
    def test_local_and_ip_hosts_pass(self, client, host):
        response = client.get("/api/engines/registry", headers={"Host": host})

        assert response.status_code == 200

    @pytest.mark.parametrize("host", ["Stevens-MacBook-Pro:8123", "studio:8123", "printer.local:8123", "NAS.LOCAL"])
    def test_bare_and_dot_local_names_pass(self, client, host):
        assert client.get("/api/engines/registry", headers={"Host": host}).status_code == 200

    @pytest.mark.parametrize("host", ["evil.example", "127.0.0.1.nip.io", "localhost.evil.example:8123", "x.local.evil.com"])
    def test_names_a_rebinding_attacker_can_register_are_refused(self, client, host):
        assert client.get("/api/engines/registry", headers={"Host": host}).status_code == 400

    def test_machine_hostname_passes(self, client):
        machine = socket.gethostname()

        for host in (f"{machine}:8123", f"{machine.split('.')[0]}.local:8123"):
            assert client.get("/api/engines/registry", headers={"Host": host}).status_code == 200

    def test_host_in_allowed_hosts_setting_passes(self, client):
        from app.db.state import update_settings

        update_settings({"allowed_hosts": ["studio.lan"]})
        try:
            assert client.get("/api/engines/registry", headers={"Host": "studio.lan:8123"}).status_code == 200
            assert client.get("/api/engines/registry", headers={"Host": "other.lan"}).status_code == 400
        finally:
            update_settings({"allowed_hosts": []})


class TestDevProxyShape:
    def test_origin_that_matches_the_backend_host_passes_a_write(self, client, bridge):
        """What the dev proxy forwards once it rewrites the dev server's own Origin."""
        response = _import(client, {"Host": "127.0.0.1:8123", "Origin": "http://127.0.0.1:8123"})

        assert response.status_code == 200

    def test_dev_server_origin_with_a_backend_host_is_still_refused(self, client, bridge):
        """The backend stays strict; the proxy is what fixes the Origin."""
        response = _import(client, {"Host": "127.0.0.1:8123", "Origin": "http://localhost:5173"})

        assert response.status_code == 403
        bridge.import_plugin.assert_not_called()


class TestAllowedHostsSetting:
    @pytest.fixture(autouse=True)
    def _reset(self):
        from app.db.state import update_settings

        yield
        update_settings({"allowed_hosts": []})

    def test_setting_it_through_the_settings_route_takes_effect(self, client):
        assert client.get("/api/engines/registry", headers={"Host": "studio.example.net"}).status_code == 400

        saved = client.post("/api/settings", json={"allowed_hosts": ["Studio.Example.net"]})
        assert saved.status_code == 200

        assert client.get("/api/engines/registry", headers={"Host": "studio.example.net:8123"}).status_code == 200
        assert client.get("/api/engines/registry", headers={"Host": "other.example.net"}).status_code == 400

    @pytest.mark.parametrize("bad", ["http://x.example", "a b", "x.example/path", ""])
    def test_entries_that_are_not_bare_hostnames_are_refused(self, client, bad):
        response = client.post("/api/settings", json={"allowed_hosts": [bad]})

        assert response.status_code == 400
