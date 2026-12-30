"""Stale-while-revalidate: answer with the last value, refresh it in the background.

The delivery page asks GitHub about fifty questions whose answers change a few
times a day. Waiting for all of them on every page load is what made the console
feel slow, so each answer is kept here and a caller waits only for the ones
nobody has asked before.

In memory on purpose: the backend is one replica with one process, so a shared
store would add a dependency and no benefit. A restart empties it; the lifespan
warms it again.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, TypeVar

from quaerium.agents import get_logger

logger = get_logger(__name__)

T = TypeVar("T")


@dataclass
class _Entry:
    value: Any
    at: float


class SWRCache:
    """Values by key, each refreshed at most once at a time.

    Args:
        ttl: Seconds a value counts as fresh. An older one is still returned,
            and starts a refresh.
        max_entries: The oldest entries are dropped past this many.
        clock: Replace the monotonic clock. Used by tests.
    """

    def __init__(self, ttl: float, *, max_entries: int = 512, clock: Callable[[], float] = time.monotonic) -> None:
        self._ttl = ttl
        self._max = max_entries
        self._clock = clock
        self._entries: dict[str, _Entry] = {}
        self._running: dict[str, asyncio.Task[Any]] = {}

    @property
    def refreshing(self) -> bool:
        """Whether a refresh is in flight, so a newer answer is seconds away."""
        return bool(self._running)

    async def get(self, key: str, fetch: Callable[[], Awaitable[T]], *, force: bool = False) -> T:
        """Return the value for ``key``, waiting only when there is none yet or ``force`` is set.

        A failure with no value to fall back on raises. A failed background
        refresh is logged and the previous value stays.
        """
        entry = self._entries.get(key)
        if entry is not None and not force:
            if self._clock() - entry.at >= self._ttl:
                self._refresh(key, fetch)
            value: T = entry.value
            return value
        # shield: one browser going away must not cancel the fetch others wait on.
        result: T = await asyncio.shield(self._refresh(key, fetch))
        return result

    def put(self, key: str, value: Any) -> None:
        """Store an answer known without asking, such as what was just written."""
        self._entries.pop(key, None)
        self._entries[key] = _Entry(value, self._clock())
        while len(self._entries) > self._max:
            self._entries.pop(next(iter(self._entries)))

    def forget(self, *keys: str) -> None:
        """Drop answers a write has made wrong, and whatever is being fetched for them."""
        for key in keys:
            self._entries.pop(key, None)
            self._running.pop(key, None)

    def _refresh(self, key: str, fetch: Callable[[], Awaitable[T]]) -> asyncio.Task[T]:
        running = self._running.get(key)
        if running is not None:
            return running

        async def run() -> T:
            value = await fetch()
            # Not when it was forgotten meanwhile: the answer is from before the change.
            if self._running.get(key) is asyncio.current_task():
                self.put(key, value)
            return value

        task = asyncio.create_task(run())
        self._running[key] = task
        task.add_done_callback(lambda done: self._finished(key, done))
        return task

    def _finished(self, key: str, task: asyncio.Task[Any]) -> None:
        if self._running.get(key) is task:
            del self._running[key]
        # Reading the exception also marks it retrieved: nobody awaits a background refresh.
        if not task.cancelled() and (exc := task.exception()) is not None:
            logger.warning("cache.refresh_failed", key=key, error=str(exc))

    async def aclose(self) -> None:
        """Cancel the refreshes in flight."""
        tasks = list(self._running.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


__all__ = ["SWRCache"]
