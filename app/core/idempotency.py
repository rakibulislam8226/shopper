"""Idempotent writes: a repeated request must not run twice.

A client sends ``Idempotency-Key: <uuid>`` on a write (checkout, stock in,
payments, ...). The key stays the same for one user intent, so a double click,
a lost response or a retry reaches the server with the *same* key:

* first time  -> the request runs; a 2xx result is stored for 24 hours
* again, done -> the stored result is replayed and nothing runs again
* again, still running -> 409, so two copies never run side by side
* same key, different body or endpoint -> 422 (a client bug, not a retry)

A non-2xx result is not stored: the key is released so the user can fix the
input and try again. Keys are scoped to the authenticated user, so one user
can never see another's stored response. If Redis is unavailable the request
simply runs without the guard (logged), rather than failing every write.
"""

from __future__ import annotations

import hashlib
import json
import re

from fastapi import Request, status
from starlette.middleware.base import RequestResponseEndpoint
from starlette.responses import Response

from app.core.logging import get_logger
from app.core.response import error_response
from app.core.security import decode_token
from app.redis.client import redis_client

logger = get_logger(__name__)

HEADER = "Idempotency-Key"
REPLAYED_HEADER = "Idempotency-Replayed"

_WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
_KEY_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,100}$")
_PENDING_TTL_SECONDS = 120
_DONE_TTL_SECONDS = 24 * 60 * 60

_IN_PROGRESS = "This request is already being processed"
_KEY_REUSED = "This request key was already used for a different request"
_KEY_INVALID = "Invalid request key"


def _user_subject(request: Request) -> str | None:
    """The authenticated user's id from the bearer token, or None if absent
    or invalid (the endpoint itself will then answer 401)."""
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        return None
    try:
        payload = decode_token(auth[7:].strip(), "access")
    except Exception:
        return None
    subject = payload.get("sub")
    return str(subject) if subject else None


def _fingerprint(request: Request, body: bytes) -> str:
    digest = hashlib.sha256()
    digest.update(f"{request.method} {request.url.path}\n".encode())
    digest.update(body)
    return digest.hexdigest()


async def idempotency_middleware(request: Request, call_next: RequestResponseEndpoint) -> Response:
    key = request.headers.get(HEADER)
    if key is None or request.method not in _WRITE_METHODS:
        return await call_next(request)
    if not _KEY_PATTERN.match(key):
        return error_response(message=_KEY_INVALID, status_code=status.HTTP_400_BAD_REQUEST)

    subject = _user_subject(request)
    if subject is None:
        return await call_next(request)

    redis_key = f"idem:{subject}:{key}"
    fingerprint = _fingerprint(request, await request.body())

    try:
        claimed = await redis_client.set(
            redis_key,
            json.dumps({"state": "pending", "fp": fingerprint}),
            nx=True,
            ex=_PENDING_TTL_SECONDS,
        )
        if not claimed:
            raw = await redis_client.get(redis_key)
            stored = json.loads(raw) if raw else None
            if stored is None:
                # Expired between SET and GET: treat as a fresh, unguarded run.
                return await call_next(request)
            if stored.get("fp") != fingerprint:
                return error_response(
                    message=_KEY_REUSED, status_code=status.HTTP_422_UNPROCESSABLE_CONTENT
                )
            if stored.get("state") == "pending":
                return error_response(message=_IN_PROGRESS, status_code=status.HTTP_409_CONFLICT)
            return Response(
                content=stored["body"],
                status_code=stored["status"],
                media_type=stored.get("content_type") or "application/json",
                headers={REPLAYED_HEADER: "true"},
            )
    except Exception as exc:  # Redis down: run unguarded rather than fail the write
        logger.warning("idempotency_unavailable", error=str(exc))
        return await call_next(request)

    try:
        response = await call_next(request)
    except BaseException:
        await _release(redis_key)
        raise

    if not 200 <= response.status_code < 300:
        await _release(redis_key)
        return response

    body = b"".join([chunk async for chunk in response.body_iterator])  # type: ignore[attr-defined]
    try:
        await redis_client.set(
            redis_key,
            json.dumps(
                {
                    "state": "done",
                    "fp": fingerprint,
                    "status": response.status_code,
                    "content_type": response.headers.get("content-type"),
                    "body": body.decode("utf-8"),
                }
            ),
            ex=_DONE_TTL_SECONDS,
        )
    except Exception as exc:
        logger.warning("idempotency_store_failed", error=str(exc))

    headers = {k: v for k, v in response.headers.items() if k.lower() != "content-length"}
    return Response(content=body, status_code=response.status_code, headers=headers)


async def _release(redis_key: str) -> None:
    try:
        await redis_client.delete(redis_key)
    except Exception as exc:
        logger.warning("idempotency_release_failed", error=str(exc))
