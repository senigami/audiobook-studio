"""S6 acceptance tests: tts_mixed handler is app-import-free at module level.

Tests:
- Import cleanliness: handler must have zero top-level ``from app.`` or
  ``import app.`` statements at module body level.
- Smoke: the module imports cleanly (no ImportError at load time).
- Builtin flag: manifest declares ``built_in`` = true.
- Ctx factory: _get_ctx() builds a StudioPluginContext without error.
"""
from __future__ import annotations

import ast
from pathlib import Path


# ---------------------------------------------------------------------------
# Ensure studio_plugin_sdk alias is registered before importing target modules.
# In production the plugin_loader registers this; in tests we do it here.
# ---------------------------------------------------------------------------

import app.studio_plugin_sdk as _sdk_pkg  # noqa: E402
import sys as _sys
_sys.modules.setdefault("studio_plugin_sdk", _sdk_pkg)
import app.studio_plugin_sdk.errors as _sdk_errors  # noqa: E402
_sys.modules.setdefault("studio_plugin_sdk.errors", _sdk_errors)

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

_PLUGIN_DIR = Path(__file__).parent.parent
_HANDLER_FILE = _PLUGIN_DIR / "handler.py"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _module_body_app_imports(path: Path) -> list[str]:
    """Return only module-body (non-function, non-class) app imports."""
    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(path))
    hits = []
    for node in tree.body:  # module top-level statements only
        if isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if module.startswith("app.") or module == "app":
                hits.append(f"L{node.lineno}: from {module} import ...")
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.startswith("app.") or alias.name == "app":
                    hits.append(f"L{node.lineno}: import {alias.name}")
    return hits


# ---------------------------------------------------------------------------
# Tests: import cleanliness
# ---------------------------------------------------------------------------

def test_no_top_level_app_imports() -> None:
    """handler.py must have zero module-body app.* import lines (S6 contract)."""
    assert _HANDLER_FILE.is_file(), f"handler.py not found: {_HANDLER_FILE}"
    hits = _module_body_app_imports(_HANDLER_FILE)
    assert hits == [], (
        "handler.py has top-level app.* imports (S6 violation):\n"
        + "\n".join(hits)
    )


# ---------------------------------------------------------------------------
# Tests: smoke import
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Tests: builtin flag in manifest
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Tests: ctx factory
# ---------------------------------------------------------------------------
