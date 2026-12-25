"""run.sh install path: where Python 3.11 comes from, npm ci, and a failed XTTS install (#637, #639).

The launcher runs for real in a throwaway copy. Only the machine boundary is
stubbed (python3.11, uv, conda, npm, ffmpeg and the pip inside each env), on a
PATH that holds nothing else, so the decision logic is the real run.sh (R2).
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
RUN_SH = REPO_ROOT / "run.sh"

# Real tools run.sh needs on the restricted PATH.
_REAL_TOOLS = ("bash", "dirname", "cat", "cmp", "rm", "cp", "find", "grep", "uname", "mkdir", "chmod", "head", "sed")

# A stand-in interpreter. `-` is the version probe, `-m venv X` makes X/bin/python
# (a pip stand-in that fails for an env named xtts when FAIL_XTTS is set).
_PYTHON_STUB = """#!/bin/sh
echo "python $*" >> "$STUB_LOG"
if [ "$1" = "-" ]; then exit 0; fi
if [ "$1" = "-m" ] && [ "$2" = "venv" ]; then
  mkdir -p "$3/bin"
  cat > "$3/bin/python" <<'INNER'
#!/bin/sh
echo "envpython $0 $*" >> "$STUB_LOG"
case "$0" in *xtts*) [ -n "${FAIL_XTTS:-}" ] && exit 1;; esac
exit 0
INNER
  chmod +x "$3/bin/python"
  exit 0
fi
exit 0
"""


def _stub(path: Path, body: str) -> None:
    path.write_text("#!/bin/sh\n" + body, encoding="utf-8")
    path.chmod(0o755)


def _bin_dir(tmp_path: Path) -> Path:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for tool in _REAL_TOOLS:
        found = shutil.which(tool)
        assert found, tool
        (bin_dir / tool).symlink_to(found)
    return bin_dir


def _functions(names: list[str]) -> str:
    text = RUN_SH.read_text(encoding="utf-8")
    parts = []
    for name in names:
        match = re.search(rf"^{re.escape(name)}\(\) \{{\n.*?^\}}\n", text, re.S | re.M)
        assert match, f"run.sh has no {name}()"
        parts.append(match.group(0))
    return "\n".join(parts)


def _python_selection_line() -> str:
    match = re.search(r"^PYTHON_BIN=.*$", RUN_SH.read_text(encoding="utf-8"), re.M)
    assert match
    return match.group(0)


def _pick(tmp_path: Path, *, python311: bool, uv: str | None, conda: str | None) -> tuple[str, list[str]]:
    """Run run.sh's real interpreter selection with the given tools on PATH."""
    bin_dir = _bin_dir(tmp_path)
    log = tmp_path / "calls.log"
    boot_env = tmp_path / "boot"
    found = tmp_path / "uvpython"
    _stub(found, "exit 0\n")
    if python311:
        _stub(bin_dir / "python3.11", 'echo "system python3.11" >> "$STUB_LOG"\nexit 0\n')
    if uv == "ok":
        _stub(bin_dir / "uv", f'echo "uv $*" >> "$STUB_LOG"\n[ "$2" = "find" ] && echo "{found}"\nexit 0\n')
    elif uv == "fail":
        _stub(bin_dir / "uv", 'echo "uv $*" >> "$STUB_LOG"\nexit 1\n')
    if conda:
        # "ok": every create works. "classic-only": a create without --solver classic fails.
        create = (
            'mkdir -p "$BOOT/bin"; echo "#!/bin/sh" > "$BOOT/bin/python"; chmod +x "$BOOT/bin/python"; exit 0\n'
        )
        if conda == "classic-only":
            body = 'echo "conda $*" >> "$STUB_LOG"\ncase "$*" in *"--solver classic"*) ;; *) exit 1;; esac\n' + create
        elif conda == "broken":
            body = 'echo "conda $*" >> "$STUB_LOG"\nexit 1\n'
        else:
            body = 'echo "conda $*" >> "$STUB_LOG"\n' + create
        _stub(bin_dir / "conda", body)
    script = "\n".join(
        [
            "set -euo pipefail",
            f'BOOTSTRAP_PYTHON_ENV="{boot_env}"',
            _functions(["log", "die", "pick_python", "bootstrap_uv_python", "bootstrap_conda_python"]),
            _python_selection_line(),
            'printf "%s" "$PYTHON_BIN"',
        ]
    )
    env = {"PATH": str(bin_dir), "STUB_LOG": str(log), "BOOT": str(boot_env), "HOME": str(tmp_path)}
    result = subprocess.run(
        [str(bin_dir / "bash"), "-c", script], env=env, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL
    )
    assert result.returncode == 0, result.stderr
    calls = log.read_text(encoding="utf-8").splitlines() if log.exists() else []
    return result.stdout, calls


def test_a_system_python_311_wins_and_nothing_is_installed(tmp_path: Path) -> None:
    out, calls = _pick(tmp_path, python311=True, uv="ok", conda="ok")
    assert out == "python3.11"
    assert not any(c.startswith(("uv ", "conda ")) for c in calls)


def test_without_python_311_uv_installs_it_before_conda(tmp_path: Path) -> None:
    out, calls = _pick(tmp_path, python311=False, uv="ok", conda="ok")
    assert out == str(tmp_path / "uvpython")
    assert calls[0] == "uv python install 3.11"
    assert not any(c.startswith("conda ") for c in calls), "uv worked, conda must not run"


def test_when_uv_fails_conda_creates_the_environment(tmp_path: Path) -> None:
    out, calls = _pick(tmp_path, python311=False, uv="fail", conda="ok")
    assert out == str(tmp_path / "boot" / "bin" / "python")
    assert calls[0] == "uv python install 3.11"
    assert any(c.startswith("conda create -y -p ") for c in calls)


def test_without_uv_conda_is_used(tmp_path: Path) -> None:
    out, calls = _pick(tmp_path, python311=False, uv=None, conda="ok")
    assert out == str(tmp_path / "boot" / "bin" / "python")
    assert all("--solver" not in c for c in calls), "a working conda is not told to use the classic solver"


def test_conda_is_retried_once_with_the_classic_solver(tmp_path: Path) -> None:
    out, calls = _pick(tmp_path, python311=False, uv=None, conda="classic-only")
    assert out == str(tmp_path / "boot" / "bin" / "python")
    creates = [c for c in calls if c.startswith("conda create")]
    assert len(creates) == 2
    assert "--solver classic" not in creates[0]
    assert "--solver classic" in creates[1]


def test_when_every_route_fails_no_interpreter_is_chosen(tmp_path: Path) -> None:
    out, calls = _pick(tmp_path, python311=False, uv="fail", conda="broken")
    assert out == ""
    assert len([c for c in calls if c.startswith("conda create")]) == 2, "one retry, not a loop"


# ---------------------------------------------------------------------------
# The whole launcher, --setup-only, in a throwaway copy
# ---------------------------------------------------------------------------


def _npm_installs(calls: list[str]) -> list[str]:
    return [c for c in calls if c in ("npm ci", "npm install")]


def _run_setup_only(tmp_path: Path, *, with_lock: bool, fail_xtts: bool) -> tuple[subprocess.CompletedProcess, list[str]]:
    root = tmp_path / "app"
    (root / "frontend" / "dist").mkdir(parents=True)
    (root / "frontend" / "dist" / "index.html").write_text("<html></html>", encoding="utf-8")
    (root / "frontend" / "package.json").write_text("{}", encoding="utf-8")
    if with_lock:
        (root / "frontend" / "package-lock.json").write_text("{}", encoding="utf-8")
    (root / "requirements.txt").write_text("fastapi\n", encoding="utf-8")
    (root / "tts_engines" / "tts_xtts").mkdir(parents=True)
    (root / "tts_engines" / "tts_xtts" / "requirements.txt").write_text("torch\n", encoding="utf-8")
    shutil.copy(RUN_SH, root / "run.sh")

    bin_dir = _bin_dir(tmp_path)
    log = tmp_path / "calls.log"
    _stub(bin_dir / "python3.11", _PYTHON_STUB.split("\n", 1)[1])
    _stub(bin_dir / "ffmpeg", "exit 0\n")
    _stub(bin_dir / "npm", 'echo "npm $*" >> "$STUB_LOG"\nmkdir -p node_modules\nexit 0\n')
    env = {
        "PATH": str(bin_dir),
        "HOME": str(tmp_path),
        "STUB_LOG": str(log),
        "XTTS_ENV_DIR": str(tmp_path / "xtts-env"),
        "AUDIOBOOK_STUDIO_INSTALL_DEMO": "0",
    }
    if fail_xtts:
        env["FAIL_XTTS"] = "1"
    result = subprocess.run(
        [str(bin_dir / "bash"), str(root / "run.sh"), "--setup-only"],
        env=env, capture_output=True, text=True, timeout=90, stdin=subprocess.DEVNULL,
    )
    calls = log.read_text(encoding="utf-8").splitlines() if log.exists() else []
    return result, calls


def test_setup_only_uses_npm_ci_when_there_is_a_lock_file(tmp_path: Path) -> None:
    result, calls = _run_setup_only(tmp_path, with_lock=True, fail_xtts=False)
    assert result.returncode == 0, result.stderr
    assert _npm_installs(calls) == ["npm ci"]


def test_setup_only_falls_back_to_npm_install_without_a_lock_file(tmp_path: Path) -> None:
    result, calls = _run_setup_only(tmp_path, with_lock=False, fail_xtts=False)
    assert result.returncode == 0, result.stderr
    assert _npm_installs(calls) == ["npm install"]


def test_setup_only_finishes_when_the_xtts_install_fails(tmp_path: Path) -> None:
    result, calls = _run_setup_only(tmp_path, with_lock=True, fail_xtts=True)
    assert result.returncode == 0, result.stderr
    assert "XTTS could not be installed on this machine" in result.stderr
    assert "XTTS will show as unavailable" in result.stderr
    assert "Setup complete" in result.stderr
    assert any("envpython" in c and "xtts-env" in c for c in calls), "the XTTS install was attempted"
    assert _npm_installs(calls) == ["npm ci"], "the frontend still installed after the XTTS failure"


# ---------------------------------------------------------------------------
# Dev tools stay out of the user install (#639)
# ---------------------------------------------------------------------------

_DEV_TOOLS = {"pytest", "pytest-cov", "ruff", "coverage"}


def _names(path: Path) -> set[str]:
    names = set()
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if line and not line.startswith("-"):
            names.add(re.split(r"[<>=!~\[; ]", line, maxsplit=1)[0].lower())
    return names


def test_runtime_requirements_and_lock_carry_no_dev_tools() -> None:
    assert not _DEV_TOOLS & _names(REPO_ROOT / "requirements.txt")
    assert not _DEV_TOOLS & _names(REPO_ROOT / "requirements.lock")


def test_dev_requirements_add_the_tools_on_top_of_the_runtime_file() -> None:
    dev = REPO_ROOT / "requirements-dev.txt"
    assert "-r requirements.txt" in dev.read_text(encoding="utf-8").splitlines()
    assert {"pytest", "pytest-cov", "ruff"} <= _names(dev)


def test_ci_installs_the_dev_requirements_not_the_runtime_file_alone() -> None:
    ci = (REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    assert not re.search(r"pip install -r requirements\.txt", ci)
    assert "pip install -r requirements-dev.txt" in ci
