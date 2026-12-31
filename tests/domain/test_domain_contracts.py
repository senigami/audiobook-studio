from __future__ import annotations

import ast
import importlib
from pathlib import Path

import pytest

from app.domain.artifacts.manifest import (
    build_artifact_manifest,
    build_artifact_request_fingerprint,
    is_artifact_stale,
    validate_artifact_manifest,
)
from app.domain.artifacts.models import ArtifactOutputModel
from app.domain.projects.models import ProjectModel
from app.domain.projects.snapshots import build_project_snapshot, validate_project_snapshot


@pytest.fixture(autouse=True)
def _disable_external_engines_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    """Ensure tests run against a stable baseline by disabling external engine side-effects.

    Uses ``importlib.import_module`` to obtain the target modules and patches the
    module objects directly, rather than pytest's dotted-string ``setattr`` form.
    Real plugin/job-handler discovery (e.g. ``app.jobs.registry.initialize_default_handlers``,
    exercised for real by ``tests/core/test_boot.py``) registers synthetic
    ``sys.modules["tts_engines.tts_voxtral"]``/``sys.modules["tts_engines.tts_xtts"]`` entries
    without binding them as attributes on the real ``plugins`` package. That leaves
    pytest's dotted-string attribute-chain resolution (``monkeypatch.setattr("tts_engines.tts_voxtral...")``)
    broken for the rest of the test session, since ``plugins.tts_voxtral`` can never
    resolve via ``getattr`` even though the submodule is importable. Importing the
    modules directly sidesteps that dependency on collection/execution order.

    ``XTTS_ENV_ACTIVATE``/``XTTS_ENV_PYTHON`` are patched on ``core.implementation``
    (not ``app_adapter``) since #145 moved ``check_env()`` to read them from there
    via a function-local import rather than re-exporting them at the adapter's
    module level.
    """
    importlib.import_module("tts_engines.tts_xtts.plugin.studio.app_adapter")
    xtts_impl = importlib.import_module("tts_engines.tts_xtts.plugin.core.implementation")
    monkeypatch.setattr(xtts_impl, "XTTS_ENV_ACTIVATE", Path("/nonexistent/activate"))
    monkeypatch.setattr(xtts_impl, "XTTS_ENV_PYTHON", Path("/nonexistent/python"))
    from app.engines.registry import load_engine_registry

    load_engine_registry.cache_clear()
    yield
    load_engine_registry.cache_clear()


def test_artifact_manifest_fingerprint_and_staleness() -> None:
    output = ArtifactOutputModel(duration_ms=15320, sample_rate=24000, channels=1)
    manifest = build_artifact_manifest(
        artifact_hash="sha256:artifact",
        source_revision_id="rev-1",
        engine_id="engine-1",
        engine_version="2.0.0",
        voice_asset_id="voice-123",
        block_revision_hash="sha256:block",
        text_hash="sha256:text",
        settings_hash="sha256:settings",
        output=output,
        chapter_id="chapter-1",
        project_id="project-1",
    )

    expected_fingerprint = build_artifact_request_fingerprint(
        source_revision_id="rev-1",
        engine_id="engine-1",
        engine_version="2.0.0",
        voice_asset_id="voice-123",
        block_revision_hash="sha256:block",
        text_hash="sha256:text",
        settings_hash="sha256:settings",
        chapter_id="chapter-1",
        project_id="project-1",
    )

    assert manifest.request_fingerprint == expected_fingerprint
    assert not is_artifact_stale(
        manifest=manifest,
        source_revision_id="rev-1",
        engine_id="engine-1",
        engine_version="2.0.0",
        voice_asset_id="voice-123",
        block_revision_hash="sha256:block",
        text_hash="sha256:text",
        settings_hash="sha256:settings",
        chapter_id="chapter-1",
        project_id="project-1",
    )

    assert is_artifact_stale(
        manifest=manifest,
        source_revision_id="rev-1",
        engine_id="engine-1",
        engine_version="2.0.1",
        voice_asset_id="voice-123",
        block_revision_hash="sha256:block",
        text_hash="sha256:text",
        settings_hash="sha256:settings",
        chapter_id="chapter-1",
        project_id="project-1",
    )

    with pytest.raises(ValueError):
        validate_artifact_manifest(
            manifest=manifest,
            source_revision_id="rev-1",
            engine_id="engine-1",
            engine_version="2.0.1",
            voice_asset_id="voice-123",
            block_revision_hash="sha256:block",
            text_hash="sha256:text",
            settings_hash="sha256:settings",
            chapter_id="chapter-1",
            project_id="project-1",
        )


@pytest.mark.parametrize(
    ("field_name", "field_value"),
    [
        ("settings_hash", "sha256:other-settings"),
        ("voice_asset_id", "voice-999"),
        ("block_revision_hash", "sha256:other-block"),
        ("project_id", "project-2"),
        ("chapter_id", "chapter-2"),
    ],
)
def test_artifact_manifest_detects_non_text_input_changes(
    field_name: str, field_value: str
) -> None:
    output = ArtifactOutputModel(duration_ms=15320, sample_rate=24000, channels=1)
    manifest = build_artifact_manifest(
        artifact_hash="sha256:artifact",
        source_revision_id="rev-1",
        engine_id="engine-1",
        engine_version="2.0.0",
        voice_asset_id="voice-123",
        block_revision_hash="sha256:block",
        text_hash="sha256:text",
        settings_hash="sha256:settings",
        output=output,
        chapter_id="chapter-1",
        project_id="project-1",
    )

    expected = {
        "source_revision_id": "rev-1",
        "engine_id": "engine-1",
        "engine_version": "2.0.0",
        "voice_asset_id": "voice-123",
        "block_revision_hash": "sha256:block",
        "text_hash": "sha256:text",
        "settings_hash": "sha256:settings",
        "chapter_id": "chapter-1",
        "project_id": "project-1",
    }
    expected[field_name] = field_value

    assert is_artifact_stale(manifest=manifest, **expected)


def test_project_snapshot_portability_and_validation() -> None:
    project = ProjectModel(
        id="project-1",
        title="Portable Project",
        author="Author",
        series="Series",
        cover_asset_ref="cover.jpg",
    )

    snapshot = build_project_snapshot(
        project=project,
        revision_id="rev-1",
        chapter_ids=["chapter-1", "chapter-1", "chapter-2"],
        artifact_hashes=["sha256:a", "sha256:a", "sha256:b"],
    )

    assert snapshot.project_id == "project-1"
    assert snapshot.chapter_ids == ["chapter-1", "chapter-2"]
    assert snapshot.artifact_hashes == ["sha256:a", "sha256:b"]
    validate_project_snapshot(snapshot, expected_project_id="project-1")

    snapshot.metadata_json["cover_path"] = "/absolute/path/that/is/not/portable"
    with pytest.raises(ValueError):
        validate_project_snapshot(snapshot, expected_project_id="project-1")

    with pytest.raises(ValueError):
        validate_project_snapshot(snapshot, expected_project_id="other-project")


@pytest.mark.ondemand
@pytest.mark.parametrize(
    "module_path",
    [
        "app/domain/artifacts/manifest.py",
        "app/domain/projects/snapshots.py",
        "app/domain/settings/ownership.py",
        "app/domain/voices/compatibility.py",
    ],
)
def test_new_domain_modules_do_not_import_web_or_jobs(module_path: str) -> None:
    source = (Path(__file__).resolve().parents[2] / module_path).read_text(encoding="utf-8")
    tree = ast.parse(source, filename=module_path)

    forbidden = {"app.api.web", "app.jobs"}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module in forbidden:
            raise AssertionError(f"{module_path} imports forbidden module {node.module}")
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name in forbidden:
                    raise AssertionError(f"{module_path} imports forbidden module {alias.name}")


@pytest.mark.ondemand
def test_app_never_imports_private_names_from_an_engine_package() -> None:
    """#531: the orchestrator and generation routes imported underscore
    helpers from ``tts_engines.tts_mixed.handler``."""
    app_root = Path(__file__).resolve().parents[2] / "app"
    offenders = []
    for path in app_root.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and (node.module or "").startswith("tts_engines"):
                offenders.extend(
                    f"{path.relative_to(app_root.parent)}: {node.module}.{alias.name}"
                    for alias in node.names if alias.name.startswith("_")
                )
    assert offenders == []
