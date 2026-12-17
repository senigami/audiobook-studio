"""The plugin can be lifted into its own repo, so no file in it may reach into the host.

Every .py in the folder (adapter, handlers, tests and conftest included) is
checked at every scope, including string-built imports.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
FILES = sorted(p for p in ROOT.rglob("*.py") if "__pycache__" not in p.parts)


def app_imports(source: str) -> list[str]:
    hits: list[str] = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if node.level == 0 and (module == "app" or module.startswith("app.")):
                hits.append(f"L{node.lineno}: from {module} import ...")
        elif isinstance(node, ast.Import):
            hits.extend(f"L{node.lineno}: import {a.name}" for a in node.names if a.name == "app" or a.name.startswith("app."))
        elif isinstance(node, ast.Call) and node.args and isinstance(node.args[0], ast.Constant):
            func = node.func
            name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")
            target = node.args[0].value
            if name in {"import_module", "__import__"} and isinstance(target, str) and (target == "app" or target.startswith("app.")):
                hits.append(f"L{node.lineno}: {name}({target!r})")
    return hits


def test_the_gate_sees_every_import_shape():
    source = (
        "import app.db\n"
        "from app.engines import x\n"
        "def f():\n    from app import y\n"
        "importlib.import_module('app.core')\n"
        "from studio_plugin_sdk import ok\nfrom .local import fine\n"
    )
    assert len(app_imports(source)) == 4


def test_files_were_found():
    names = {p.relative_to(ROOT).as_posix() for p in FILES}
    assert {
        "interface.py",
        "plugin/core/implementation.py",
        "plugin/server/engine.py",
        "plugin/studio/app_adapter.py",
        "plugin/studio/bake.py",
        "plugin/studio/handler.py",
        "plugin/studio/segments.py",
    } <= names


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.relative_to(ROOT).as_posix())
def test_no_file_imports_the_host(path: Path):
    assert app_imports(path.read_text(encoding="utf-8")) == []
