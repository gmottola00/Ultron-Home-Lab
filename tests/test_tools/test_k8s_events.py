"""Events are cut after sorting: the API server's own limit is not "the latest"."""

from __future__ import annotations

import json
from typing import Any

import pytest

from jarvis.exceptions import UpstreamError
from jarvis.settings import Settings
from jarvis.tools.k8s.client import K8sClient


class Response:
    reason = "Forbidden"

    def __init__(self, status: int, items: list[dict[str, Any]]) -> None:
        self.status, self._items = status, items

    async def read(self) -> bytes:
        return json.dumps({"items": self._items}).encode()


def client(monkeypatch: pytest.MonkeyPatch, response: Response) -> K8sClient:
    class Core:
        async def list_event_for_all_namespaces(self, **kwargs: Any) -> Response:
            assert kwargs == {"_preload_content": False}
            return response

    async def core(self: K8sClient) -> Core:
        return Core()

    monkeypatch.setattr(K8sClient, "_core", core)
    return K8sClient(Settings())


def event(name: str, **when: Any) -> dict[str, Any]:
    return {"metadata": {"namespace": "a"}, "involvedObject": {"kind": "Pod", "name": name}, "message": None, **when}


async def test_the_limit_keeps_the_newest(monkeypatch: pytest.MonkeyPatch) -> None:
    items = [
        event("old", lastTimestamp="2026-12-30T08:00:00Z"),
        event("new", lastTimestamp=None, eventTime="2026-12-30T10:00:00.5Z"),
        event("mid", lastTimestamp="2026-12-30T09:00:00Z"),
    ]
    found = await client(monkeypatch, Response(200, items)).list_events("all", limit=2)
    assert [e["object"] for e in found] == ["Pod/new", "Pod/mid"]
    assert found[0]["count"] == 1


async def test_a_refusal_is_an_error_not_an_empty_list(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(UpstreamError):
        await client(monkeypatch, Response(403, [])).list_events("all")
