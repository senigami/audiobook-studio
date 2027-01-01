from __future__ import annotations

from pathlib import Path
import importlib.util
import shutil
import sys
import types

from studio_plugin_sdk import TTSRequest

PLUGIN_DIR = Path(__file__).resolve().parents[1]


def load_engine(template_dir: Path):
    # One module name per folder, so a copied plugin runs its own code.
    name = f"plugin_under_test_{abs(hash(template_dir))}"
    package = types.ModuleType(name)
    package.__path__ = [str(template_dir)]
    sys.modules[name] = package
    spec = importlib.util.spec_from_file_location(f"{name}.interface", template_dir / "interface.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.CloudMockEngine()


def test_template_engine_writes_audio(tmp_path: Path):
    engine = load_engine(PLUGIN_DIR)
    output_path = tmp_path / "preview.wav"

    result = engine.synthesize(
        TTSRequest(text="Hello from the template.", output_path=str(output_path))
    )

    assert result.ok is True
    assert output_path.is_file()


def test_run_test_writes_the_audio_studio_plays(tmp_path: Path, monkeypatch):
    copy = tmp_path / "plugin_copy"
    shutil.copytree(PLUGIN_DIR, copy)
    engine = load_engine(copy)
    output_path = tmp_path / "plugin_data" / "test_output.wav"
    output_path.parent.mkdir()
    monkeypatch.setattr(engine, "test_output_path", lambda: output_path)

    result = engine.run_test()

    assert result.ok is True, result.message
    assert output_path.is_file()
    assert not (copy / "assets" / "test_output.wav").exists()
