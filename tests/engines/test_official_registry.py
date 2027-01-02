"""The official plugin registry is a versioned JSON file in this repo.

"Official" must never point at a repo this project does not own, or at a moving
branch: every entry names an owned GitHub repo and an exact 40-character commit.
The loader checks that when the file is read, so a bad edit fails loudly with
the entry named, never as a silent install of something unpinned.
"""
from __future__ import annotations

import copy
import json
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from app.engines import official_registry as registry
from app.engines.official_registry import RegistryError, get_official_registry, load_registry, pinned_commit_for

FIXTURE = Path(__file__).parent / "fixtures" / "official_registry_valid.json"
SHA = "0123456789abcdef0123456789abcdef01234567"


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from app.api.web import app as fastapi_app

    return TestClient(fastapi_app)


def _write(tmp_path: Path, document) -> Path:
    path = tmp_path / "registry.json"
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


def _entry(**overrides):
    entry = copy.deepcopy(json.loads(FIXTURE.read_text())["plugins"][0])
    entry.update(overrides)
    return entry


def _doc(*entries, version="1.0"):
    return {"registry_version": version, "plugins": list(entries)}


class TestLoading:
    def test_fixture_registry_loads_with_every_field(self):
        (entry,) = load_registry(FIXTURE)
        assert entry["id"] == "tts_fixture"
        assert entry["commit"] == SHA
        assert entry["version"] == "1.2.3"
        assert entry["trust_level"] == "official"
        assert entry["repo_url"] == "https://github.com/senigami/studio-tts-fixture.git"

    def test_shipped_registry_file_is_valid_and_declares_its_version(self):
        document = json.loads(registry.REGISTRY_PATH.read_text(encoding="utf-8"))
        assert document["registry_version"] == registry.REGISTRY_VERSION
        assert load_registry(registry.REGISTRY_PATH) == document["plugins"]

    def test_importing_the_module_reads_no_file(self):
        import importlib.util

        spec = importlib.util.spec_from_file_location("_registry_import_probe", registry.__file__)
        probe = importlib.util.module_from_spec(spec)
        with patch.object(Path, "read_text", side_effect=AssertionError("read at import")), patch(
            "builtins.open", side_effect=AssertionError("opened at import")
        ):
            spec.loader.exec_module(probe)

    def test_get_official_registry_reads_the_configured_path(self):
        with patch.object(registry, "REGISTRY_PATH", FIXTURE):
            assert [e["id"] for e in get_official_registry()] == ["tts_fixture"]


class TestRejection:
    @pytest.mark.parametrize(
        ("document", "message"),
        [
            ({"plugins": []}, "registry_version"),
            ({"registry_version": "2.0", "plugins": []}, "registry_version"),
            ({"registry_version": 1.0, "plugins": []}, "registry_version"),
            ({"registry_version": "1.0"}, "plugins"),
            ({"registry_version": "1.0", "plugins": {}}, "plugins"),
            (["not", "an", "object"], "object"),
        ],
    )
    def test_malformed_document(self, tmp_path, document, message):
        with pytest.raises(RegistryError, match=message):
            load_registry(_write(tmp_path, document))

    @pytest.mark.parametrize(
        ("overrides", "message"),
        [
            ({"commit": ""}, "commit"),
            ({"commit": "main"}, "commit"),
            ({"commit": SHA[:39]}, "commit"),
            ({"commit": SHA + "0"}, "commit"),
            ({"commit": SHA.upper()}, "commit"),
            ({"commit": None}, "commit"),
            ({"repo_url": "https://github.com/someone-else/studio-tts-x.git"}, "owned"),
            ({"repo_url": "http://github.com/senigami/studio-tts-x.git"}, "repo_url"),
            ({"repo_url": "https://gitlab.com/senigami/studio-tts-x.git"}, "repo_url"),
            ({"repo_url": "https://github.com/senigami/x.git?ref=y"}, "repo_url"),
            ({"repo_url": "git@github.com:senigami/x.git"}, "repo_url"),
            ({"trust_level": "community"}, "trust_level"),
            ({"version": "latest"}, "version"),
            ({"id": "fixture"}, "id"),
            ({"name": ""}, "name"),
            ({"summary": 3}, "summary"),
            ({"tags": "cloud"}, "tags"),
            ({"requirements": [1]}, "requirements"),
        ],
    )
    def test_bad_entry_is_named_in_the_error(self, tmp_path, overrides, message):
        path = _write(tmp_path, _doc(_entry(**overrides)))
        with pytest.raises(RegistryError, match=message) as exc_info:
            load_registry(path)
        assert "tts_fixture" in str(exc_info.value) or "entry 0" in str(exc_info.value)

    def test_missing_required_field(self, tmp_path):
        entry = _entry()
        del entry["commit"]
        with pytest.raises(RegistryError, match="commit"):
            load_registry(_write(tmp_path, _doc(entry)))

    def test_duplicate_ids(self, tmp_path):
        with pytest.raises(RegistryError, match="duplicate"):
            load_registry(_write(tmp_path, _doc(_entry(), _entry())))

    def test_entry_that_is_not_an_object(self, tmp_path):
        with pytest.raises(RegistryError, match="entry 0"):
            load_registry(_write(tmp_path, _doc("nope")))

    def test_invalid_json_and_missing_file_raise_registry_error(self, tmp_path):
        bad = tmp_path / "bad.json"
        bad.write_text("{not json", encoding="utf-8")
        with pytest.raises(RegistryError, match="bad.json"):
            load_registry(bad)
        with pytest.raises(RegistryError, match="gone.json"):
            load_registry(tmp_path / "gone.json")


class TestPinnedCommit:
    @pytest.mark.parametrize(
        "url",
        [
            "https://github.com/senigami/studio-tts-fixture.git",
            "https://github.com/senigami/studio-tts-fixture",
            "https://github.com/senigami/studio-tts-fixture/",
            "https://GitHub.com/Senigami/Studio-TTS-Fixture.git",
        ],
    )
    def test_official_repo_in_any_spelling_resolves_to_its_commit(self, url):
        assert pinned_commit_for(url, path=FIXTURE) == SHA

    @pytest.mark.parametrize(
        "url",
        [
            "https://github.com/some-community-dev/tts-random.git",
            "https://github.com/senigami/studio-tts-other.git",
            "",
            "not a url",
        ],
    )
    def test_anything_else_has_no_pin(self, url):
        assert pinned_commit_for(url, path=FIXTURE) is None

    def test_an_unreadable_registry_means_no_pin_rather_than_an_error(self, tmp_path):
        assert pinned_commit_for("https://github.com/senigami/studio-tts-fixture.git", path=tmp_path / "gone.json") is None


class TestRoutes:
    def test_browse_route_serves_the_registry_file(self, client):
        with patch.object(registry, "REGISTRY_PATH", FIXTURE):
            response = client.get("/api/engines/registry")
        assert response.status_code == 200
        (entry,) = response.json()
        assert entry["id"] == "tts_fixture"
        assert entry["repo_url"].endswith("studio-tts-fixture.git")

    def test_browse_route_reports_a_broken_registry_without_detail(self, client, tmp_path):
        broken = _write(tmp_path, _doc(_entry(commit="main")))
        with patch.object(registry, "REGISTRY_PATH", broken):
            response = client.get("/api/engines/registry")
        assert response.status_code == 500
        assert response.json() == {"status": "error", "message": "Plugin registry is unavailable"}

    def test_install_of_an_official_repo_is_pinned_to_its_commit(self, client):
        bridge = MagicMock()
        bridge.preview_github_plugin.return_value = {"ok": True, "staging_token": "t", "commit": SHA}
        with patch.object(registry, "REGISTRY_PATH", FIXTURE), patch(
            "app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge
        ):
            response = client.post(
                "/api/engines/preview_github",
                json={"git_url": "https://github.com/senigami/studio-tts-fixture.git"},
            )
        assert response.status_code == 200
        assert response.json()["official"] is True
        bridge.preview_github_plugin.assert_called_once_with(
            "https://github.com/senigami/studio-tts-fixture.git", commit=SHA
        )

    def test_official_needs_the_server_to_confirm_the_pinned_commit(self, client):
        bridge = MagicMock()
        bridge.preview_github_plugin.return_value = {"ok": True, "staging_token": "t"}
        with patch.object(registry, "REGISTRY_PATH", FIXTURE), patch(
            "app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge
        ):
            response = client.post(
                "/api/engines/preview_github",
                json={"git_url": "https://github.com/senigami/studio-tts-fixture.git"},
            )
        assert response.json()["official"] is False

    def test_install_of_a_community_repo_is_not_pinned(self, client):
        bridge = MagicMock()
        bridge.preview_github_plugin.return_value = {"ok": True, "staging_token": "t"}
        with patch.object(registry, "REGISTRY_PATH", FIXTURE), patch(
            "app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge
        ):
            response = client.post("/api/engines/preview_github", json={"git_url": "https://github.com/someone/else.git"})
        assert response.json()["official"] is False
        bridge.preview_github_plugin.assert_called_once_with("https://github.com/someone/else.git")


@pytest.fixture
def logo_dir(tmp_path):
    folder = tmp_path / "logos"
    folder.mkdir()
    (folder / "mark.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg"/>', encoding="utf-8")
    (folder / "mark.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (folder / "notes.txt").write_text("not an image", encoding="utf-8")
    (folder / "big.svg").write_bytes(b" " * (registry.LOGO_MAX_BYTES + 1))
    (tmp_path / "outside.svg").write_text("<svg/>", encoding="utf-8")
    (folder / "link.svg").symlink_to(tmp_path / "outside.svg")
    with patch.object(registry, "LOGO_DIR", folder):
        yield folder


class TestRegistryLogo:
    @pytest.mark.parametrize("name", ["mark.svg", "mark.png"])
    def test_a_shipped_image_is_kept(self, tmp_path, logo_dir, name):
        (entry,) = load_registry(_write(tmp_path, _doc(_entry(logo=name))))
        assert entry["logo"] == name
        assert registry.registry_logo_file(name) == (logo_dir / name).resolve()

    @pytest.mark.parametrize(
        "value",
        [
            "../outside.svg",
            "..\\outside.svg",
            "sub/mark.svg",
            "/etc/passwd",
            "link.svg",
            "missing.svg",
            "notes.txt",
            "mark.svg.txt",
            "MARK.SVG",
            "big.svg",
            "",
            7,
            {"svg": "mark.svg"},
        ],
    )
    def test_a_bad_logo_is_dropped_and_the_entry_stays(self, tmp_path, logo_dir, value):
        (entry,) = load_registry(_write(tmp_path, _doc(_entry(logo=value))))
        assert entry["id"] == "tts_fixture"
        assert "logo" not in entry

    def test_every_logo_in_the_shipped_registry_is_a_shipped_file(self):
        document = json.loads(registry.REGISTRY_PATH.read_text(encoding="utf-8"))
        named = {e["id"]: e["logo"] for e in document["plugins"] if "logo" in e}
        kept = {e["id"]: e.get("logo") for e in load_registry() if e["id"] in named}
        assert named and kept == named

    def test_shipped_svg_logos_carry_nothing_active(self):
        for path in registry.LOGO_DIR.glob("*.svg"):
            text = path.read_text(encoding="utf-8").lower()
            for banned in ("<script", "foreignobject", "href", "data:", "<image", "<use", "@import", "javascript:"):
                assert banned not in text, f"{path.name}: {banned}"
            assert not registry.re.search(r"\son[a-z]+\s*=", text), path.name


class TestLogoRoute:
    def _get(self, client, tmp_path, logo, plugin_id="tts_fixture"):
        path = _write(tmp_path, _doc(_entry(logo=logo)))
        with patch.object(registry, "REGISTRY_PATH", path):
            return client.get(f"/api/engines/registry/{plugin_id}/logo"), client.get("/api/engines/registry").json()

    def test_svg_is_sent_with_locked_down_headers(self, client, tmp_path, logo_dir):
        response, (listed,) = self._get(client, tmp_path, "mark.svg")
        assert response.status_code == 200
        assert response.content == (logo_dir / "mark.svg").read_bytes()
        assert response.headers["content-type"] == "image/svg+xml"
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["content-security-policy"] == "default-src 'none'; style-src 'unsafe-inline'"
        assert listed["logo_url"] == "/api/engines/registry/tts_fixture/logo"

    def test_png_is_sent_as_png(self, client, tmp_path, logo_dir):
        response, _ = self._get(client, tmp_path, "mark.png")
        assert response.status_code == 200
        assert response.headers["content-type"] == "image/png"
        assert response.headers["x-content-type-options"] == "nosniff"

    def test_unknown_plugin_is_404(self, client, tmp_path, logo_dir):
        response, _ = self._get(client, tmp_path, "mark.svg", plugin_id="tts_nobody")
        assert response.status_code == 404

    @pytest.mark.parametrize("logo", ["../outside.svg", "link.svg", "missing.svg"])
    def test_an_entry_whose_logo_was_dropped_is_404_and_lists_no_address(self, client, tmp_path, logo_dir, logo):
        response, (listed,) = self._get(client, tmp_path, logo)
        assert response.status_code == 404
        assert "logo_url" not in listed

    def test_an_entry_without_a_logo_is_404(self, client, tmp_path, logo_dir):
        path = _write(tmp_path, _doc(_entry()))
        with patch.object(registry, "REGISTRY_PATH", path):
            assert client.get("/api/engines/registry/tts_fixture/logo").status_code == 404


class TestPlatforms:
    """An entry may say which systems it works on; absent means all of them (#805)."""

    def test_an_entry_without_platforms_works_everywhere(self):
        entry = _entry()
        for system in ("darwin", "win32", "linux"):
            assert registry.entries_for_this_system([entry], sys_platform=system) == [entry]

    @pytest.mark.parametrize(
        ("system", "shown"),
        [("darwin", True), ("win32", False), ("linux", False), ("freebsd14", False)],
    )
    def test_a_mac_only_entry_is_kept_only_on_a_mac(self, system, shown):
        entry = _entry(platforms=["macos"])
        assert registry.entries_for_this_system([entry], sys_platform=system) == ([entry] if shown else [])

    def test_an_entry_may_name_several_systems(self):
        entry = _entry(platforms=["windows", "linux"])
        assert registry.entries_for_this_system([entry], sys_platform="linux") == [entry]
        assert registry.entries_for_this_system([entry], sys_platform="win32") == [entry]
        assert registry.entries_for_this_system([entry], sys_platform="darwin") == []

    def test_valid_platforms_load(self, tmp_path):
        (entry,) = load_registry(_write(tmp_path, _doc(_entry(platforms=["macos", "linux"]))))
        assert entry["platforms"] == ["macos", "linux"]

    @pytest.mark.parametrize("value", ["macos", [], ["macOS"], ["darwin"], ["macos", 3], ["macos", "macos"], None])
    def test_bad_platforms_make_the_registry_invalid(self, tmp_path, value):
        with pytest.raises(RegistryError, match=r"entry 0 \(tts_fixture\): platforms"):
            load_registry(_write(tmp_path, _doc(_entry(platforms=value))))

    def test_the_browse_route_hides_an_entry_this_server_cannot_run(self, client, tmp_path):
        path = _write(
            tmp_path,
            _doc(_entry(), _entry(id="tts_maconly", platforms=["macos"]), _entry(id="tts_winonly", platforms=["windows"])),
        )
        with patch.object(registry, "REGISTRY_PATH", path), patch.object(registry.sys, "platform", "win32"):
            listed = [e["id"] for e in client.get("/api/engines/registry").json()]
        assert listed == ["tts_fixture", "tts_winonly"]

    def test_a_hidden_official_repo_keeps_its_pin(self, tmp_path):
        path = _write(tmp_path, _doc(_entry(platforms=["macos"])))
        with patch.object(registry.sys, "platform", "win32"):
            assert pinned_commit_for("https://github.com/senigami/studio-tts-fixture", path) == SHA
