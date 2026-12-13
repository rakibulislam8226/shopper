"""Idempotency middleware: a repeated write runs once. Redis and the token
check are replaced by in-memory stubs — no services required."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.core import idempotency


class FakeRedis:
    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.fail = False

    async def set(self, key: str, value: str, nx: bool = False, ex: int | None = None) -> bool:
        if self.fail:
            raise ConnectionError("redis down")
        if nx and key in self.store:
            return False
        self.store[key] = value
        return True

    async def get(self, key: str) -> str | None:
        return self.store.get(key)

    async def delete(self, key: str) -> int:
        return 1 if self.store.pop(key, None) is not None else 0


@pytest.fixture
def redis(monkeypatch: pytest.MonkeyPatch) -> FakeRedis:
    fake = FakeRedis()
    monkeypatch.setattr(idempotency, "redis_client", fake)
    monkeypatch.setattr(idempotency, "_user_subject", lambda request: "user-1")
    return fake


@pytest.fixture
def client(redis: FakeRedis) -> tuple[TestClient, dict[str, int]]:
    calls = {"count": 0}
    app = FastAPI()
    app.middleware("http")(idempotency.idempotency_middleware)

    @app.post("/sales")
    async def create_sale(payload: dict[str, Any]) -> dict[str, Any]:
        calls["count"] += 1
        if payload.get("fail"):
            raise HTTPException(status_code=409, detail="out of stock")
        return {"sale": calls["count"]}

    return TestClient(app), calls


KEY = {"Idempotency-Key": "3f0c2a8e-1111-4c1e-9a77-000000000001"}


def test_repeat_with_same_key_replays_without_running_again(client) -> None:
    http, calls = client
    first = http.post("/sales", json={"qty": 1}, headers=KEY)
    second = http.post("/sales", json={"qty": 1}, headers=KEY)

    assert first.status_code == second.status_code == 200
    assert first.json() == second.json() == {"sale": 1}
    assert calls["count"] == 1
    assert second.headers[idempotency.REPLAYED_HEADER] == "true"


def test_without_key_every_request_runs(client) -> None:
    http, calls = client
    http.post("/sales", json={"qty": 1})
    http.post("/sales", json={"qty": 1})
    assert calls["count"] == 2


def test_same_key_with_different_body_is_rejected(client) -> None:
    http, calls = client
    http.post("/sales", json={"qty": 1}, headers=KEY)
    response = http.post("/sales", json={"qty": 2}, headers=KEY)
    assert response.status_code == 422
    assert calls["count"] == 1


def test_request_still_running_returns_conflict(client, redis: FakeRedis) -> None:
    http, calls = client
    fingerprint = None
    # Run once to learn the fingerprint, then put the key back into "pending".
    http.post("/sales", json={"qty": 1}, headers=KEY)
    for key, value in list(redis.store.items()):
        fingerprint = value.split('"fp": "')[1].split('"')[0]
        redis.store[key] = f'{{"state": "pending", "fp": "{fingerprint}"}}'

    response = http.post("/sales", json={"qty": 1}, headers=KEY)
    assert response.status_code == 409
    assert calls["count"] == 1


def test_failed_request_releases_the_key(client, redis: FakeRedis) -> None:
    http, calls = client
    assert http.post("/sales", json={"fail": True}, headers=KEY).status_code == 409
    assert redis.store == {}
    assert http.post("/sales", json={"fail": True}, headers=KEY).status_code == 409
    assert calls["count"] == 2


def test_invalid_key_is_rejected(client) -> None:
    http, calls = client
    response = http.post("/sales", json={}, headers={"Idempotency-Key": "bad key!"})
    assert response.status_code == 400
    assert calls["count"] == 0


def test_redis_down_runs_the_request_unguarded(client, redis: FakeRedis) -> None:
    http, calls = client
    redis.fail = True
    assert http.post("/sales", json={"qty": 1}, headers=KEY).status_code == 200
    assert calls["count"] == 1
