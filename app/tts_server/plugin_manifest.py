"""Plugin manifest parsing and validation for the TTS Server.

Handles reading ``manifest.json``, validating its required/optional fields
against the loader's version and callable-format contracts, loading optional
JSON side-files (e.g. ``settings_schema.json``), checking a plugin's
``requirements.txt`` against installed packages, and reading the declared
``behavior.max_concurrent_workers`` cap.

Split out of ``app/tts_server/plugin_loader.py`` (matching the precedent set
by ``app/tts_server/plugin_staging.py``): this module owns the manifest
surface, ``plugin_loader.py`` owns instantiation/registry. ``PluginLoadError``
stays defined in ``plugin_loader.py`` and is imported back here.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from app.engines.engine_ids import ENGINE_ID_RE, is_valid_engine_id

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Version fields added in S1.  Current supported values (one set per field).
# A follow-up slice (S8) will flip missing→error once the plugin template
# ships with these fields pre-populated.
# ---------------------------------------------------------------------------
_SUPPORTED_VERSION_FIELDS: dict[str, set[str]] = {
    "contract_version": {"1.0"},
    "settings_schema_version": {"1.0"},
    "event_envelope_version": {"1.0"},
}

# ``sdk_version`` is deliberately NOT in the dict above. It is checked against
# the installed ``studio_plugin_sdk.SDK_VERSION`` instead (issue #200): a
# hardcoded allow-list here is a second source of truth that goes stale the
# moment the package bumps, and a manifest declaring the old value would keep
# loading clean. Keep exactly one rule for this field.

# Regex for callable fields: "module:ClassName" or "package.module:function_name"
_CALLABLE_RE = re.compile(r"^[a-z_][a-z0-9_.]*:[A-Za-z_][A-Za-z0-9_]*$")

# The only manifest contract version this loader accepts.  Every plugin
# manifest must carry ``"studio_tts_manifest": SUPPORTED_MANIFEST_VERSION``.
SUPPORTED_MANIFEST_VERSION = "1.0"


def _load_manifest(*, plugin_dir: Path, folder_name: str) -> dict[str, Any]:
    """Read and parse the plugin's ``manifest.json``.

    Args:
        plugin_dir: Plugin folder path.
        folder_name: Validated folder name.

    Returns:
        dict[str, Any]: Parsed manifest.

    Raises:
        PluginLoadError: If the manifest is missing or not valid JSON.
    """
    manifest_path = plugin_dir / "manifest.json"

    # Containment check: the manifest path must stay inside the plugin folder.
    try:
        manifest_path.resolve().relative_to(plugin_dir.resolve())
    except ValueError as exc:
        raise PluginLoadError(
            f"manifest.json path escapes plugin directory: {manifest_path}"
        ) from exc

    if not manifest_path.is_file():
        raise PluginLoadError(
            f"manifest.json not found in plugin folder: {folder_name}"
        )

    try:
        return json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise PluginLoadError(
            f"manifest.json is not valid JSON: {exc}"
        ) from exc


def _parse_sdk_version(value: str) -> tuple[int, int]:
    """Parse a ``MAJOR.MINOR`` SDK version string into a comparable tuple."""
    major, _, minor = value.partition(".")
    return int(major), int(minor)


def _validate_sdk_version(*, manifest: dict[str, Any], folder_name: str) -> None:
    """Check the manifest's declared ``sdk_version`` against the installed SDK.

    Compatibility is same-major, at-or-below-minor: a plugin written against an
    earlier minor of the same major still loads, a plugin requiring a newer
    minor than this install provides does not. The reference value comes from
    the package itself so the two cannot drift.

    Raises:
        PluginLoadError: If the field is missing, malformed, or incompatible.
    """
    from studio_plugin_sdk import SDK_VERSION  # noqa: PLC0415

    value = manifest.get("sdk_version")
    if value is None:
        raise PluginLoadError(
            f"Plugin '{folder_name}' manifest is missing required field 'sdk_version'. "
            f"Add \"sdk_version\": \"{SDK_VERSION}\" to manifest.json."
        )

    declared = str(value).strip()
    try:
        declared_parts = _parse_sdk_version(declared)
        installed_parts = _parse_sdk_version(SDK_VERSION)
    except ValueError as exc:
        raise PluginLoadError(
            f"Plugin '{folder_name}' declares sdk_version={declared!r}, which is not a "
            f"MAJOR.MINOR version. The installed studio_plugin_sdk is {SDK_VERSION}."
        ) from exc

    if declared_parts[0] != installed_parts[0]:
        raise PluginLoadError(
            f"Plugin '{folder_name}' declares sdk_version={declared!r} but the installed "
            f"studio_plugin_sdk is {SDK_VERSION}. Major versions must match. "
            "Update the plugin or install a compatible version of Studio."
        )

    if declared_parts[1] > installed_parts[1]:
        raise PluginLoadError(
            f"Plugin '{folder_name}' declares sdk_version={declared!r} but the installed "
            f"studio_plugin_sdk is {SDK_VERSION}. The plugin needs SDK features this "
            "install does not have. Update Studio, or lower the manifest's sdk_version."
        )


def _parse_studio_version(value: str) -> tuple[int, ...]:
    """Parse ``MAJOR.MINOR[.PATCH]`` into a comparable tuple (missing parts are 0)."""
    parts = [int(p) for p in value.strip().split(".")]
    if not 1 <= len(parts) <= 3:
        raise ValueError(value)
    return tuple(parts + [0] * (3 - len(parts)))


def _validate_min_studio(*, manifest: dict[str, Any], folder_name: str) -> None:
    """Refuse a plugin that needs a newer Studio than the one running.

    The field is optional; when present it must be a version string.
    """
    value = manifest.get("min_studio")
    if value is None:
        return
    from app.version import STUDIO_VERSION  # noqa: PLC0415

    declared = str(value).strip()
    try:
        needed = _parse_studio_version(declared)
        running = _parse_studio_version(STUDIO_VERSION)
    except ValueError as exc:
        raise PluginLoadError(
            f"Plugin '{folder_name}' declares min_studio={declared!r}, which is not a "
            f"MAJOR.MINOR.PATCH version. This Studio is {STUDIO_VERSION}."
        ) from exc
    if needed > running:
        raise PluginLoadError(
            f"Plugin '{folder_name}' declares min_studio={declared!r} but this Studio is "
            f"{STUDIO_VERSION}. Update Studio to use this plugin."
        )


LOGO_FORMATS = ("svg", "png")


def logo_asset_path(value: Any, fmt: str) -> str | None:
    """Return ``value`` when it names a ``.<fmt>`` file under ``assets/``, else None.

    The path comes from a plugin, so it must be relative, use forward slashes
    and never step out of ``assets/``.
    """
    if not isinstance(value, str) or "\\" in value:
        return None
    parts = value.split("/")
    if len(parts) < 2 or parts[0] != "assets" or any(part in ("", ".", "..") for part in parts):
        return None
    return value if value.lower().endswith(f".{fmt}") else None


def _validate_logo(*, manifest: dict[str, Any], folder_name: str) -> None:
    logo = manifest.get("logo")
    if logo is None:
        return
    if not isinstance(logo, dict):
        raise PluginLoadError(f"logo must be an object with 'svg' and/or 'png' in {folder_name}")
    for fmt, value in logo.items():
        if fmt not in LOGO_FORMATS:
            raise PluginLoadError(f"logo has an unknown key {fmt!r} in {folder_name}; use 'svg' or 'png'")
        if logo_asset_path(value, fmt) is None:
            raise PluginLoadError(
                f"logo.{fmt} must be a .{fmt} file inside the plugin's assets/ folder in {folder_name}, got {value!r}"
            )


def _validate_manifest(*, manifest: dict[str, Any], folder_name: str) -> None:
    """Validate required manifest fields.

    Args:
        manifest: Parsed manifest dict.
        folder_name: Validated folder name for error messages.

    Raises:
        PluginLoadError: If required fields are missing or invalid.
    """
    required = ["studio_tts_manifest", "engine_id", "display_name", "entry_class", "capabilities"]
    for field_name in required:
        if not manifest.get(field_name):
            raise PluginLoadError(
                f"manifest.json missing required field '{field_name}' in {folder_name}"
            )

    manifest_version = str(manifest["studio_tts_manifest"]).strip()
    if manifest_version != SUPPORTED_MANIFEST_VERSION:
        raise PluginLoadError(
            f"Plugin '{folder_name}' declares studio_tts_manifest={manifest_version!r} "
            f"but this loader only supports {SUPPORTED_MANIFEST_VERSION!r}. "
            "Update the plugin manifest or install a compatible version of Studio."
        )

    engine_id = str(manifest["engine_id"]).strip()
    if not is_valid_engine_id(engine_id):
        raise PluginLoadError(
            f"engine_id {engine_id!r} does not match required pattern "
            f"{ENGINE_ID_RE.pattern} in {folder_name}"
        )

    entry_class = str(manifest["entry_class"]).strip()
    if not _CALLABLE_RE.match(entry_class):
        raise PluginLoadError(
            f"entry_class {entry_class!r} must be in 'module:ClassName' format in {folder_name}"
        )

    # Validate optional app_adapter fields if present
    adapter_class = manifest.get("app_adapter_class")
    if adapter_class and not re.match(r"^[A-Za-z][A-Za-z0-9_]*$", str(adapter_class).strip()):
        raise PluginLoadError(
            f"app_adapter_class {adapter_class!r} must be a valid Python class name in {folder_name}"
        )

    adapter_module = manifest.get("app_adapter_module")
    if adapter_module and not re.match(r"^[a-z_][a-z0-9_.]*$", str(adapter_module).strip()):
        raise PluginLoadError(
            f"app_adapter_module {adapter_module!r} must be a valid Python module name in {folder_name}"
        )

    # Validate worker_logic callables if present
    worker_logic = manifest.get("worker_logic", {})
    if isinstance(worker_logic, dict):
        for eid, handler in worker_logic.get("engine_handlers", {}).items():
            if not _CALLABLE_RE.match(str(handler).strip()):
                raise PluginLoadError(
                    f"worker_logic engine_handler {eid!r} value {handler!r} has invalid format in {folder_name}"
                )
        for kind, handler in worker_logic.get("kind_handlers", {}).items():
            if not _CALLABLE_RE.match(str(handler).strip()):
                raise PluginLoadError(
                    f"worker_logic kind_handler {kind!r} value {handler!r} has invalid format in {folder_name}"
                )

    capabilities = manifest.get("capabilities", [])
    if "synthesis" not in capabilities:
        raise PluginLoadError(
            f"capabilities must include 'synthesis' in {folder_name}"
        )

    # ---------------------------------------------------------------------------
    # Version-field validation (S8 gate flip — was warn, now hard error).
    # All four contract version fields are REQUIRED.  A missing or unrecognised
    # value raises PluginLoadError so the problem is visible in the engine card
    # rather than silently degraded.  Strict mode (enforced since S8).
    # ---------------------------------------------------------------------------
    _validate_sdk_version(manifest=manifest, folder_name=folder_name)
    _validate_min_studio(manifest=manifest, folder_name=folder_name)

    for vfield, supported in _SUPPORTED_VERSION_FIELDS.items():
        value = manifest.get(vfield)
        if value is None:
            raise PluginLoadError(
                f"Plugin '{folder_name}' manifest is missing required field '{vfield}'. "
                f"Add \"{vfield}\": \"{next(iter(supported))}\" to manifest.json."
            )
        str_value = str(value).strip()
        if str_value not in supported:
            raise PluginLoadError(
                f"Plugin '{folder_name}' declares {vfield}={str_value!r} "
                f"but this loader only supports {sorted(supported)}. "
                "Update the plugin manifest or install a compatible version of Studio."
            )

    _validate_logo(manifest=manifest, folder_name=folder_name)

    resource = manifest.get("resource", {})
    download_mb = resource.get("download_mb", 0) if isinstance(resource, dict) else 0
    if not isinstance(download_mb, int) or isinstance(download_mb, bool) or download_mb < 0:
        raise PluginLoadError(
            f"resource.download_mb must be a whole number of 0 or more in {folder_name}, got {download_mb!r}"
        )

    # Validate optional behavior fields.
    behavior = manifest.get("behavior", {})
    if isinstance(behavior, dict):
        # Validate behavior.max_concurrent_workers (W-PAR task 001).
        mcw = behavior.get("max_concurrent_workers")
        if mcw is not None:
            if not isinstance(mcw, int) or isinstance(mcw, bool):
                raise PluginLoadError(
                    f"behavior.max_concurrent_workers must be an integer ≥ 1 in {folder_name}, "
                    f"got {mcw!r}"
                )
            if mcw < 1:
                raise PluginLoadError(
                    f"behavior.max_concurrent_workers must be ≥ 1 in {folder_name}, "
                    f"got {mcw!r}"
                )

        chunk_limit = behavior.get("text_chunk_limit")
        split_target = behavior.get("text_split_target")
        for field, value in (("text_chunk_limit", chunk_limit), ("text_split_target", split_target)):
            if value is not None and (not isinstance(value, int) or isinstance(value, bool) or value < 1):
                raise PluginLoadError(
                    f"behavior.{field} must be an integer ≥ 1 in {folder_name}, got {value!r}"
                )
        if chunk_limit is not None and split_target is not None and split_target > chunk_limit:
            raise PluginLoadError(
                f"behavior.text_split_target ({split_target}) must not exceed "
                f"behavior.text_chunk_limit ({chunk_limit}) in {folder_name}"
            )

        # W-PERF safe-foundation (task 004): optional export-layer capability
        # fields consumed by the (not-yet-built) export layer, task 011 --
        # not by the live render pipeline. Additive/optional; no manifest
        # version bump (see plugin-contract.md changelog).
        export_format = behavior.get("export_format")
        if export_format is not None:
            valid_export_formats = {
                "ssml_w3c", "ssml_azure", "elevenlabs_text", "ssml_polly", "plain_text",
            }
            if export_format not in valid_export_formats:
                raise PluginLoadError(
                    f"behavior.export_format must be one of {sorted(valid_export_formats)} "
                    f"in {folder_name}, got {export_format!r}"
                )

        for supports_field in (
            "supports_per_span_voice",
            "supports_emotion_style",
            "supports_prosody",
            "supports_break",
        ):
            value = behavior.get(supports_field)
            if value is not None and not isinstance(value, bool):
                raise PluginLoadError(
                    f"behavior.{supports_field} must be a boolean in {folder_name}, got {value!r}"
                )

        _validate_cue_models(behavior.get("cue_models"), folder_name)
        _validate_cue_unsupported(behavior.get("cue_unsupported"), folder_name)

        sanitize_cats = behavior.get("sanitize_categories")
        _validate_sanitize_categories(sanitize_cats, folder_name)

    # Optional distribution block (plugin-contract.md). Absent → valid. Present →
    # must be a shaped dict (versioned-contract rule: validated shape, never
    # free-form). No field inside it is required — lenient but typed.
    _validate_distribution(manifest.get("distribution"), folder_name)

    # Optional top-level dependency_check (BUG 1 fix). Absent → default
    # "bundled" behavior (requirements.txt checked against the server venv).
    # "external" opts a plugin out of that check entirely, for engines whose
    # heavy inference deps are installed into a separate, plugin-managed
    # environment and never expected in the server venv — that plugin's own
    # check_env() must independently verify the external env instead.
    dependency_check = manifest.get("dependency_check")
    if dependency_check is not None and dependency_check not in ("external", "bundled"):
        raise PluginLoadError(
            f"dependency_check must be 'external' or 'bundled' when present in {folder_name}, "
            f"got {dependency_check!r}"
        )


def _validate_distribution(distribution: Any, folder_name: str) -> None:
    """Validate the optional manifest ``distribution`` block, when present."""
    if distribution is None:
        return
    if not isinstance(distribution, dict):
        raise PluginLoadError(
            f"distribution must be a JSON object in {folder_name}, got {distribution!r}"
        )
    for str_field in ("host", "base_url", "repo", "git_url", "topic"):
        value = distribution.get(str_field)
        if value is not None and not isinstance(value, str):
            raise PluginLoadError(
                f"distribution.{str_field} must be a string in {folder_name}, got {value!r}"
            )
    pin_ref = distribution.get("pin_ref")
    if pin_ref is not None and not isinstance(pin_ref, str):
        raise PluginLoadError(
            f"distribution.pin_ref must be a string or null in {folder_name}, got {pin_ref!r}"
        )
    official = distribution.get("official")
    if official is not None and not isinstance(official, bool):
        raise PluginLoadError(
            f"distribution.official must be a boolean in {folder_name}, got {official!r}"
        )


def _validate_cue_models(value: Any, folder_name: str) -> None:
    """Which values of one engine setting can act performance cues. Absent is valid."""
    if value is None:
        return

    def _text(item: Any) -> bool:
        return isinstance(item, str) and bool(item.strip())

    ok = (
        isinstance(value, dict)
        and _text(value.get("setting"))
        and isinstance(value.get("values"), list)
        and bool(value["values"])
        and all(_text(v) for v in value["values"])
        and value.get("recommended") in value["values"]
        and _text(value.get("recommended_label"))
        and isinstance(value.get("labels", {}), dict)
        and all(_text(v) for v in value.get("labels", {}).values())
    )
    if not ok:
        raise PluginLoadError(
            f"behavior.cue_models in {folder_name} needs a setting name, a list of values, a recommended "
            f"value from that list and its recommended_label (labels is optional)"
        )


_CUE_FIELDS = ("pace", "pitch", "volume", "emotion", "acting_note", "pause_before_ms", "pause_after_ms", "intensity")


def _validate_cue_unsupported(value: Any, folder_name: str) -> None:
    """Cue fields an engine cannot act; ``<field>_number`` means only a typed number. Absent is valid."""
    if value is None:
        return
    allowed = {*_CUE_FIELDS, *(f"{name}_number" for name in _CUE_FIELDS)}
    if not isinstance(value, list) or not all(isinstance(v, str) and v in allowed for v in value):
        raise PluginLoadError(f"behavior.cue_unsupported in {folder_name} must be a list from {sorted(allowed)}")


def _validate_sanitize_categories(sanitize_cats: Any, folder_name: str) -> None:
    """Validate optional ``behavior.sanitize_categories``, when present."""
    if sanitize_cats is None:
        return
    from app.utils.text.textops_cleaning import SANITIZE_CATEGORIES  # noqa: PLC0415
    valid_names = set(SANITIZE_CATEGORIES.keys())
    if not isinstance(sanitize_cats, list):
        raise PluginLoadError(
            f"behavior.sanitize_categories must be a list in {folder_name}"
        )
    for cat in sanitize_cats:
        if cat not in valid_names:
            raise PluginLoadError(
                f"behavior.sanitize_categories contains unknown category "
                f"{cat!r} in {folder_name}. "
                f"Valid names: {sorted(valid_names)}"
            )


def _load_optional_json(path: Path) -> dict[str, Any]:
    """Load JSON from ``path`` when present, otherwise return an empty dict."""
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise PluginLoadError(
            f"{path.name} is not valid JSON: {exc}"
        ) from exc

    if not isinstance(data, dict):
        raise PluginLoadError(
            f"{path.name} must be a JSON dictionary (object) at the root."
        )
    return data


def _unmet_requirement(line: str, *, strict: bool, plugin: str) -> str | None:
    """The part of one requirement line this environment does not meet, or None.

    Honours environment markers. A version outside the specifier is unmet only
    when ``strict``; otherwise it is logged. A line ``packaging`` cannot read is
    judged by package name alone.
    """
    import importlib.metadata  # noqa: PLC0415

    from packaging.requirements import InvalidRequirement, Requirement  # noqa: PLC0415
    from packaging.version import InvalidVersion, Version  # noqa: PLC0415

    # Drop trailing comments and pip's per-line options (--hash and friends).
    line = re.split(r"\s+(?:#|--)", line)[0].strip()
    specifier = None
    if line.startswith("git+"):
        fragment = parse_qs(urlparse(line).fragment)
        name = (fragment.get("egg") or [""])[0].strip()
    else:
        try:
            requirement = Requirement(line)
        except InvalidRequirement:
            name = line.split(" @ ", 1)[0] if " @ " in line else re.split(r"[<>=!~;\[]", line)[0]
            name = name.strip()
        else:
            if requirement.marker is not None and not requirement.marker.evaluate():
                return None
            name, specifier = requirement.name, requirement.specifier
    if not name:
        return None
    try:
        installed = importlib.metadata.distribution(name)
    except importlib.metadata.PackageNotFoundError:
        return name
    version = getattr(installed, "version", None)
    if specifier and version:
        try:
            Version(version)
        except InvalidVersion:
            return None
        if not specifier.contains(version, prereleases=True):
            if strict:
                return f"{name}{specifier}"
            logger.warning("%s asks for %s%s, but %s is installed", plugin, name, specifier, version)
    return None


def _check_dependencies(plugin_dir: Path, *, strict: bool = False) -> tuple[bool, list[str]]:
    """Check whether the packages in requirements.txt are installed.

    Args:
        plugin_dir: Plugin folder path.
        strict: The update path: a version outside the stated range or a file
            that cannot be read counts as unmet. At load both let the plugin load.

    Returns:
        tuple[bool, list[str]]: (satisfied, missing_list)
    """
    req_file = plugin_dir / "requirements.txt"
    if not req_file.is_file():
        return True, []

    missing = []
    try:
        content = req_file.read_text(encoding="utf-8")
        for line in content.splitlines():
            line = line.strip()
            # Skip comments, empty lines, links, and pip flags.
            if not line or line.startswith(("#", "-", "http://", "https://")):
                continue
            unmet = _unmet_requirement(line, strict=strict, plugin=plugin_dir.name)
            if unmet:
                missing.append(unmet)
    except Exception as exc:
        logger.warning(
            "Failed to parse requirements.txt in %s: %s", plugin_dir.name, exc
        )
        if strict:
            return False, ["requirements.txt"]
        return True, []  # Fail safe

    return len(missing) == 0, missing


def get_manifest_max_concurrent_workers(manifest: dict[str, object]) -> int:
    """Return the ``behavior.max_concurrent_workers`` value from a manifest dict.

    Absent or None → 1 (safe default; backward compatible with manifests that
    predate W-PAR task 001).  Always returns an integer ≥ 1.

    Args:
        manifest: A parsed manifest dict (or any dict with a ``"behavior"`` key).

    Returns:
        int: The declared concurrency cap (≥ 1).
    """
    behavior = manifest.get("behavior", {})
    if not isinstance(behavior, dict):
        return 1
    mcw = behavior.get("max_concurrent_workers")
    if mcw is None:
        return 1
    try:
        val = int(mcw)
    except (TypeError, ValueError):
        return 1
    return max(1, val)


# ---------------------------------------------------------------------------
# PluginLoadError is defined in plugin_loader.py (which owns instantiation and
# re-exports the names above). This back-import is intentionally at the BOTTOM
# of the module, not the top: plugin_loader.py imports the functions above from
# this module, so a top-level import here would form a circular import that
# breaks whenever plugin_manifest is imported first (plugin_loader would try to
# read this module's names before they are defined). Importing at the bottom —
# after every function is defined, and since PluginLoadError is only referenced
# inside function bodies at call time — makes both import orders resolve.
# ---------------------------------------------------------------------------
from app.tts_server.plugin_loader import PluginLoadError  # noqa: E402
