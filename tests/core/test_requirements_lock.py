"""requirements.lock pins (#323 PK9) and the launchers that install with them.

Two contracts:

* Each lock pins every package its requirements.txt names, at a version the
  requirement allows, in a form pip accepts as a constraint.
* run.sh and run.ps1 install each requirements file with ``-c`` and its lock,
  and a change to the lock alone reinstalls. The launcher functions run for
  real against a throwaway environment; only the pip boundary is a stub that
  records its arguments (R2).
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

REPO_ROOT = Path(__file__).resolve().parents[2]

LOCKS = {
    "app": (REPO_ROOT / "requirements.txt", REPO_ROOT / "requirements.lock"),
    "xtts": (
        REPO_ROOT / "tts_engines/tts_xtts/requirements.txt",
        REPO_ROOT / "tts_engines/tts_xtts/requirements.lock",
    ),
}


def _requirement_lines(path: Path) -> list[str]:
    lines = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if line:
            lines.append(line)
    return lines


def _lock_pins(path: Path) -> dict[str, list[Requirement]]:
    pins: dict[str, list[Requirement]] = {}
    for line in _requirement_lines(path):
        req = Requirement(line)
        pins.setdefault(canonicalize_name(req.name), []).append(req)
    return pins


@pytest.mark.parametrize("which", sorted(LOCKS))
def test_lock_pins_every_requirement_at_an_allowed_version(which: str) -> None:
    requirements_file, lock_file = LOCKS[which]
    pins = _lock_pins(lock_file)
    for line in _requirement_lines(requirements_file):
        req = Requirement(line)
        name = canonicalize_name(req.name)
        assert name in pins, f"{lock_file.name} has no pin for {req.name}; run scripts/lock_requirements.sh"
        for pin in pins[name]:
            spec = list(pin.specifier)
            assert len(spec) == 1 and spec[0].operator == "==", f"{pin} is not an exact pin"
            assert req.specifier.contains(spec[0].version, prereleases=True), (
                f"{lock_file.name} pins {pin} but {requirements_file.name} asks for {req}; "
                "run scripts/lock_requirements.sh"
            )


@pytest.mark.parametrize("which", sorted(LOCKS))
def test_lock_lines_are_valid_pip_constraints(which: str) -> None:
    # pip refuses a constraint that carries extras, and a constraint must pin.
    for pins in _lock_pins(LOCKS[which][1]).values():
        for pin in pins:
            assert not pin.extras, f"{pin}: constraints cannot have extras"
            assert str(pin.specifier).startswith("=="), f"{pin} is not an exact pin"


def test_xtts_lock_leaves_the_cuda_runtime_to_the_torch_index() -> None:
    # The CUDA wheels torch needs differ per PyTorch index (cpu, cu128, PyPI);
    # pinning the PyPI set would make a CUDA install unresolvable.
    names = _lock_pins(LOCKS["xtts"][1])
    leaked = sorted(n for n in names if n.startswith(("nvidia-", "cuda-")) or n == "triton")
    assert leaked == []


# ---------------------------------------------------------------------------
# Launchers
# ---------------------------------------------------------------------------

# A stand-in for the env's python: records `-m pip install ...` and succeeds.
_PIP_STUB = """#!/bin/sh
echo "$@" >> "$PIP_LOG"
exit 0
"""


def _fixture_requirements(tmp_path: Path) -> tuple[Path, Path]:
    src = tmp_path / "src"
    src.mkdir()
    req = src / "requirements.txt"
    lock = src / "requirements.lock"
    req.write_text("fastapi\n", encoding="utf-8")
    lock.write_text("fastapi==1.0.0\n", encoding="utf-8")
    return req, lock


def _installs(log: Path) -> list[str]:
    if not log.exists():
        return []
    return [line for line in log.read_text(encoding="utf-8").splitlines() if " -r " in f" {line} "]


def _bash_functions(names: list[str]) -> str:
    text = (REPO_ROOT / "run.sh").read_text(encoding="utf-8")
    parts = []
    for name in names:
        match = re.search(rf"^{re.escape(name)}\(\) \{{\n.*?^\}}\n", text, re.S | re.M)
        assert match, f"run.sh has no {name}()"
        parts.append(match.group(0))
    return "\n".join(parts)


def _run_sh_sync(tmp_path: Path, req: Path, log: Path, extra_pip_args: str = "") -> None:
    env_dir = tmp_path / "env"
    python = env_dir / "bin" / "python"
    if not python.exists():
        python.parent.mkdir(parents=True)
        python.write_text(_PIP_STUB, encoding="utf-8")
        python.chmod(0o755)
    script = "\n".join(
        [
            "set -euo pipefail",
            _bash_functions(["log", "requirements_stamp", "sync_python_requirements"]),
            f'sync_python_requirements "{env_dir}" "{req}" "test" "{extra_pip_args}"',
        ]
    )
    subprocess.run(
        ["bash", "-c", script],
        check=True,
        capture_output=True,
        stdin=subprocess.DEVNULL,
        timeout=60,
        env={**os.environ, "PIP_LOG": str(log), "PYTHON_BIN": "/bin/false"},
    )


def test_run_sh_installs_with_the_lock_as_constraints(tmp_path: Path) -> None:
    req, lock = _fixture_requirements(tmp_path)
    log = tmp_path / "pip.log"

    _run_sh_sync(tmp_path, req, log)

    assert _installs(log) == [f"-m pip install -c {lock} -r {req}"]


def test_run_sh_reinstalls_when_only_the_lock_changes(tmp_path: Path) -> None:
    req, lock = _fixture_requirements(tmp_path)
    log = tmp_path / "pip.log"

    _run_sh_sync(tmp_path, req, log)
    _run_sh_sync(tmp_path, req, log)
    assert len(_installs(log)) == 1, "an unchanged requirements file and lock must not reinstall"

    lock.write_text("fastapi==1.0.1\n", encoding="utf-8")
    _run_sh_sync(tmp_path, req, log)
    assert len(_installs(log)) == 2


def test_run_sh_puts_the_torch_index_and_the_lock_on_one_install(tmp_path: Path) -> None:
    # The XTTS call passes the PyTorch index as extra pip args; the lock still applies.
    req, lock = _fixture_requirements(tmp_path)
    log = tmp_path / "pip.log"

    _run_sh_sync(tmp_path, req, log, "--extra-index-url https://download.pytorch.org/whl/cpu")

    assert _installs(log) == [
        f"-m pip install --extra-index-url https://download.pytorch.org/whl/cpu -c {lock} -r {req}"
    ]


def test_run_sh_without_a_lock_installs_unpinned_and_stamps_the_requirements(tmp_path: Path) -> None:
    req, lock = _fixture_requirements(tmp_path)
    lock.unlink()
    log = tmp_path / "pip.log"

    _run_sh_sync(tmp_path, req, log)

    assert _installs(log) == [f"-m pip install -r {req}"]
    assert (tmp_path / "env" / ".requirements.stamp").read_text(encoding="utf-8") == req.read_text(encoding="utf-8")


_PWSH = shutil.which("pwsh")
# PowerShell runs in CI (GitHub's runners ship pwsh) and on request locally:
# a local pwsh can stall for minutes on a cold start under machine load, which
# would trip the suite's per-test timeout for reasons unrelated to run.ps1.
_RUN_PWSH = bool(os.environ.get("CI") or os.environ.get("STUDIO_TEST_PWSH"))


def _run_ps1_three_syncs(tmp_path: Path, req: Path, lock: Path, log: Path) -> list[list[str]]:
    """Sync, sync again unchanged, then change only the lock and sync.

    One PowerShell process runs all three (its cold start is slow) and the pip
    log is read after each step. Returns the install lines seen after each sync.
    """
    # The env dir is passed relative to PowerShell's location while the process
    # directory is elsewhere, as with a relative XTTS_ENV_DIR.
    env_dir = tmp_path / "psenv"
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    scripts = env_dir / "Scripts"
    scripts.mkdir(parents=True)
    for exe in ("python.exe", "pip.exe"):
        stub = scripts / exe
        stub.write_text(_PIP_STUB, encoding="utf-8")
        stub.chmod(0o755)
    marks = [tmp_path / f"after{i}.log" for i in range(3)]
    # Load only the functions this needs from run.ps1 (the script itself would
    # start provisioning on load), then call the real Sync-PythonRequirements.
    command = f"""
$ErrorActionPreference = 'Stop'
$ast = [System.Management.Automation.Language.Parser]::ParseFile('{REPO_ROOT / "run.ps1"}', [ref]$null, [ref]$null)
$wanted = 'Write-Step','Fail','Get-FullPath','Get-RequirementsStamp','Test-RequirementsStamp','Sync-PythonRequirements'
foreach ($fn in $ast.FindAll({{ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }}, $true)) {{
    if ($wanted -contains $fn.Name) {{ . ([ScriptBlock]::Create($fn.Extent.Text)) }}
}}
Set-Location '{tmp_path}'
function Snapshot($Path) {{
    if (Test-Path '{log}') {{ Copy-Item '{log}' $Path }} else {{ New-Item -ItemType File $Path | Out-Null }}
}}
Sync-PythonRequirements $null 'psenv' '{req}' 'test'
Snapshot '{marks[0]}'
Sync-PythonRequirements $null 'psenv' '{req}' 'test'
Snapshot '{marks[1]}'
[System.IO.File]::WriteAllText('{lock}', "fastapi==1.0.1`n")
Sync-PythonRequirements $null 'psenv' '{req}' 'test'
Snapshot '{marks[2]}'
"""
    script = tmp_path / "sync.ps1"
    script.write_text(command, encoding="utf-8")
    subprocess.run(
        [_PWSH, "-NoProfile", "-NonInteractive", "-File", str(script)],
        check=True,
        capture_output=True,
        stdin=subprocess.DEVNULL,
        cwd=elsewhere,
        timeout=50,
        env={**os.environ, "PIP_LOG": str(log)},
    )
    return [_installs(mark) for mark in marks]


@pytest.mark.timeout(60)
@pytest.mark.skipif(_PWSH is None, reason="PowerShell (pwsh) is not installed")
@pytest.mark.skipif(not _RUN_PWSH, reason="set STUDIO_TEST_PWSH=1 to run the PowerShell launcher test locally (always runs in CI)")
def test_run_ps1_installs_with_the_lock_and_reinstalls_on_a_lock_change(tmp_path: Path) -> None:
    req, lock = _fixture_requirements(tmp_path)
    log = tmp_path / "pip.log"

    first, unchanged, lock_changed = _run_ps1_three_syncs(tmp_path, req, lock, log)

    assert first == [f"-m pip install -c {lock} -r {req}"]
    assert len(unchanged) == 1, "an unchanged requirements file and lock must not reinstall"
    assert len(lock_changed) == 2
    assert (tmp_path / "psenv" / ".requirements.stamp").is_file()
    assert not (tmp_path / "elsewhere" / "psenv").exists()
