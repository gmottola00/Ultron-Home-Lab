"""The cluster page: every app with its pods and what each uses, whoever does not answer."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from jarvis.api.app import create_app
from jarvis.api.routers import cluster
from jarvis.core.console import PodCondition, PodDetail
from jarvis.exceptions import ConfigurationError, UpstreamError
from jarvis.tools import prometheus
from jarvis.tools.argocd.fake import FakeArgoCDClient
from jarvis.tools.k8s.fake import FakeK8sClient

LONG_AGO = datetime(2026, 12, 1, tzinfo=UTC)


@pytest.fixture
async def api() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app()
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            yield client


async def _view(api: httpx.AsyncClient) -> dict[str, Any]:
    response = await api.get("/api/cluster")
    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    return body


async def test_apps_first_then_what_they_stand_on(api: httpx.AsyncClient) -> None:
    body = await _view(api)
    apps = {a["name"]: a for a in body["apps"]}
    assert not apps["tickup"]["platform"] and not apps["trip-ai"]["platform"]
    platform = [a["platform"] for a in body["apps"]]
    assert platform == sorted(platform)
    assert body["errors"] == {} and body["measured"]


async def test_each_pod_says_what_it_uses(api: httpx.AsyncClient) -> None:
    [tickup] = [a for a in (await _view(api))["apps"] if a["name"] == "tickup"]
    parts = {p["part"]: p for p in tickup["parts"]}
    assert parts["backend"]["memory_bytes"] == 498 * 1024 * 1024 and parts["backend"]["cpu_milli"] == 310
    # It never started: not measured is not the same as nothing used.
    assert parts["web"]["state"] == "bad" and parts["web"]["memory_bytes"] is None
    assert tickup["parts"][0]["part"] == "web" and tickup["since"]


async def test_the_machine(api: httpx.AsyncClient) -> None:
    machine = (await _view(api))["machine"]
    assert (machine["name"], machine["nodes"], machine["ready"], machine["cpu_milli"]) == ("um790", 1, 1, 16_000)
    assert 0 < machine["memory_used_bytes"] < machine["memory_bytes"]
    assert machine["cpu_used_milli"] == 2400


async def test_without_prometheus_the_apps_are_still_there(
    api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unconfigured() -> None:
        raise ConfigurationError("prometheus is not configured")

    monkeypatch.setattr(prometheus.provider, "get", unconfigured)
    body = await _view(api)
    assert body["apps"] and not body["measured"] and body["errors"] == {}
    assert body["machine"]["memory_used_bytes"] is None
    assert all(p["memory_bytes"] is None for a in body["apps"] for p in a["parts"])


async def test_with_argocd_down_nothing_is_called_platform(
    api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def down(self: Any) -> list[Any]:
        raise UpstreamError("argocd", "connection refused")

    monkeypatch.setattr(FakeArgoCDClient, "list_apps", down)
    body = await _view(api)
    assert "argocd" in body["errors"] and body["apps"]
    assert not any(a["platform"] for a in body["apps"])


async def test_with_kubernetes_down_no_app_is_made_up(api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def down(self: Any, namespace: str = "all") -> list[Any]:
        raise UpstreamError("k8s", "connection refused")

    monkeypatch.setattr(FakeK8sClient, "pod_details", down)
    body = await _view(api)
    assert body["apps"] == [] and "pods" in body["errors"]


def _pod(name: str, **extra: Any) -> PodDetail:
    return PodDetail(namespace="web", name=name, phase="Running", created_at=LONG_AGO, **extra)


def test_broken_since_its_pod_stopped_being_ready() -> None:
    stopped = datetime(2026, 12, 30, 9, 50, tzinfo=UTC)
    bad = _pod(
        "web-api-0", owner="StatefulSet/web-api", conditions=[PodCondition(type="Ready", status="False", at=stopped)]
    )
    bad.phase = "Pending"
    app = cluster._spine("web", "web", [bad, _pod("web")], {}, {}, argo="Healthy", platform=False)
    assert app.since == stopped and app.state == "hurt"
    assert [p.part for p in app.parts] == ["api", "web"]
