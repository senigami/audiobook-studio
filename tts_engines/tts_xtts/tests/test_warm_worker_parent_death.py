"""A warm worker must exit when the TTS server that spawned it is gone."""

from __future__ import annotations

import os
import select
import signal
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
HOLD_WORKER = Path(__file__).parent / "fixtures" / "hold_fifo_worker.py"

# Stand-in for the TTS server: spawns one warm worker, then dies without
# running any shutdown path (as a SIGKILLed server would).
_SERVER_STAND_IN = """
import os, sys
from pathlib import Path
from tts_engines.tts_xtts.plugin.core.warm_worker import WarmWorker

worker = WarmWorker(Path(sys.executable), Path(sys.argv[1]), dict(os.environ))
print(worker._proc.pid, flush=True)
sys.stdin.read()
os._exit(0)
"""


def test_worker_exits_when_its_parent_server_dies(tmp_path):
    fifo = tmp_path / "alive.fifo"
    os.mkfifo(fifo)
    env = {**os.environ, "HOLD_FIFO_PATH": str(fifo), "PYTHONPATH": str(REPO_ROOT)}

    server = subprocess.Popen(
        [sys.executable, "-c", _SERVER_STAND_IN, str(HOLD_WORKER)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        cwd=REPO_ROOT,
        env=env,
    )
    worker_pid = None
    try:
        worker_pid = int(server.stdout.readline())
        # Opening for read blocks until the worker opens the FIFO for write, so
        # this returns only once the worker is running.
        fd = os.open(fifo, os.O_RDONLY)
        try:
            server.stdin.close()  # the stand-in exits without stopping its worker
            server.wait(timeout=30)

            # The worker holds the only write end; EOF means it has exited.
            ready, _, _ = select.select([fd], [], [], 10)
            assert ready, "the warm worker survived the death of its server"
            assert os.read(fd, 1) == b""
        finally:
            os.close(fd)
    finally:
        if server.poll() is None:
            server.kill()
        if worker_pid is not None:
            try:
                os.kill(worker_pid, signal.SIGKILL)  # only reached if the worker outlived the test
            except ProcessLookupError:
                pass
