"""Cross-site write refusal and Host allow-list on the HTTP API."""
import io
import socket
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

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

    @pytest.mark.parametrize("host", ["studio.localhost:8123", "A.B.LOCALHOST"])
    def test_names_ending_in_localhost_pass(self, client, host):
        assert client.get("/api/engines/registry", headers={"Host": host}).status_code == 200

    @pytest.mark.parametrize("host", ["localhost.evil.example", "notlocalhost", "evil-localhost.example"])
    def test_names_that_only_contain_localhost_are_refused(self, client, host):
        assert client.get("/api/engines/registry", headers={"Host": host}).status_code == 400

    @pytest.fixture
    def own_name(self):
        from app.core import request_origin

        request_origin._own_hostnames.cache_clear()
        with patch.object(request_origin.socket, "gethostname", return_value="Studio-Box"), \
                patch.object(request_origin.socket, "getfqdn", return_value="studio-box.home.example"):
            yield
        request_origin._own_hostnames.cache_clear()

    @pytest.mark.parametrize("host", ["studio-box:8123", "STUDIO-BOX.local:8123", "studio-box.home.example:8123"])
    def test_this_machines_own_names_pass(self, client, own_name, host):
        assert client.get("/api/engines/registry", headers={"Host": host}).status_code == 200

    @pytest.mark.parametrize(
        "host",
        ["other-box:8123", "other-box.local:8123", "studio-box.evil.example", "studio-box.lan", "attacker"],
    )
    def test_other_dotless_and_local_names_are_refused(self, client, own_name, host):
        """A LAN peer can answer mDNS or LLMNR for these, so they must be listed to pass."""
        assert client.get("/api/engines/registry", headers={"Host": host}).status_code == 400

    def test_a_refused_name_cannot_write_even_with_a_matching_origin(self, client, own_name, bridge):
        response = _import(client, {"Host": "attacker.local:8123", "Origin": "http://attacker.local:8123"})

        assert response.status_code == 400
        bridge.import_plugin.assert_not_called()

    def test_environment_list_allows_a_name(self, client, own_name, monkeypatch):
        monkeypatch.setenv("AUDIOBOOK_STUDIO_ALLOWED_HOSTS", "box.fritz.box, Other.Lan")

        assert client.get("/api/engines/registry", headers={"Host": "box.fritz.box:8123"}).status_code == 200
        assert client.get("/api/engines/registry", headers={"Host": "other.lan"}).status_code == 200
        assert client.get("/api/engines/registry", headers={"Host": "third.lan"}).status_code == 400

    def test_page_navigation_gets_a_readable_page_naming_the_host(self, client):
        response = client.get("/", headers={"Host": "box.fritz.box:8123", "Accept": "text/html,*/*"})

        assert response.status_code == 400
        assert response.headers["content-type"].startswith("text/html")
        assert "box.fritz.box" in response.text
        assert "IP address" in response.text
        assert "allowed_hosts" in response.text

    def test_the_refused_host_is_escaped_in_the_page(self, client):
        response = client.get("/", headers={"Host": "<script>x</script>", "Accept": "text/html"})

        assert response.status_code == 400
        assert "<script>x</script>" not in response.text

    def test_api_request_with_a_refused_host_still_gets_json(self, client):
        response = client.get("/api/home", headers={"Host": "box.fritz.box:8123", "Accept": "application/json"})

        assert response.status_code == 400
        assert response.json()["detail"]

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


class TestSecFetchSite:
    def test_same_origin_write_passes_when_a_proxy_rewrote_host(self, client, bridge):
        response = _import(client, {
            "Host": "127.0.0.1:8123",
            "Origin": "https://studio.example.net",
            "Sec-Fetch-Site": "same-origin",
        })

        assert response.status_code == 200
        bridge.import_plugin.assert_called_once()

    def test_same_origin_does_not_bypass_the_host_check(self, client, bridge):
        response = _import(client, {"Host": "evil.example", "Sec-Fetch-Site": "same-origin"})

        assert response.status_code == 400

    @pytest.mark.parametrize("fetch_site", ["cross-site", "same-site"])
    def test_cross_site_and_foreign_same_site_origins_are_still_refused(self, client, bridge, fetch_site):
        response = _import(client, {
            "Host": "127.0.0.1:8123",
            "Origin": "http://localhost:3000",
            "Sec-Fetch-Site": fetch_site,
        })

        assert response.status_code == 403
        bridge.import_plugin.assert_not_called()


class TestWebSocketHost:
    def test_foreign_host_is_refused_before_accept(self, client):
        headers = {"Host": "rebind.attacker.example:8123", "Origin": "http://rebind.attacker.example:8123"}

        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/ws", headers=headers) as ws:
                ws.send_json({"type": "jobs_snapshot_request"})
                ws.receive_json()

    def test_loopback_host_is_accepted(self, client):
        with client.websocket_connect("/ws", headers={"Host": "127.0.0.1:8123"}) as ws:
            ws.send_json({"type": "jobs_snapshot_request"})
            assert ws.receive_json()["type"] == "jobs_snapshot"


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
