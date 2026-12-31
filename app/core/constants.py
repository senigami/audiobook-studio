DEFAULT_VOICE_SENTINEL = "__USE_DEFAULT__"

# The watchdog SIGKILLs the TTS Server this long after SIGTERM. uvicorn's
# graceful-shutdown deadline must be shorter so it abandons an in-flight
# request and runs engine shutdown before the kill lands.
TTS_SERVER_TERMINATE_GRACE_SECONDS = 2.0
TTS_SERVER_GRACEFUL_SHUTDOWN_SECONDS = 1
