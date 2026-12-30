"""The two caches between the console and GitHub: stale-while-revalidate, and conditional GETs."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx
import pytest

from jarvis.core.etag import ConditionalGet
from jarvis.core.swr import SWRCache


class Clock:
    now = 0.0

    def __call__(self) -> float:
        return self.now


class Source:
    """Counts its calls and answers with the count, or raises."""

    def __init__(self) -> None:
        self.calls = 0
        self.fail = False

    async def __call__(self) -> int:
        self.calls += 1
        await asyncio.sleep(0)
        if self.fail:
            raise RuntimeError("down")
        return self.calls


async def settle(cache: SWRCache) -> None:
    while cache.refreshing:
        await asyncio.sleep(0)


class TestSWRCache:
    async def test_a_fresh_value_is_not_fetched_again(self) -> None:
        cache, source = SWRCache(60, clock=Clock()), Source()
        assert [await cache.get("k", source) for _ in range(3)] == [1, 1, 1]
        assert source.calls == 1

    async def test_an_old_value_is_returned_while_a_new_one_is_fetched(self) -> None:
        clock, source = Clock(), Source()
        cache = SWRCache(60, clock=clock)
        await cache.get("k", source)
        clock.now = 61

        assert await cache.get("k", source) == 1
        assert cache.refreshing
        await settle(cache)
        assert await cache.get("k", source) == 2

    async def test_concurrent_callers_share_one_fetch(self) -> None:
        cache, source = SWRCache(60), Source()
        assert await asyncio.gather(*(cache.get("k", source) for _ in range(5))) == [1] * 5

    async def test_force_waits_for_a_new_value(self) -> None:
        cache, source = SWRCache(60), Source()
        await cache.get("k", source)
        assert await cache.get("k", source, force=True) == 2

    async def test_a_failed_refresh_keeps_the_last_value(self) -> None:
        clock, source = Clock(), Source()
        cache = SWRCache(60, clock=clock)
        await cache.get("k", source)
        clock.now, source.fail = 61, True
        await cache.get("k", source)
        await settle(cache)
        assert await cache.get("k", source) == 1

    async def test_a_first_failure_raises(self) -> None:
        source = Source()
        source.fail = True
        with pytest.raises(RuntimeError):
            await SWRCache(60).get("k", source)

    async def test_a_caller_that_leaves_does_not_cancel_the_fetch(self) -> None:
        cache, source = SWRCache(60), Source()
        first = asyncio.create_task(cache.get("k", source))
        await asyncio.sleep(0)
        first.cancel()
        assert await cache.get("k", source) == 1
        assert source.calls == 1


class TestConditionalGet:
    async def test_an_unchanged_answer_is_reused_and_a_changed_one_replaces_it(self) -> None:
        current = {"etag": '"a"', "body": [1]}
        seen: list[str | None] = []

        def answer(request: httpx.Request) -> httpx.Response:
            seen.append(request.headers.get("if-none-match"))
            if seen[-1] == current["etag"]:
                return httpx.Response(304)
            return httpx.Response(200, json=current["body"], headers={"etag": str(current["etag"])})

        async with httpx.AsyncClient(transport=httpx.MockTransport(answer), base_url="https://x") as client:
            conditional = ConditionalGet(client)

            async def body() -> Any:
                return (await conditional.get("/r", params={"p": 1})).json()

            assert [await body(), await body()] == [[1], [1]]
            current.update(etag='"b"', body=[2])
            assert await body() == [2]
        assert seen == [None, '"a"', '"a"']


async def test_forget_drops_an_answer_that_was_on_its_way() -> None:
    cache = SWRCache(60)
    gate = asyncio.Event()

    async def before() -> str:
        await gate.wait()
        return "before the change"

    async def after() -> str:
        return "after"

    slow = asyncio.create_task(cache.get("k", before))
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    cache.forget("k")
    assert await cache.get("k", after) == "after"
    gate.set()
    assert await slow == "before the change"
    assert await cache.get("k", before) == "after"
