"""Record the demo's sample answers from the real backend on a throwaway folder.

Run by hand after a route changes shape:

    venv/bin/python frontend/tests/e2e/seeded/record_demo_data.py

Boots the app in process with its own TTS server on a spare port (never the real
one's), seeds a small sample library and writes what the real routes answer to frontend/src/demo/sampleServer/data/.
"""
import argparse
import atexit
import getpass
import io
import json
import math
import re
import shutil
import socket
import struct
import sys
import time
import wave
from pathlib import Path

from throwaway import REPO, use_throwaway_data

OUT = REPO / "frontend" / "src" / "demo" / "sampleServer" / "data"
PUBLIC = REPO / "frontend" / "public"
FORMAT_VERSION = 1
# The real Studio takes 7862 and counts up; stay well clear.
TTS_PORT = 7890
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

VOICES = [
    # name, silhouette, description, attributes, tags
    ("Warm Narrator", "female-narrator", "A calm, warm storyteller for long chapters.",
     {"class": "human", "gender": "feminine", "age": "adult", "tone": ["warm", "calm"]}, ["narration"]),
    ("Mara Bright", "light-fairy", "Quick and bright, for a young traveller.",
     {"class": "human", "gender": "feminine", "age": "young-adult", "tone": ["cheerful"]}, ["dialogue"]),
    ("Old Tom", "senior", "Slow, low and kind.",
     {"class": "human", "gender": "masculine", "age": "senior", "tone": ["wise"]}, ["dialogue"]),
]

BOOKS = [
    # alias, title, author, cover, chapters
    ("vale", "The Whispering Vale", "R. Ashby", "whispering-vale", [
        ("The Gate in the Hedge", "The gate stood open. A thin light lay across the path. "
         '"You came back," said Mara. "I said I would," said Tom.'),
        ("Lantern Light", "Tom set the lantern on the wall. "
         '"Do you hear that?" Mara asked. "Only the wind," he said. '
         "Below them the whole valley was waking."),
        ("The Long Stair", "The stair went down further than either of them had guessed. "
         "Each step was worn hollow in the middle."),
        ("Rain on the Hill", "Rain came over the hill before noon. "
         '"We should wait," said Tom. Mara was already walking.'),
    ]),
    ("ember", "Echoes of Ember", "J. Marlow", "echoes-of-ember", [
        ("Ash and Salt", "The harbour smelled of ash and salt."),
        ("The Bell", "Nobody remembered who had hung the bell."),
    ]),
    ("meridian", "Iron Meridian", "T. Okafor", "iron-meridian", [
        ("Departure", "The survey ship left the dock without any ceremony."),
    ]),
    ("thread", "The Silver Thread", "L. Varga", "silver-thread", [
        ("The Spindle", "Her grandmother kept the spindle in a tin box."),
    ]),
]


def _wav(seconds: float = 0.4) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(8000)
        out.writeframes(b"".join(
            struct.pack("<h", int(1200 * math.sin(i / 6))) for i in range(int(8000 * seconds))
        ))
    return buf.getvalue()


def _seed_voices(data: Path) -> None:
    for name, portrait, description, attributes, tags in VOICES:
        root = data / "voices" / name
        (root / "Default").mkdir(parents=True)
        (root / "voice.json").write_text(json.dumps({
            "version": 2, "name": name, "description": description, "attributes": attributes,
            "tags": tags, "languages": ["en-US"], "image": "icon.png",
        }))
        (root / "icon.png").write_bytes((PUBLIC / "demo-voice-raster" / "warm-narrator.png").read_bytes())
        (root / "Default" / "profile.json").write_text(json.dumps({"version": 2, "name": name, "engine": "xtts"}))
        (root / "Default" / "sample.mp3").write_bytes(b"ID3")
        (root / "Default" / "take-1.wav").write_bytes(_wav())


def _seed_library(data: Path) -> dict:
    """Return {generated id: stable alias} for everything seeded."""
    from app.db import init_db
    from app.db.chapters import create_chapter, get_chapter
    from app.db.characters import create_character
    from app.db.core import get_connection
    from app.db.lexicon import add_lexicon_entry
    from app.db.projects import create_project
    from app.db.queue import add_to_queue, update_queue_item
    from app.db.segments import get_chapter_segments
    from app.db.state import update_settings
    from app.storage.manager import get_storage_manager

    init_db()
    from app.core.boot import run_schema_migrations
    run_schema_migrations()
    update_settings({"default_speaker_profile": "Warm Narrator", "default_engine": "xtts"})

    ids: dict = {}
    now = time.time()

    def sql(query: str, *values) -> None:
        with get_connection() as conn:
            conn.execute(query, values)
            conn.commit()

    books = {}
    for alias, title, author, cover, chapters in BOOKS:
        pid = create_project(title, author=author)
        ids[pid] = f"book-{alias}"
        sql("UPDATE projects SET cover_image_path = ? WHERE id = ?", f"demo-covers/{cover}.jpg", pid)
        cids = []
        for index, (chapter_title, text) in enumerate(chapters):
            cid = create_chapter(pid, chapter_title, text, sort_order=index,
                                 char_count=len(text), word_count=len(text.split()),
                                 predicted_audio_length=round(len(text) / 15, 2))
            ids[cid] = f"ch-{alias}-{index + 1}"
            for n, segment in enumerate(get_chapter_segments(cid)):
                ids[segment["id"]] = f"seg-{alias}-{index + 1}-{n + 1:02d}"
            cids.append(cid)
        books[alias] = (pid, cids)

    # One cued line, so the demo shows the cue editor's note.
    cue = {"kind": "narration", "performance": {"delivery": {"volume": "whisper"}}}
    sql("UPDATE chapter_segments SET performance_data = ? WHERE id = ?",
        json.dumps(cue), get_chapter_segments(books["ember"][1][0])[0]["id"])

    pid, cids = books["vale"]
    cast = {}
    for name, voice, color in (("Mara", "Mara Bright", "#c02a55"), ("Tom", "Old Tom", "#1e4fd8")):
        cast[name] = create_character(pid, name, speaker_profile_name=voice, color=color)
        ids[cast[name]] = f"char-{name.lower()}"
    ids[add_lexicon_entry(pid, "Ashby", "Ash-bee")] = "lex-ashby"

    storage = get_storage_manager()
    context = storage.get_project_context(pid)

    # History first: queueing a chapter resets its audio fields.
    for job, cid, status in (("job-vale-1", cids[0], "done"), ("job-vale-4", cids[3], "failed")):
        add_to_queue(pid, cid, queue_id=job)
        update_queue_item(job, status, audio_length_seconds=9.0 if status == "done" else 0.0,
                          output_file="chapter.wav" if status == "done" else None,
                          error="The voice engine stopped while reading a line." if status == "failed" else None)

    def speak(cid: str, names: list) -> None:
        for segment, name in zip(get_chapter_segments(cid), names):
            if name:
                sql("UPDATE chapter_segments SET character_id = ? WHERE id = ?", cast[name], segment["id"])

    speak(cids[0], [None, None, "Mara", "Tom"])
    speak(cids[3], [None, "Tom"])

    chapter_dir = context.get_chapter_dir(cids[0])
    for segment in get_chapter_segments(cids[0]):
        (chapter_dir / "segments" / f"{segment['id']}.wav").write_bytes(_wav())
        sql("UPDATE chapter_segments SET audio_status = 'done', audio_file_path = ?, audio_generated_at = ? "
            "WHERE id = ?", f"{segment['id']}.wav", now, segment["id"])
    (chapter_dir / "chapter.wav").write_bytes(_wav(2.0))
    sql("UPDATE chapters SET audio_status = 'done', audio_file_path = 'chapter.wav', "
        "audio_length_seconds = 9.0, audio_generated_at = ? WHERE id = ?", now + 1, cids[0])
    sql("UPDATE chapters SET audio_status = 'error' WHERE id = ?", cids[3])
    failed = get_chapter_segments(cids[3])[1]["id"]
    sql("UPDATE chapter_segments SET audio_status = 'error' WHERE id = ?", failed)
    assert get_chapter(cids[0])["has_wav"]

    context.m4b_dir.mkdir(parents=True, exist_ok=True)
    (context.m4b_dir / "The Whispering Vale.m4b").write_bytes(b"sample")
    return ids


def _routes(client) -> list:
    """Every GET the demo's screens may ask for, as the real app spells it."""
    routes = [
        "/api/home", "/api/projects", "/api/processing_queue", "/api/audiobooks",
        "/api/engines", "/api/engines/registry", "/api/engines/concurrency",
        "/api/settings/tts-api", "/api/settings/tts-api-key",
        "/api/voices/", "/api/voices/usage", "/api/speakers", "/api/speaker-profiles",
        "/api/system/resources", "/api/system/hardware", "/api/v1/tts/engines",
    ]
    routes += [f"/api/speaker-profiles/{name}/versions" for name, *_ in VOICES]
    for project in client.get("/api/projects").json():
        base = f"/api/projects/{project['id']}"
        routes += [base] + [f"{base}/{tail}" for tail in (
            "chapters", "characters", "characters/rollup", "audiobooks", "backups", "lexicon")]
        for chapter in client.get(f"{base}/chapters").json():
            one = f"/api/chapters/{chapter['id']}"
            routes += [one] + [f"{one}/{tail}" for tail in ("segments", "script-view")]
            routes += [f"{base}/chapters/{chapter['id']}/{tail}" for tail in ("render_groups", "timing")]
    return routes


def _ready_engine(engine: dict) -> None:
    """No TTS server runs here, so say what a set-up install would say."""
    _fix(engine, status="ready", verified=True, enabled=True, can_enable=True,
         enablement_message=None, setup_message=None, health_message=None,
         verification_error=None, dependencies_satisfied=True, missing_dependencies=[],
         env_available=True, bundled_path="", env_python="", env_activate="")
    if isinstance(engine.get("health"), dict):
        _fix(engine["health"], status="ready", available=True, ready=True, message="")


def _fix(body: dict, **values) -> None:
    """Overwrite only what the route sent, so a dropped field stays dropped."""
    body.update({key: value for key, value in values.items() if key in body})


def _fix_machine_facts(path: str, body):
    """Replace what describes this computer or a stub file with fixed sample values."""
    if path == "/api/engines":
        for engine in body:
            _ready_engine(engine)
    elif path == "/api/system/resources":
        _fix(body, cpu_pct=12.0, ram_used_gb=8.2, ram_total_gb=24.0, ram_available_gb=15.8)
    elif path == "/api/system/hardware":
        _fix(body, system="Darwin", machine="arm64", has_nvidia_gpu=False, notice=None)
    elif path.endswith("/audiobooks"):
        for book in body:
            _fix(book, size_bytes=48_000_000)
    elif path == "/api/home":
        for engine in body["engines"]:
            _ready_engine(engine)
        _fix(
            body["system_info"], backend_mode="Managed Subprocess", api_base_url="", tts_server_url=None,
            startup_ready=True, startup_message="Audiobook Studio is ready.",
            startup_detail="All services are available.", local_url="http://127.0.0.1", network_url=None)
        for service in body.get("runtime_services", []):
            service.update({key: value for key, value in (
                ("url", ""), ("port", None), ("pid", None), ("healthy", True),
                ("status", "healthy"), ("message", "")) if key in service})
    return body


def record(out: Path) -> None:
    data = use_throwaway_data()
    _seed_voices(data)
    ids = _seed_library(data)

    from fastapi.testclient import TestClient

    from app.api.web import app
    from app.engines.watchdog import start_watchdog, stop_watchdog

    # Not boot_tts_server(): its orphan clean-up could stop a running Studio's server.
    start_watchdog(plugins_dir=REPO / "tts_engines", port=TTS_PORT)
    atexit.register(stop_watchdog)

    client = TestClient(app)
    for speaker in client.get("/api/speakers").json():
        ids[speaker["id"]] = "spk-" + speaker["name"].lower().replace(" ", "-")

    answers: dict = {}
    for route in _routes(client):
        response = client.get(route)
        # A chapter that was never rendered has no timing: that is the real answer.
        if response.status_code == 404 and route.endswith("/timing"):
            continue
        # The outside apps screen asks this with no key; off is the answer it expects.
        if response.status_code != (403 if route == "/api/v1/tts/engines" else 200):
            sys.exit(f"record_demo_data: GET {route} answered {response.status_code}: {response.text[:200]}")
        answers[route] = _fix_machine_facts(route, response.json())

    groups: dict = {}
    for route, body in answers.items():
        groups.setdefault(route.split("/")[2], {})[route] = body

    if out == OUT:
        shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True, exist_ok=True)
    recorded_at = int(time.time())
    # A Mac left on its default name is called "Mac", a word the engine list also uses.
    host = socket.gethostname()
    private = [str(data.resolve()), str(data), str(REPO), str(Path.home()), "/Users/", "/home/runner",
               "" if host.lower() in ("mac", "localhost") else host]
    for name, group in groups.items():
        text = json.dumps({"version": FORMAT_VERSION, "recordedAt": recorded_at, "answers": group},
                          indent=1, sort_keys=True)
        for generated, alias in ids.items():
            text = text.replace(generated, alias)
        text = text.replace(str(data.resolve()), "/studio-data").replace(str(data), "/studio-data")
        text = text.replace(str(REPO), "/studio")
        leaked = [item for item in private if item and item in text]
        if re.search(rf"\b{re.escape(getpass.getuser())}\b", text, re.IGNORECASE):
            leaked.append("the user name")
        if UUID.search(text):
            leaked.append(f"an unnamed id {UUID.search(text).group(0)}")
        if leaked:
            sys.exit(f"record_demo_data: {name}.json would hold {leaked}")
        (out / f"{name}.json").write_text(text + "\n")
    print(f"record_demo_data: {len(answers)} answers in {len(groups)} files under {out}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=OUT)
    record(parser.parse_args().out.resolve())
