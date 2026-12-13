"""F4: transient failures answer 503, Redis outages don't take the API down,
and a 500 still carries its request id."""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy.exc import DBAPIError
from starlette.requests import Request

from app.core import rate_limit
from app.core.exceptions import db_error_handler, redis_error_handler


class _PgError(Exception):
    def __init__(self, sqlstate: str) -> None:
        super().__init__(sqlstate)
        self.sqlstate = sqlstate


def _request(path: str = "/api/x") -> Request:
    return Request({"type": "http", "method": "GET", "path": path, "headers": []})


def _body(response: Any) -> dict[str, Any]:
    return dict(json.loads(response.body))


@pytest.mark.parametrize("sqlstate", ["55P03", "57014", "08006", "53300", "57P03"])
async def test_transient_db_errors_are_503(sqlstate: str) -> None:
    exc = DBAPIError("stmt", {}, _PgError(sqlstate))
    response = await db_error_handler(_request(), exc)
    assert response.status_code == 503
    assert response.headers["Retry-After"] == "2"


async def test_other_db_errors_stay_500() -> None:
    response = await db_error_handler(_request(), DBAPIError("stmt", {}, _PgError("XX000")))
    assert response.status_code == 500


async def test_redis_outage_on_a_redis_hard_path_is_503() -> None:
    response = await redis_error_handler(_request(), RedisConnectionError("down"))
    assert response.status_code == 503
    assert _body(response)["status"] is False


async def test_rate_limit_fails_open_when_redis_is_down(monkeypatch: pytest.MonkeyPatch) -> None:
    async def broken(*_: Any, **__: Any) -> Any:
        raise RedisConnectionError("down")

    monkeypatch.setattr(rate_limit.redis_client, "eval", broken)
    await rate_limit.enforce_rate_limit(_request())  # must not raise


@pytest.fixture
def boom_route() -> Iterator[str]:
    from app.main import app

    path = "/api/__test_boom"

    async def boom() -> None:
        raise RuntimeError("boom")

    app.add_api_route(path, boom)
    route = app.router.routes.pop()
    app.router.routes.insert(0, route)  # ahead of the SPA catch-all
    try:
        yield path
    finally:
        app.router.routes.remove(route)


async def test_unhandled_error_is_500_with_request_id(
    boom_route: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.main import app

    async def allow(*_: Any, **__: Any) -> int:
        return 1

    monkeypatch.setattr(rate_limit.redis_client, "eval", allow)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as client:
        res = await client.get(boom_route, headers={"X-Request-ID": "req-123"})
    assert res.status_code == 500
    assert res.headers["X-Request-ID"] == "req-123"
    assert res.json()["message"] == "Internal server error"
    assert "boom" not in res.text
