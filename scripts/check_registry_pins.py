#!/usr/bin/env python3
"""Check each official registry pin against the manifest its repository holds at that commit.

For every entry in ``app/engines/official_registry.json`` this reads
``manifest.json`` from the engine's GitHub repository at the pinned commit and
fails when any of these disagree with the entry:

  * the commit exists, carries a manifest, and is on the default branch
  * ``tts_<engine_id>`` equals the entry's ``id``
  * ``version`` equals the entry's ``version``
  * ``distribution.git_url`` names the entry's ``repo_url``
  * ``distribution.official`` is true

Needs network access to raw.githubusercontent.com and api.github.com. The
repositories are public; GITHUB_TOKEN, when set, only raises the API rate limit. Runs in the bare requirements env without importing ``app``.

Exit codes: 0 when every pin agrees, 1 otherwise (one line per mismatch).
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable

_REPO_ROOT = Path(__file__).resolve().parent.parent
_REGISTRY_MODULE = _REPO_ROOT / "app" / "engines" / "official_registry.py"
_DEFAULT_REGISTRY = _REPO_ROOT / "app" / "engines" / "official_registry.json"

Fetcher = Callable[[str, str, str], "dict[str, Any] | None"]
OnBranch = Callable[[str, str, str], bool]


def _load_engine_ids_standalone() -> None:
    """Make ``app.engines.engine_ids`` importable without importing the app.

    ``app.engines`` pulls in the whole engine stack; this CI guard runs with
    only the standard library, and engine_ids is stdlib-only by design.
    """
    import types

    if "app.engines.engine_ids" in sys.modules:
        return
    for name in ("app", "app.engines", "app.utils"):
        if name not in sys.modules:
            pkg = types.ModuleType(name)
            pkg.__path__ = []  # marks it as a package so the submodule import resolves
            sys.modules[name] = pkg
    spec = importlib.util.spec_from_file_location(
        "app.engines.engine_ids", _REPO_ROOT / "app" / "engines" / "engine_ids.py"
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    # The registry's path guard, also stdlib-only.
    spec = importlib.util.spec_from_file_location(
        "app.utils.pathing", _REPO_ROOT / "app" / "utils" / "pathing.py"
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)


def _registry_module():
    _load_engine_ids_standalone()
    spec = importlib.util.spec_from_file_location("_official_registry_pins", _REGISTRY_MODULE)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _get_json(url: str, *, headers: dict[str, str] | None = None, attempts: int = 3, opener=urllib.request.urlopen, sleep=time.sleep) -> Any:
    """GET ``url`` as JSON, or None on 404.

    Rate limits, server errors and dropped connections are retried, so a GitHub
    hiccup does not fail CI for an unrelated change.
    """
    request = urllib.request.Request(url, headers=headers or {})
    for attempt in range(1, attempts + 1):
        try:
            with opener(request, timeout=20) as response:  # noqa: S310 (fixed https hosts)
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return None
            if attempt == attempts or not (exc.code == 429 or exc.code >= 500):
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == attempts:
                raise
        sleep(2 * attempt)
    return None


def fetch_manifest(owner: str, repo: str, commit: str, **kwargs: Any) -> dict[str, Any] | None:
    """Return manifest.json at owner/repo@commit, or None when GitHub has no such file."""
    return _get_json(f"https://raw.githubusercontent.com/{owner}/{repo}/{commit}/manifest.json", **kwargs)


def pin_on_default_branch(owner: str, repo: str, commit: str, **kwargs: Any) -> bool:
    """True when ``commit`` is on the repo's default branch.

    raw.githubusercontent.com also serves commits that only live on a pull
    request or a deleted branch, which the installer's clone never fetches.
    """
    token = os.environ.get("GITHUB_TOKEN")
    headers = {"Accept": "application/vnd.github+json", **({"Authorization": f"Bearer {token}"} if token else {})}
    info = _get_json(f"https://api.github.com/repos/{owner}/{repo}", headers=headers, **kwargs)
    if not info or not info.get("default_branch"):
        return False
    compare = _get_json(
        f"https://api.github.com/repos/{owner}/{repo}/compare/{info['default_branch']}...{commit}", headers=headers, **kwargs
    )
    return bool(compare) and compare.get("status") in {"identical", "behind"}


def check_entry(entry: dict[str, Any], fetch: Fetcher, repo_identity: Callable[[str], Any], on_branch: OnBranch = pin_on_default_branch) -> list[str]:
    """Return one message per disagreement between a registry entry and its pinned manifest."""
    entry_id = entry["id"]
    identity = repo_identity(entry["repo_url"])
    if identity is None:
        return [f"{entry_id}: repo_url is not a GitHub repository URL"]
    owner, repo = identity
    manifest = fetch(owner, repo, entry["commit"])
    if manifest is None:
        return [f"{entry_id}: no manifest.json at {owner}/{repo}@{entry['commit']} (missing commit or file)"]

    errors: list[str] = []
    if not on_branch(owner, repo, entry["commit"]):
        errors.append(f"{entry_id}: commit {entry['commit']} is not on {owner}/{repo}'s default branch, so an install cannot fetch it")
    engine_id = manifest.get("engine_id")
    if f"tts_{engine_id}" != entry_id:
        errors.append(f"{entry_id}: engine_id is {engine_id!r}, so it installs as tts_{engine_id}, not {entry_id}")
    if manifest.get("version") != entry["version"]:
        errors.append(f"{entry_id}: version is {manifest.get('version')!r} at the pin, registry says {entry['version']!r}")
    distribution = manifest.get("distribution") if isinstance(manifest.get("distribution"), dict) else {}
    if repo_identity(str(distribution.get("git_url") or "")) != identity:
        errors.append(f"{entry_id}: distribution.git_url is {distribution.get('git_url')!r}, registry says {entry['repo_url']!r}")
    if distribution.get("official") is not True:
        errors.append(f"{entry_id}: distribution.official is {distribution.get('official')!r}, must be true for a registry entry")
    return errors


def check_registry(registry_path: Path, fetch: Fetcher = fetch_manifest, on_branch: OnBranch = pin_on_default_branch) -> list[str]:
    module = _registry_module()
    try:
        entries = module.load_registry(registry_path)
    except module.RegistryError as exc:
        return [f"registry: {exc}"]
    errors: list[str] = []
    for entry in entries:
        errors.extend(check_entry(entry, fetch, module._repo_identity, on_branch))
    return errors


def main(argv: list[str] | None = None, fetch: Fetcher = fetch_manifest, on_branch: OnBranch = pin_on_default_branch) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--registry", type=Path, default=_DEFAULT_REGISTRY)
    args = parser.parse_args(argv)
    errors = check_registry(args.registry, fetch, on_branch)
    for line in errors:
        print(f"FAIL {line}")
    if not errors:
        print("OK   registry pins match their manifests")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
