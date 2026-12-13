"""Application exceptions and global exception handlers.

Every error leaves the API in one consistent global envelope (see
`core/response.py` for the full shape):
{
    "status": false,
    "message": str,
    "data": null,
    "error": [{"field": str, "msg": str}] | null,
    "meta": null
}

Request-path/status/timestamp detail is not part of that envelope — it's
already captured server-side by the request-logging middleware in
`main.py`, so repeating it in every error body would be pure noise for a
client that already knows what it requested and what status came back.

Unhandled exceptions are logged with their full traceback server-side and never
leak internals to the client.
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from redis.exceptions import RedisError
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.i18n import translate, translate_validation
from app.core.logging import get_logger
from app.core.response import ApiFieldError, error_response

logger = get_logger(__name__)

# loc segments that describe *where* a value came from, not the field name
# itself — stripped before joining the rest into a dotted field path.
_BUSY_RETRY_AFTER = "2"

_NON_FIELD_LOC_PARTS = {"body", "query", "path", "header", "cookie"}


def _field_from_loc(loc: tuple[int | str, ...]) -> str:
    """Turn a pydantic/FastAPI error ``loc`` into a dotted field name.

    ``("body", "name")`` -> ``"name"``; ``("body", "items", 0, "sku")`` ->
    ``"items.0.sku"``; ``("body",)`` alone (a whole-model validator, e.g.
    "passwords don't match") -> ``""``, meaning "not any one field" — see
    `ApiFieldError`.
    """
    parts = [str(part) for part in loc if str(part) not in _NON_FIELD_LOC_PARTS]
    return ".".join(parts)


def _field_errors_from_pydantic(
    exc: ValidationError | RequestValidationError,
) -> list[ApiFieldError]:
    return [
        ApiFieldError(
            field=_field_from_loc(tuple(e.get("loc", ()))),
            msg=translate_validation(
                e.get("type", ""), e.get("msg", "Invalid value"), e.get("ctx")
            ),
        )
        for e in exc.errors()
    ]


class AppError(Exception):
    """Base class for expected, client-facing application errors.

    ``field`` names the request field this error belongs to (e.g.
    ``"phone"`` for "this phone number is already registered") so the client
    can show it inline; leave it unset for an error that isn't about any one
    field (auth/authorization failures, not-found, ...) — those are
    toast-only, carried by ``message`` alone.
    """

    def __init__(
        self,
        detail: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        field: str | None = None,
        headers: dict[str, str] | None = None,
        params: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        # Values for ``{placeholders}`` in ``detail``: filled in after the
        # message is translated, so the template stays the translation key.
        self.params = params
        self.status_code = status_code
        self.field = field
        self.headers = headers


async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    message = translate(exc.detail, exc.params)
    errors = [ApiFieldError(field=exc.field, msg=message)] if exc.field else None
    return error_response(
        message=message,
        errors=errors,
        status_code=exc.status_code,
        headers=exc.headers,
    )


async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    message = exc.detail if isinstance(exc.detail, str) else "HTTP error"
    return error_response(message=message, status_code=exc.status_code)


async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    return error_response(
        message="Please check the highlighted fields.",
        errors=_field_errors_from_pydantic(exc),
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
    )


async def pydantic_validation_exception_handler(
    request: Request, exc: ValidationError
) -> JSONResponse:
    """Handles a bare ``pydantic.ValidationError`` — raised when a route builds
    a request model itself (e.g. from individually-declared ``Form(...)``
    fields, to work around FastAPI not flattening a Form-model alongside
    File() params) rather than letting FastAPI validate it during parameter
    resolution. Same envelope shape as ``RequestValidationError`` above, so
    the client can't tell which path produced it.
    """
    return error_response(
        message="Please check the highlighted fields.",
        errors=_field_errors_from_pydantic(exc),
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
    )


def _sqlstate(exc: DBAPIError) -> str:
    """The PostgreSQL SQLSTATE behind a DBAPI error ("" when unknown)."""
    orig = exc.orig
    for candidate in (orig, getattr(orig, "__cause__", None)):
        code = getattr(candidate, "sqlstate", None)
        if isinstance(code, str):
            return code
    return ""


async def db_error_handler(request: Request, exc: DBAPIError) -> JSONResponse:
    """Map client-caused database errors to 4xx instead of a 500.

    Service code checks the common cases up front with friendly messages;
    this is the safety net for what slips past them — a unique-key race
    between two concurrent requests (class 23), or a value PostgreSQL can't
    store such as a NUL byte or an out-of-range number (class 22). Anything
    else is still a genuine server error.
    """
    code = _sqlstate(exc)
    if code.startswith("23"):
        logger.warning("db_integrity_conflict", path=request.url.path, sqlstate=code)
        return error_response(
            message="This conflicts with an existing record. Refresh and try again.",
            status_code=status.HTTP_409_CONFLICT,
        )
    if code in ("55P03", "57014") or code.startswith(("08", "53", "57P")):
        # Lock wait or statement timeout (busy), a lost connection, too many
        # connections or a restarting server: transient, not broken.
        logger.warning("db_busy", path=request.url.path, sqlstate=code)
        return busy_response()
    if code.startswith("22"):
        logger.warning("db_invalid_value", path=request.url.path, sqlstate=code)
        return error_response(
            message="One of the values is invalid or too large.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if code in ("40001", "40P01"):
        logger.warning("db_retryable_conflict", path=request.url.path, sqlstate=code)
        return error_response(
            message="The shop was busy with another change. Please try again.",
            status_code=status.HTTP_409_CONFLICT,
        )
    return await unhandled_exception_handler(request, exc)


def busy_response() -> JSONResponse:
    """503 with a short Retry-After: the client may simply try again."""
    return error_response(
        message="The server is busy. Please try again in a moment.",
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        headers={"Retry-After": _BUSY_RETRY_AFTER},
    )


async def pool_timeout_handler(request: Request, exc: PoolTimeoutError) -> JSONResponse:
    """Every pooled DB connection stayed busy past the pool timeout."""
    logger.warning("db_pool_exhausted", path=request.url.path)
    return busy_response()


async def redis_error_handler(request: Request, exc: RedisError) -> JSONResponse:
    """Redis is down or timing out. Only Redis-hard paths (sign-in tokens,
    OTP) get here; rate limiting and idempotency already fail open."""
    logger.error("redis_unavailable", path=request.url.path, error=str(exc))
    return busy_response()


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error(
        "unhandled_exception",
        path=request.url.path,
        method=request.method,
        exc_info=exc,
    )
    return error_response(
        message="Internal server error",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, app_error_handler)  # type: ignore[arg-type]
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)  # type: ignore[arg-type]
    app.add_exception_handler(RequestValidationError, validation_exception_handler)  # type: ignore[arg-type]
    app.add_exception_handler(ValidationError, pydantic_validation_exception_handler)  # type: ignore[arg-type]
    app.add_exception_handler(DBAPIError, db_error_handler)  # type: ignore[arg-type]
    app.add_exception_handler(PoolTimeoutError, pool_timeout_handler)  # type: ignore[arg-type]
    app.add_exception_handler(RedisError, redis_error_handler)  # type: ignore[arg-type]
    app.add_exception_handler(Exception, unhandled_exception_handler)
