"""The demo's recorded answers must still be what the real routes return."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "frontend" / "src" / "demo" / "sampleServer" / "data"
RECORDER = ROOT / "frontend" / "tests" / "e2e" / "seeded" / "record_demo_data.py"


def _keys(value, at="") -> set[str]:
    """Every key path in an answer. List items share one path."""
    if isinstance(value, dict):
        found = set()
        for key, child in value.items():
            found.add(f"{at}.{key}")
            found |= _keys(child, f"{at}.{key}")
        return found
    if isinstance(value, list):
        return set().union(set(), *(_keys(child, f"{at}[]") for child in value))
    return set()


def _answers(folder: Path) -> dict:
    merged = {}
    for file in sorted(folder.glob("*.json")):
        merged.update(json.loads(file.read_text(encoding="utf-8"))["answers"])
    return merged


def test_recorded_answers_match_the_real_routes(tmp_path):
    # Its own process: the recorder points the app at throwaway data before import.
    subprocess.run([sys.executable, str(RECORDER), "--out", str(tmp_path)], check=True, cwd=ROOT, timeout=240)
    recorded, live = _answers(DATA), _answers(tmp_path)

    assert recorded, "no recorded answers"
    assert not set(recorded) - set(live), "routes the demo relies on are gone"
    lost = {route: sorted(_keys(body) - _keys(live[route])) for route, body in recorded.items()}
    assert not {route: keys for route, keys in lost.items() if keys}
