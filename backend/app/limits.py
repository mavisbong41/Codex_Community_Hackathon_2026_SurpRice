"""Request size and write-rate limits (in-process; one limiter per backend instance)."""

from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException

DEFAULT_MAX_REQUEST_BYTES = 4 * 1024 * 1024  # one XJTU-SY recording as JSON is about 1.4 MB


def max_request_bytes() -> int:
    return int(os.getenv("MAX_REQUEST_BYTES", DEFAULT_MAX_REQUEST_BYTES))


class BodySizeLimit:
    """ASGI middleware: reject bodies over the limit (413), whether or not Content-Length is sent."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        limit = max_request_bytes()
        declared = dict(scope.get("headers") or []).get(b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > limit:
            return await _reject(send, limit)
        received = 0

        async def limited_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise _TooLarge()
            return message

        try:
            await self.app(scope, limited_receive, send)
        except _TooLarge:
            await _reject(send, limit)


class _TooLarge(Exception):
    pass


async def _reject(send, limit: int) -> None:
    body = f'{{"detail":"Request body exceeds {limit} bytes"}}'.encode()
    await send({"type": "http.response.start", "status": 413,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
    await send({"type": "http.response.body", "body": body})


class WriteRateLimiter:
    """Sliding one-minute window per actor. Ingestion keys get a higher allowance for historical replay."""

    def __init__(self):
        self._events: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, per_minute: int) -> None:
        now = time.monotonic()
        with self._lock:
            events = self._events[key]
            while events and now - events[0] > 60:
                events.popleft()
            if len(events) >= per_minute:
                raise HTTPException(status_code=429, detail="Too many write requests; wait a minute and retry",
                                    headers={"Retry-After": "60"})
            events.append(now)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


WRITE_LIMITER = WriteRateLimiter()


def write_rate_per_minute(role: str) -> int:
    if role == "ingest":
        return int(os.getenv("INGEST_RATE_PER_MINUTE", 600))
    return int(os.getenv("WRITE_RATE_PER_MINUTE", 60))
