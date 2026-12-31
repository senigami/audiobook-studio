"""Host hardware classification for the Engines page notice (#365).

Importing this module has no side effects; detection runs only when called.
The backend reports a notice code; the UI never inspects engine ids.
"""
from __future__ import annotations

import platform
import subprocess
from typing import Optional, TypedDict

NOTICE_INTEL_MAC = "intel_mac"
NOTICE_NO_GPU = "no_gpu"


class HardwareInfo(TypedDict):
    system: str
    machine: str
    has_nvidia_gpu: bool
    notice: Optional[str]


def _has_nvidia_gpu() -> bool:
    try:
        result = subprocess.run(["nvidia-smi"], capture_output=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return False
    return result.returncode == 0


def detect_hardware() -> HardwareInfo:
    """Classify the host. Mirrors the torch backend choice in run.sh."""
    system = platform.system()
    machine = platform.machine().lower()
    has_nvidia = _has_nvidia_gpu()
    notice: Optional[str] = None
    if system == "Darwin":
        if machine != "arm64":
            notice = NOTICE_INTEL_MAC
    elif not has_nvidia:
        notice = NOTICE_NO_GPU
    return {"system": system, "machine": machine, "has_nvidia_gpu": has_nvidia, "notice": notice}
