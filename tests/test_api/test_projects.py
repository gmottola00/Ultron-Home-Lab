"""Projects, through the real app and the in-memory GitHub."""

from __future__ import annotations

from typing import Any, AsyncIterator

import httpx
import pytest
from quaerium.agents.testing import ScriptedLLM

from jarvis.api.app import create_app
from jarvis.api.routers import projects
from jarvis.exceptions import UpstreamError
from jarvis.tools import github
from jarvis.tools.github.fake import FakeGitHubClient

WEEK = "c92dfa1b7e4a05936c81f2d7ab4e60c9518d3f7a"
TICKUP = {"repo": "tickup", "app": "tickup"}


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app(llm=ScriptedLLM([]))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as http:
            yield http


async def listed(client: httpx.AsyncClient) -> dict[str, Any]:
    body = (await client.get("/api/projects")).json()
    return {p["repo"]: p for p in body["projects"]}


async def test_starts_empty_and_suggests_what_the_lab_has(client: httpx.AsyncClient) -> None:
    assert await listed(client) == {}
    body = (await client.get("/api/projects/options")).json()
    assert {r["name"]: r["app"] for r in body["repos"]} == {
        "tickup": "tickup",
        "trip-ai": "trip-ai",
        "Quaerium": "",
        "Vigil": "",
    }
    assert body["apps"] == ["tickup", "trip-ai"]


async def test_create_list_connect_remove(client: httpx.AsyncClient) -> None:
    assert (await client.post("/api/projects", json=[TICKUP, {"repo": "Vigil"}])).status_code == 201
    assert (await client.post("/api/projects", json=[TICKUP])).status_code == 409
    found = await listed(client)
    tickup = found["tickup"]
    assert tickup["commits"][0]["title"] == "Fix the reminder at midnight"
    assert tickup["live_sha"] == "4f5e74971d3a8b6c05e2f9a71c4d8e30b6a91f27"
    assert [c["state"] for c in tickup["commits"][:3]] == ["waiting", "waiting", "live"]
    assert {p["number"]: p["state"] for p in tickup["pulls"]} == {33: "ready", 34: "testing"}
    assert found["Vigil"]["live_sha"] == ""

    options = (await client.get("/api/projects/options")).json()
    assert [r["name"] for r in options["repos"]] == ["trip-ai", "Quaerium"]
    assert options["apps"] == ["trip-ai"]

    assert (await client.patch("/api/projects/Vigil", json={"app": "trip-ai"})).json()["app"] == "trip-ai"
    assert (await client.delete("/api/projects/Vigil")).status_code == 204
    assert (await client.delete("/api/projects/Vigil")).status_code == 404
    assert list(await listed(client)) == ["tickup"]


async def test_a_new_repo_is_created_first(client: httpx.AsyncClient) -> None:
    assert (await client.post("/api/projects", json=[{"repo": "garden-bot", "create_repo": True}])).status_code == 201
    assert (await listed(client))["garden-bot"]["commits"][0]["title"] == "Initial commit"
    taken = await client.post("/api/projects", json=[{"repo": "Vigil", "create_repo": True}])
    assert taken.status_code == 422
    assert "Vigil" not in await listed(client)


async def test_a_token_that_may_not_create_repos_says_what_to_do(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def refused(self: FakeGitHubClient, name: str) -> None:
        raise UpstreamError("github", "Resource not accessible by personal access token", status=403)

    monkeypatch.setattr(FakeGitHubClient, "create_repo", refused)
    response = await client.post("/api/projects", json=[{"repo": "garden-bot", "create_repo": True}])
    assert response.status_code == 403 and "Create it on GitHub" in response.json()["detail"]


@pytest.mark.parametrize(
    "body", [[], [{"repo": "../x"}], [{"repo": "a", "app": "A/b"}], [{"repo": "a"}, {"repo": "A"}]]
)
async def test_bad_projects_are_refused(client: httpx.AsyncClient, body: Any) -> None:
    assert (await client.post("/api/projects", json=body)).status_code == 422


async def test_an_unreadable_list_is_never_written_over(client: httpx.AsyncClient) -> None:
    fake = github.provider.get()
    await fake.create_orphan_branch("Home-Lab-Infra", projects.BRANCH, projects.FILE, "not json", "x")
    assert (await client.get("/api/projects")).status_code == 502
    assert (await client.post("/api/projects", json=[TICKUP])).status_code == 502
    assert (await fake.read_file("Home-Lab-Infra", projects.FILE, ref=projects.BRANCH))[0] == "not json"


async def test_merge_only_what_was_reviewed(client: httpx.AsyncClient) -> None:
    await client.post("/api/projects", json=[TICKUP])
    await listed(client)
    detail = (await client.get("/api/projects/tickup/pulls/33")).json()
    assert detail["state"] == "ready" and detail["files"][0]["additions"] == 52 and "contrast" in detail["body"]

    assert (await client.post("/api/projects/tickup/pulls/33/merge", json={"sha": "0" * 40})).status_code == 409
    done = await client.post("/api/projects/tickup/pulls/33/merge", json={"sha": detail["sha"]})
    assert done.status_code == 200
    tickup = (await listed(client))["tickup"]
    assert [p["number"] for p in tickup["pulls"]] == [34]
    assert tickup["commits"][0]["title"] == "Dark mode for the calendar"


async def test_only_projects_can_be_merged(client: httpx.AsyncClient) -> None:
    response = await client.post("/api/projects/Home-Lab-Infra/pulls/12/merge", json={"sha": "a" * 40})
    assert response.status_code == 404


async def test_going_live_changes_the_pin_through_a_pull_request(client: httpx.AsyncClient) -> None:
    await client.post("/api/projects", json=[TICKUP])
    done = await client.post("/api/projects/tickup/live", json={"sha": WEEK})
    assert done.status_code == 200 and "/pull/" in done.json()["url"]
    text, _ = await github.provider.get().read_file("Home-Lab-Infra", "apps/tickup/kustomization.yaml")
    assert text.count(f"newTag: {WEEK}") == 2
    assert "Do not edit newTag by hand" in text

    assert (await listed(client))["tickup"]["moving"] is True
    assert (await client.post("/api/projects/tickup/live", json={"sha": WEEK})).status_code == 409


async def test_no_version_without_an_app_or_a_build(client: httpx.AsyncClient) -> None:
    await client.post("/api/projects", json=[TICKUP, {"repo": "Vigil"}])
    assert (await client.post("/api/projects/Vigil/live", json={"sha": WEEK})).status_code == 409
    assert (await client.post("/api/projects/tickup/live", json={"sha": "5" * 40})).status_code == 409


async def test_an_app_named_after_a_project_connects_itself(client: httpx.AsyncClient) -> None:
    await client.post("/api/projects", json=[{"repo": "tickup"}, {"repo": "trip-ai", "library": True}])
    found = await listed(client)
    assert found["tickup"]["app"] == "tickup" and found["tickup"]["live_sha"]
    assert found["trip-ai"]["app"] == ""
