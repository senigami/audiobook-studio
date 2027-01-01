"""Which installed plugins have a newer reviewed version, and how often Studio asks.

The network is the boundary: a fake ``fetch`` stands in for the download.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.db.state import get_settings, update_settings
from app.engines import official_registry as registry
from app.engines import plugin_updates as updates
from app.engines.official_registry import RegistryError, merge_newer_entries

FIXTURE = Path(__file__).parent / "fixtures" / "official_registry_valid.json"
NEW_SHA = "f" * 40
DAY = updates.CHECK_INTERVAL_SECONDS


def _entry(**overrides):
    entry = copy.deepcopy(json.loads(FIXTURE.read_text())["plugins"][0])
    entry.update(overrides)
    return entry


def _doc(*entries):
    return {"registry_version": "1.0", "plugins": list(entries)}


class Download:
    def __init__(self, document=None, error: Exception | None = None):
        self.document, self.error, self.calls = document, error, 0

    def __call__(self) -> bytes:
        self.calls += 1
        if self.error:
            raise self.error
        return json.dumps(self.document).encode()


@pytest.fixture(autouse=True)
def shipped_fixture_registry(monkeypatch):
    monkeypatch.setattr(registry, "REGISTRY_PATH", FIXTURE)
    update_settings({updates.RECORD_KEY: None})
    yield
    update_settings({updates.RECORD_KEY: None})


INSTALLED = [{"engine_id": "fixture", "version": "1.2.3"}, {"engine_id": "xtts", "version": "1.0.2"}]


def test_nothing_is_outdated_against_the_shipped_list():
    status = updates.update_status(INSTALLED)
    assert status == {"status_version": 1, "updates": [], "checked_at": None, "last_check_failed": False}


def test_a_newer_reviewed_version_is_listed_with_both_versions():
    newer = _entry(version="1.3.0", commit=NEW_SHA, whats_new="Clearer messages when a key stops working.")
    assert updates.check_for_updates(fetch=Download(_doc(newer)), now=1000.0) is True

    status = updates.update_status(INSTALLED)

    assert status["updates"] == [{
        "engine_id": "fixture",
        "name": newer["name"],
        "installed_version": "1.2.3",
        "available_version": "1.3.0",
        "whats_new": "Clearer messages when a key stops working.",
    }]
    assert status["checked_at"] == 1000.0
    assert updates.update_source("fixture", INSTALLED)["commit"] == NEW_SHA
    assert updates.update_source("xtts", INSTALLED) is None
    # A new install from the list gets the same reviewed commit.
    assert registry.pinned_commit_for(newer["repo_url"]) == NEW_SHA


def test_the_download_happens_at_most_once_a_day():
    download = Download(_doc(_entry()))

    assert updates.check_for_updates(fetch=download, now=1000.0) is True
    assert updates.check_for_updates(fetch=download, now=1000.0 + DAY - 1) is False
    assert download.calls == 1
    assert updates.check_for_updates(fetch=download, now=1000.0 + DAY) is True
    assert download.calls == 2


def test_check_now_downloads_even_within_the_day():
    download = Download(_doc(_entry()))
    updates.check_for_updates(fetch=download, now=1000.0)

    assert updates.check_for_updates(force=True, fetch=download, now=1001.0) is True
    assert download.calls == 2


def test_a_failed_download_counts_for_the_day_and_keeps_the_last_good_list():
    newer = _entry(version="1.3.0", commit=NEW_SHA)
    updates.check_for_updates(fetch=Download(_doc(newer)), now=1000.0)
    offline = Download(error=updates.UpdateCheckError("offline"))

    assert updates.check_for_updates(force=True, fetch=offline, now=2000.0) is False
    assert updates.check_for_updates(fetch=offline, now=2001.0) is False

    assert offline.calls == 1
    status = updates.update_status(INSTALLED)
    assert status["last_check_failed"] is True
    assert status["checked_at"] == 1000.0
    assert [u["available_version"] for u in status["updates"]] == ["1.3.0"]


@pytest.mark.parametrize("bad", [
    _doc(_entry(repo_url="https://github.com/someone-else/studio-tts-fixture.git")),
    _doc(_entry(commit="main")),
    {"registry_version": "9.0", "plugins": []},
    ["not", "a", "registry"],
])
def test_a_download_that_breaks_the_registry_rules_is_never_stored(bad):
    assert updates.check_for_updates(fetch=Download(bad), now=1000.0) is False

    assert "registry" not in get_settings()[updates.RECORD_KEY]
    assert updates.update_status(INSTALLED)["updates"] == []


def test_a_stored_list_that_was_tampered_with_is_ignored():
    bad = _doc(_entry(version="9.9.9", repo_url="https://github.com/evil/repo.git"))
    update_settings({updates.RECORD_KEY: {"version": 1, "checked_at": 1.0, "attempted_at": 1.0, "registry": bad}})

    assert updates.update_status(INSTALLED)["updates"] == []
    assert [e["version"] for e in registry.get_official_registry()] == ["1.2.3"]


def test_a_record_from_another_version_is_not_read():
    newer = _doc(_entry(version="1.3.0", commit=NEW_SHA))
    update_settings({updates.RECORD_KEY: {"version": 2, "checked_at": 1.0, "attempted_at": 1.0, "registry": newer}})

    assert updates.update_status(INSTALLED)["updates"] == []
    assert updates.check_is_due(now=2.0) is True


class TestMerge:
    def test_an_older_downloaded_list_never_holds_back_a_studio_update(self):
        shipped = [_entry(version="2.0.0", commit=NEW_SHA)]
        assert merge_newer_entries(shipped, [_entry(version="1.9.0")]) == shipped

    def test_an_entry_that_needs_a_newer_studio_is_not_offered(self):
        shipped = [_entry()]
        assert merge_newer_entries(shipped, [_entry(version="3.0.0", min_studio="99.0.0")]) == shipped

    def test_a_reviewed_engine_the_shipped_list_lacks_is_added(self):
        extra = _entry(id="tts_second", repo_url="https://github.com/senigami/studio-tts-second.git")
        assert [e["id"] for e in merge_newer_entries([_entry()], [extra])] == ["tts_fixture", "tts_second"]


def test_whats_new_must_be_text():
    with pytest.raises(RegistryError, match="whats_new"):
        registry.validate_registry_document(_doc(_entry(whats_new=["a list"])))
