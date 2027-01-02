"""Postgres behind the conversations.

Two things have to survive a restart for a chat to continue: what the model
remembers (the LangGraph checkpointer) and what the browser shows (the session
turns). Both live here, on one connection pool.

Quaerium's own ``checkpointer`` holds a single connection for the life of the
process: after a Postgres restart every chat would fail until the pod restarted
too. The pool checks a connection before handing it out and replaces dead ones.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, AsyncIterator

from quaerium.agents import Turn, build_session_store, checkpointer, get_logger
from quaerium.agents.checkpointer import build_serde

logger = get_logger(__name__)

# One statement each: the pool prepares everything, and Postgres prepares only single statements.
_SCHEMA = (
    """
    CREATE TABLE IF NOT EXISTS jarvis_turns (
        id          BIGSERIAL PRIMARY KEY,
        session_id  TEXT NOT NULL,
        turn        JSONB NOT NULL,
        at          TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS jarvis_turns_session_idx ON jarvis_turns(session_id, id)",
)


class PostgresSessionStore:
    """The visible user/assistant turns of each session, kept until cleared.

    Args:
        pool: An open ``psycopg_pool.AsyncConnectionPool`` with ``dict_row`` and autocommit.
            The caller closes it.
    """

    def __init__(self, pool: Any) -> None:
        self._pool = pool

    async def setup(self) -> None:
        async with self._pool.connection() as conn:
            for statement in _SCHEMA:
                await conn.execute(statement)

    async def append(self, session_id: str, turn: Turn) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "INSERT INTO jarvis_turns (session_id, turn) VALUES (%s, %s::jsonb)",
                (session_id, turn.model_dump_json()),
            )

    async def history(self, session_id: str, *, limit: int = 20) -> list[Turn]:
        """The last ``limit`` turns, oldest first."""
        async with self._pool.connection() as conn:
            cursor = await conn.execute(
                "SELECT turn FROM jarvis_turns WHERE session_id = %s ORDER BY id DESC LIMIT %s",
                (session_id, limit),
            )
            rows = await cursor.fetchall()
        return [Turn(**row["turn"]) for row in reversed(rows)]

    async def clear(self, session_id: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute("DELETE FROM jarvis_turns WHERE session_id = %s", (session_id,))

    async def sessions(self) -> list[dict[str, Any]]:
        async with self._pool.connection() as conn:
            cursor = await conn.execute("""
                SELECT session_id AS id, count(*) AS turns, max(at) AS last_at,
                       (array_agg(turn->>'content' ORDER BY id) FILTER (WHERE turn->>'role' = 'user'))[1] AS title
                FROM jarvis_turns GROUP BY session_id ORDER BY session_id
                """)
            rows = await cursor.fetchall()
        return [row | {"last_at": row["last_at"].isoformat(), "title": (row["title"] or "")[:60]} for row in rows]

    async def aclose(self) -> None:
        return None


@asynccontextmanager
async def conversation_stores(
    database_url: str | None, redis_url: str | None, *, prefix: str, ttl: int, legacy_modules: list[str]
) -> AsyncIterator[tuple[Any, Any]]:
    """Yield ``(checkpointer, session store)``.

    The checkpointer is on Postgres when ``database_url`` is set, in memory
    otherwise. The turns are on Redis when ``redis_url`` is set, else on
    Postgres, else in memory.
    """
    if not database_url:
        sessions = build_session_store(redis_url, prefix=prefix, ttl=ttl)
        try:
            async with checkpointer(None, legacy_modules=legacy_modules) as saver:
                yield saver, sessions
        finally:
            await sessions.aclose()
        return

    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from psycopg.rows import dict_row
    from psycopg_pool import AsyncConnectionPool

    pool: Any = AsyncConnectionPool(
        database_url,
        min_size=1,
        max_size=4,
        open=False,
        check=AsyncConnectionPool.check_connection,
        # What AsyncPostgresSaver requires of the connections it is given.
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
    )
    try:
        await pool.open(wait=True, timeout=15)
        saver = AsyncPostgresSaver(pool, serde=build_serde(legacy_modules=legacy_modules))
        await saver.setup()
        if redis_url:
            store: Any = build_session_store(redis_url, prefix=prefix, ttl=ttl)
        else:
            store = PostgresSessionStore(pool)
            await store.setup()
        logger.info("conversations.postgres", turns="redis" if redis_url else "postgres")
        try:
            yield saver, store
        finally:
            await store.aclose()
    finally:
        await pool.close()


__all__ = ["PostgresSessionStore", "conversation_stores"]
