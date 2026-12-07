"""Caps on model calls for the co-op assistant (P06-owned).

The OpenRouter key belongs to the school, not to the person running the app, and the app can be reached
through a public tunnel link, so anyone with the link could spend it. These limits apply to model calls
only: retrieval answers (approved text) are never limited. When a limit is reached, the assistant shows the
approved text instead (router.ask).

Settings (environment variables, read on every call so an operator or a test can change them):
- ASSISTANT_LLM=off            never call the model (kill switch), even when a key is present
- ASSISTANT_LLM_PER_MINUTE=8   model calls per visitor in any 60 seconds
- ASSISTANT_LLM_DAILY_CAP=300  model calls per day for the whole site; resets at local midnight (real date,
                               never the demo date)

The counters live in memory, so run one uvicorn worker (scripts/serve.sh does). A restart resets them; the
credit limit on the key in the OpenRouter dashboard is the hard stop behind them.
"""
import ipaddress
import os
import threading
import time
from collections import deque
from datetime import date

DEFAULT_PER_MINUTE = 8
DEFAULT_DAILY_CAP = 300
WINDOW_SECONDS = 60.0


def enabled() -> bool:
    """False when ASSISTANT_LLM is off/0/false/no."""
    return os.environ.get("ASSISTANT_LLM", "on").strip().lower() not in ("off", "0", "false", "no")


def _setting(name: str, default: int) -> int:
    try:
        return max(0, int(os.environ.get(name, "").strip()))
    except ValueError:
        return default


def per_minute() -> int:
    return _setting("ASSISTANT_LLM_PER_MINUTE", DEFAULT_PER_MINUTE)


def daily_cap() -> int:
    return _setting("ASSISTANT_LLM_DAILY_CAP", DEFAULT_DAILY_CAP)


class Limiter:
    """Per-visitor rolling minute plus a site-wide daily count. Thread-safe, because FastAPI runs sync
    endpoints in a thread pool. `clock` and `today` can be replaced in tests."""

    def __init__(self, clock=time.monotonic, today=date.today):
        self._clock = clock
        self._today = today
        self._lock = threading.Lock()
        self._recent: dict[str, deque] = {}
        self._day = today()
        self._count = 0

    def reset(self) -> None:
        with self._lock:
            self._recent = {}
            self._day = self._today()
            self._count = 0

    def acquire(self, client: str) -> str | None:
        """Count one model call for `client`. Returns None when it may go ahead, otherwise the reason it may
        not. Attempts are counted, not successes: a failing model still costs a call."""
        with self._lock:
            today = self._today()
            if today != self._day:
                self._recent, self._day, self._count = {}, today, 0
            cap = daily_cap()
            if self._count >= cap:
                return f"the daily limit of {cap} model answers is reached"
            now = self._clock()
            window = self._recent.setdefault(client, deque())
            while window and now - window[0] >= WINDOW_SECONDS:
                window.popleft()
            limit = per_minute()
            if len(window) >= limit:
                return f"the limit of {limit} model answers per minute is reached"
            window.append(now)
            self._count += 1
            return None

    def usage(self) -> dict:
        with self._lock:
            calls = self._count if self._today() == self._day else 0
        return {"llm_calls_today": calls, "daily_cap": daily_cap(), "per_minute": per_minute()}


def client_key(request) -> str:
    """Who is asking, for the per-minute limit.

    Behind the Cloudflare tunnel (or any proxy on the same machine) requests arrive from the loopback address,
    so only then are the proxy's headers trusted: CF-Connecting-IP first, otherwise the right-most
    X-Forwarded-For entry (entries further left are whatever the visitor sent). uvicorn usually rewrites the
    client address from X-Forwarded-For already; this is the fallback when it does not.
    """
    peer = request.client.host if request.client else ""
    try:
        loopback = ipaddress.ip_address(peer).is_loopback
    except ValueError:  # e.g. "testclient"
        loopback = False
    if loopback:
        forwarded = request.headers.get("cf-connecting-ip", "").strip()
        if not forwarded:
            chain = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
            forwarded = chain[-1] if chain else ""
        if forwarded:
            return forwarded
    return peer or "unknown"
