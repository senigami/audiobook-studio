from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.engines import system_hardware as hw


def _detect(system, machine, nvidia):
    with patch.object(hw.platform, "system", return_value=system), \
         patch.object(hw.platform, "machine", return_value=machine), \
         patch.object(hw, "_has_nvidia_gpu", return_value=nvidia):
        return hw.detect_hardware()


@pytest.mark.parametrize(
    "system,machine,nvidia,notice",
    [
        ("Darwin", "x86_64", False, "intel_mac"),
        ("Darwin", "arm64", False, None),
        ("Linux", "x86_64", False, "no_gpu"),
        ("Windows", "AMD64", False, "no_gpu"),
        ("Linux", "x86_64", True, None),
        ("Windows", "AMD64", True, None),
    ],
)
def test_notice_by_host(system, machine, nvidia, notice):
    assert _detect(system, machine, nvidia)["notice"] == notice


def test_missing_nvidia_smi_means_no_gpu():
    with patch.object(hw.subprocess, "run", side_effect=FileNotFoundError):
        assert hw._has_nvidia_gpu() is False


def test_endpoint_returns_detection():
    from app.api.web import app
    with patch("app.api.routers.system.detect_hardware",
               return_value={"system": "Darwin", "machine": "x86_64", "has_nvidia_gpu": False, "notice": "intel_mac"}):
        r = TestClient(app).get("/api/system/hardware")
    assert r.status_code == 200
    assert r.json()["notice"] == "intel_mac"
