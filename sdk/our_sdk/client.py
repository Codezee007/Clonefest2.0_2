"""
BugIntel SDK (Python)

Usage:

    from our_sdk import Client

    client = Client(api_key="bik_xxx", base_url="http://localhost:8000")

    try:
        process_payment()
    except Exception as error:
        client.capture_exception(error)

Design notes:
- Fire-and-forget by default: capture_exception() should never crash
  the host application, even if the ingestion API is unreachable.
- Batching: events are queued and flushed in a background thread to
  avoid blocking the request path.
- Redaction: obviously-sensitive keys in `extra` metadata are redacted
  client-side before anything leaves the process (defense in depth —
  the server also redacts).
"""
import os
import json
import queue
import threading
import time
import traceback
import platform
import urllib.request
import urllib.error
from typing import Optional, Dict, Any

_REDACT_KEYS = {"password", "token", "authorization", "secret", "api_key", "credit_card", "ssn"}


def _redact(d: Dict[str, Any]) -> Dict[str, Any]:
    return {k: ("[REDACTED]" if k.lower() in _REDACT_KEYS else v) for k, v in d.items()}


class Client:
    def __init__(
        self,
        api_key: str,
        base_url: str = "http://localhost:8000",
        environment: str = "production",
        app_version: Optional[str] = None,
        flush_interval: float = 2.0,
        max_batch: int = 20,
    ):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.environment = environment
        self.app_version = app_version or os.getenv("APP_VERSION", "dev")

        self._queue: "queue.Queue[dict]" = queue.Queue()
        self._flush_interval = flush_interval
        self._max_batch = max_batch
        self._stop = threading.Event()
        self._worker = threading.Thread(target=self._run, daemon=True)
        self._worker.start()

    # ---- public API ----

    def capture_exception(self, error: BaseException, endpoint: Optional[str] = None,
                           user_hash: Optional[str] = None, extra: Optional[Dict[str, Any]] = None):
        try:
            event = {
                "api_key": self.api_key,
                "exception_type": type(error).__name__,
                "message": str(error),
                "stack_trace": "".join(traceback.format_exception(type(error), error, error.__traceback__)),
                "endpoint": endpoint,
                "environment": self.environment,
                "app_version": self.app_version,
                "user_hash": user_hash,
                "metadata": _redact({
                    "python_version": platform.python_version(),
                    "platform": platform.platform(),
                    **(extra or {}),
                }),
            }
            self._queue.put_nowait(event)
        except Exception:
            # Never let SDK errors propagate into the host app.
            pass

    def flush(self, timeout: float = 5.0):
        """Block until the queue drains or timeout elapses."""
        start = time.time()
        while not self._queue.empty() and time.time() - start < timeout:
            time.sleep(0.1)

    def close(self):
        self._stop.set()
        self._worker.join(timeout=2.0)

    # ---- internals ----

    def _run(self):
        while not self._stop.is_set():
            batch = []
            try:
                while len(batch) < self._max_batch:
                    batch.append(self._queue.get_nowait())
            except queue.Empty:
                pass

            for event in batch:
                self._send(event)

            time.sleep(self._flush_interval)

    def _send(self, event: dict, retries: int = 3):
        data = json.dumps(event).encode("utf-8")
        req = urllib.request.Request(
            f"{self.base_url}/ingest/error",
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        for attempt in range(retries):
            try:
                with urllib.request.urlopen(req, timeout=5) as resp:
                    resp.read()
                return
            except (urllib.error.URLError, TimeoutError):
                time.sleep(0.5 * (attempt + 1))
        # Final failure: silently drop rather than crash the host app.
        # A production SDK would spool to local disk for offline handling.
