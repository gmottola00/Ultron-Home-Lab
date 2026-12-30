"""Conditional GETs: ask GitHub "has this changed?" instead of "send it again".

An authorized request answered with ``304 Not Modified`` does not count against
GitHub's hourly limit, so re-checking what has not moved is free. The server is
still asked every time: this never returns something GitHub did not just confirm.
"""

from __future__ import annotations

from collections import OrderedDict
from typing import Any

import httpx

MAX_ENTRIES = 512


class ConditionalGet:
    """Remembers the last response of each URL by its ``ETag``."""

    def __init__(self, client: httpx.AsyncClient) -> None:
        self._client = client
        self._seen: OrderedDict[str, tuple[str, httpx.Response]] = OrderedDict()

    async def get(self, path: str, *, params: dict[str, Any] | None = None) -> httpx.Response:
        """GET ``path``; when the server says 304, return the response it confirms."""
        key = str(httpx.URL(path, params=params or {}))
        known = self._seen.get(key)
        headers = {"If-None-Match": known[0]} if known else None
        response = await self._client.get(path, params=params, headers=headers)
        if known and response.status_code == 304:
            self._seen.move_to_end(key)
            return known[1]
        etag = response.headers.get("etag")
        if response.status_code == 200 and etag:
            self._seen[key] = (etag, response)
            self._seen.move_to_end(key)
            while len(self._seen) > MAX_ENTRIES:
                self._seen.popitem(last=False)
        return response


__all__ = ["ConditionalGet"]
