"""Real Postgres + the real app, for tests that must cross the HTTP and SQL layers.

The ``<name>_test`` database (see ``tests/conftest.py``) is dropped, recreated
and migrated once per run. When Postgres is unreachable the suite is skipped,
so the unit tests still run anywhere.
"""

from __future__ import annotations

import asyncio
import sys
from collections.abc import AsyncIterator
from pathlib import Path

import asyncpg
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.config import settings

ROOT = Path(__file__).resolve().parents[2]


async def _recreate_database() -> None:
    name = settings.postgres_db
    assert name.endswith("_test"), f"refusing to drop non-test database {name!r}"
    try:
        conn = await asyncpg.connect(
            host=settings.postgres_host,
            port=settings.postgres_port,
            user=settings.postgres_user,
            password=settings.postgres_password,
            database="postgres",
            timeout=3,
        )
    except (OSError, asyncpg.PostgresError) as exc:
        pytest.skip(f"Postgres not reachable: {exc}")
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{name}"')
    finally:
        await conn.close()


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def database() -> AsyncIterator[None]:
    await _recreate_database()
    # A subprocess, because alembic's env.py runs its own event loop. It
    # inherits POSTGRES_DB, so it migrates the test database.
    proc = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "alembic",
        "upgrade",
        "head",
        cwd=ROOT,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    output, _ = await proc.communicate()
    assert proc.returncode == 0, output.decode()
    yield
    from app.db.session import engine

    await engine.dispose()


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def client(database: None) -> AsyncIterator[AsyncClient]:
    from app.main import app

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http
