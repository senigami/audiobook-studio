"""Fake serve-mode worker that ignores stdin and holds a FIFO open until it dies.

Reading the FIFO to EOF is how a test observes that this process exited, without
polling a pid or sleeping.
"""

import os
import sys
import threading

fifo = open(os.environ["HOLD_FIFO_PATH"], "wb")
print("held", flush=True)
sys.stdout.flush()
# Never touches stdin: a server killed mid-job leaves a worker blocked like this.
threading.Event().wait()
