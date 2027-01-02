"""Conversations across restarts, against a real Postgres.

Set ``JARVIS_TEST_DATABASE_URL`` to run them; CI does. A "restart" is the real
application torn down and built again on the same database.
"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator

import httpx
import pytest
from quaerium.agents import RiskLevel
from quaerium.agents.testing import ScriptedLLM

from jarvis.api.app import create_app
from jarvis.settings import Settings, get_settings
from tests.test_api.test_endpoints import names, read_sse

DSN = os.environ.get("JARVIS_TEST_DATABASE_URL", "")
needs_postgres = pytest.mark.skipif(not DSN, reason="JARVIS_TEST_DATABASE_URL is not set")


@asynccontextmanager
async def running(*script: Any) -> AsyncIterator[tuple[httpx.AsyncClient, ScriptedLLM]]:
    """One life of the backend, from startup to shutdown."""
    llm = ScriptedLLM(list(script))
    app = create_app(llm=llm)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test", timeout=30) as http:
            yield http, llm


@pytest.fixture
def database(monkeypatch: pytest.MonkeyPatch) -> None:
    # The form `make pg-user` writes in Home-Lab-Infra.
    monkeypatch.setenv("JARVIS_DATABASE_URL", DSN.replace("postgresql://", "postgresql+psycopg://"))
    monkeypatch.setenv("JARVIS_REDIS_URL", "")
    get_settings.cache_clear()


def test_sqlalchemy_url_becomes_a_libpq_one() -> None:
    assert Settings(database_url="postgresql+psycopg://u:p@h:5432/d").database_url == "postgresql://u:p@h:5432/d"
    assert Settings(database_url="postgresql://u:p@h/d").database_url == "postgresql://u:p@h/d"
    assert Settings(database_url=None).database_url is None


@needs_postgres
async def test_a_chat_continues_after_a_restart(database: None) -> None:
    async with running(ScriptedLLM.say("Ciao Gianni!")) as (client, _):
        session = (await client.post("/api/sessions")).json()["session_id"]
        await read_sse(client, "/api/chat", {"session_id": session, "message": "mi chiamo Gianni"})

    async with running(ScriptedLLM.say("Gianni.")) as (client, llm):
        turns = (await client.get(f"/api/sessions/{session}")).json()["turns"]
        assert [(t["role"], t["content"]) for t in turns] == [
            ("user", "mi chiamo Gianni"),
            ("assistant", "Ciao Gianni!"),
        ]
        listed = {s["id"]: s for s in (await client.get("/api/sessions")).json()}[session]
        assert (listed["turns"], listed["title"]) == (2, "mi chiamo Gianni")

        await read_sse(client, "/api/chat", {"session_id": session, "message": "come mi chiamo?"})
        assert "mi chiamo Gianni" in str(llm.requests[-1])


@needs_postgres
async def test_an_approval_can_be_given_after_a_restart(database: None) -> None:
    async with running(ScriptedLLM.call("github__merge_pr", {"number": 12}, risk=RiskLevel.DESTRUCTIVE)) as (client, _):
        session = (await client.post("/api/sessions")).json()["session_id"]
        events = await read_sse(client, "/api/chat", {"session_id": session, "message": "mergia la PR 12"})
        run_id = events[-1][1]["run_id"]

    async with running(ScriptedLLM.say("Merged.")) as (client, _):
        assert (await client.get(f"/api/sessions/{session}")).json()["pending_approval"]["args"] == {"number": 12}
        resumed = await read_sse(client, f"/api/approvals/{run_id}", {"session_id": session, "approved": True})
        assert names(resumed) == ["tool_call", "tool_result", "token", "done"]


@needs_postgres
async def test_a_chat_survives_a_postgres_restart(database: None) -> None:
    import psycopg

    async with running(ScriptedLLM.say("uno"), ScriptedLLM.say("due")) as (client, _):
        session = (await client.post("/api/sessions")).json()["session_id"]
        await read_sse(client, "/api/chat", {"session_id": session, "message": "primo"})

        # What the backend sees when Postgres goes away and comes back: every connection dead.
        async with await psycopg.AsyncConnection.connect(DSN, autocommit=True) as admin:
            await admin.execute(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity"
                " WHERE datname = current_database() AND pid <> pg_backend_pid()"
            )

        events = await read_sse(client, "/api/chat", {"session_id": session, "message": "secondo"})
        assert names(events) == ["token", "done"]
