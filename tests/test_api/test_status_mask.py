"""What the mask on the status page is drawn from: each app's health now, and the last 24 hours."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest

from jarvis.api.app import create_app
from jarvis.api.routers import status
from jarvis.core.console import ContainerView, PodDetail
from jarvis.core.types import ArgoAppStatus, NodeStatus
from jarvis.exceptions import ConfigurationError, UpstreamError
from jarvis.tools import prometheus

LONG_AGO = datetime(2026, 12, 1, tzinfo=UTC)


def _app(name: str, health: str = "Healthy", path: str = "", namespace: str | None = None) -> ArgoAppStatus:
    return ArgoAppStatus(
        name=name, sync="Synced", health=health, path=path or f"apps/{name}", namespace=namespace or name
    )


def _pod(namespace: str, phase: str = "Running", created: datetime = LONG_AGO, **extra: Any) -> PodDetail:
    return PodDetail(namespace=namespace, name=f"{namespace}-{phase}", phase=phase, created_at=created, **extra)


def _states(apps: list[ArgoAppStatus], pods: list[PodDetail], nodes: list[NodeStatus] | None = None) -> dict[str, str]:
    return {a.name: a.state for a in status._app_health(apps, pods, nodes or [])}


class TestAppHealth:
    def test_down_only_when_nothing_in_it_works(self) -> None:
        apps = [_app("web"), _app("half"), _app("fine")]
        pods = [_pod("web", "Pending"), _pod("half"), _pod("half", "Pending"), _pod("fine")]
        assert _states(apps, pods) == {"fine": "ok", "half": "hurt", "web": "down", "platform": "ok"}

    def test_finished_jobs_do_not_count(self) -> None:
        pods = [_pod("web", "Succeeded"), _pod("web", "Pending")]
        assert _states([_app("web")], pods)["web"] == "down"
        assert _states([_app("web")], [_pod("web", "Succeeded")])["web"] == "ok"

    def test_a_pod_that_is_just_starting_is_not_an_outage(self) -> None:
        now = datetime.now(UTC)
        assert _states([_app("web")], [_pod("web", "Pending", now)])["web"] == "ok"
        assert _states([_app("web")], [_pod("web", "Failed", now)])["web"] == "down"
        assert _states([_app("web")], [_pod("web", "Pending", now, reason="ImagePullBackOff")])["web"] == "down"

    def test_argocd_can_say_no_when_the_pods_look_well(self) -> None:
        assert _states([_app("web", "Degraded")], [_pod("web")])["web"] == "hurt"
        assert _states([_app("web", "Missing")], [])["web"] == "down"

    def test_what_is_not_an_app_is_the_platform(self) -> None:
        apps = [_app("web"), _app("postgres", path="platform/postgres", namespace="databases")]
        assert _states(apps, [_pod("web"), _pod("databases"), _pod("databases", "Pending")]) == {
            "web": "ok",
            "platform": "hurt",
        }
        assert _states(apps, [_pod("web")], [NodeStatus(name="um790", ready=False)])["platform"] == "hurt"

    def test_a_pod_is_ready_only_with_all_its_containers(self) -> None:
        pod = _pod("web", containers=[ContainerView(name="web", image="web:1", ready=False)])
        [web, _] = status._app_health([_app("web")], [pod], [])
        assert (web.state, web.pods, web.pods_ready) == ("down", 1, 0)


@pytest.fixture
async def api() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app()
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            yield client


class _Prometheus:
    """Answers with what Prometheus knew two hours ago, and nothing since."""

    async def query_range(self, promql: str, *, start: datetime, end: datetime, step: str) -> list[dict[str, Any]]:
        assert step == "5m" and start.minute == 0 and end - start < timedelta(hours=24)
        first = start.timestamp()
        if promql.startswith("count("):
            return [{"metric": {}, "values": [[first + 300 * i, "9"] for i in range(12 * 22)]}]
        return [{"metric": {"namespace": "tickup"}, "values": [[first + 3600 + 300 * i, "1"] for i in range(15)]}]


class TestHistory:
    async def test_hours_of_the_day(self, api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(prometheus.provider, "get", _Prometheus)
        hours = (await api.get("/api/status/history")).json()["hours"]
        assert len(hours) == 24
        assert [h["down"] for h in hours[:4]] == [{}, {"tickup": 60}, {"tickup": 15}, {}]
        # No reading is not the same as no trouble.
        assert [h["known"] for h in hours] == [True] * 22 + [False] * 2

    async def test_without_prometheus_there_is_no_past(
        self, api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        def unconfigured() -> None:
            raise ConfigurationError("prometheus is not configured")

        monkeypatch.setattr(prometheus.provider, "get", unconfigured)
        response = await api.get("/api/status/history")
        assert response.status_code == 200 and response.json()["hours"] == []

    async def test_a_dead_prometheus_is_an_error(self, api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
        class Dead:
            async def query_range(self, *_: Any, **__: Any) -> list[Any]:
                raise UpstreamError("prometheus", "connection refused")

        monkeypatch.setattr(prometheus.provider, "get", Dead)
        assert (await api.get("/api/status/history")).status_code >= 500
