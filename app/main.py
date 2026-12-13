"""FastAPI application entrypoint.

Wires configuration, structured logging, CORS, global exception handling, a
request-id logging middleware, and the module routers. Startup verifies that
Postgres and Redis are reachable and logs loudly if they are not.
"""

from __future__ import annotations

import time
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import structlog
from fastapi import Depends, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from starlette.middleware.base import RequestResponseEndpoint
from starlette.types import Scope
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.config import settings
from app.core.exceptions import register_exception_handlers, unhandled_exception_handler
from app.core.i18n import parse_accept_language, set_language
from app.core.idempotency import REPLAYED_HEADER as IDEMPOTENCY_REPLAYED_HEADER
from app.core.idempotency import idempotency_middleware
from app.core.logging import configure_logging, get_logger
from app.core.rate_limit import enforce_rate_limit
from app.core.response import error_response
from app.core.spa import register_spa
from app.core.storage import DOCUMENTS_SEGMENT, resolve_signed_document
from app.db.session import engine
from app.modules.admin.router import router as admin_router
from app.modules.audit.router import router as audit_router
from app.modules.expenses.router import router as expenses_router
from app.modules.inventory.router import router as inventory_router
from app.modules.invites.router import public_router as invites_public_router
from app.modules.invites.router import router as invites_router
from app.modules.memberships.router import router as memberships_router
from app.modules.products.router import router as products_router
from app.modules.purchases.router import router as purchases_router
from app.modules.reports.router import router as reports_router
from app.modules.sales.router import router as sales_router
from app.modules.shops.router import router as shops_router
from app.modules.users.router import router as users_router
from app.redis.client import close_redis, redis_client

logger = get_logger(__name__)

REQUEST_ID_HEADER = "X-Request-ID"


async def _verify_dependencies() -> None:
    """Log the reachability of Postgres and Redis at startup."""
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        logger.info("startup_database_ok", host=settings.postgres_host, db=settings.postgres_db)
    except Exception as exc:
        logger.error("startup_database_unreachable", error=str(exc))

    try:
        await redis_client.ping()
        logger.info("startup_redis_ok", host=settings.redis_host)
    except Exception as exc:
        logger.error("startup_redis_unreachable", error=str(exc))


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    configure_logging()
    logger.info("startup", app_env=settings.app_env, port=settings.api_port)
    await _verify_dependencies()
    yield
    await close_redis()
    await engine.dispose()
    logger.info("shutdown")


app = FastAPI(
    title="Shopper API",
    description="Multi-tenant shop management SaaS — API surface",
    version="0.0.1",
    docs_url=settings.docs_url,
    redoc_url=settings.redoc_url,
    openapi_url=settings.openapi_url,
    lifespan=lifespan,
    dependencies=[Depends(enforce_rate_limit)],
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[REQUEST_ID_HEADER, IDEMPOTENCY_REPLAYED_HEADER],
)

# Added last so it runs first: behind a proxy, every request arrives from the
# proxy's address. Trusting X-Forwarded-For from the configured proxies only
# restores the real client IP (per-client rate limits, logs) and scheme,
# while a client can't spoof its IP by sending the header directly.
if settings.trusted_proxy_list:
    app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=settings.trusted_proxy_list)

register_exception_handlers(app)

# Registered before the request-context middleware, so it runs inside it and
# its log lines carry the request id.
app.middleware("http")(idempotency_middleware)


@app.middleware("http")
async def request_context_middleware(
    request: Request, call_next: RequestResponseEndpoint
) -> Response:
    """Attach a per-request id to logs and echo it back on the response."""
    request_id = request.headers.get(REQUEST_ID_HEADER) or str(uuid.uuid4())

    structlog.contextvars.clear_contextvars()
    structlog.contextvars.bind_contextvars(request_id=request_id)
    set_language(parse_accept_language(request.headers.get("accept-language")))

    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as exc:
        # Handled here, not by Starlette's outermost error middleware, so the
        # 500 is logged with this request id and still returns it as a header.
        response = await unhandled_exception_handler(request, exc)
    duration_ms = round((time.perf_counter() - started) * 1000, 2)

    logger.info(
        "request",
        method=request.method,
        path=request.url.path,
        status_code=response.status_code,
        duration_ms=duration_ms,
    )
    response.headers[REQUEST_ID_HEADER] = request_id
    return response


app.include_router(users_router, prefix="/api/users")
app.include_router(shops_router, prefix="/api/shops")
app.include_router(memberships_router, prefix="/api/shops")
app.include_router(products_router, prefix="/api/shops")
app.include_router(inventory_router, prefix="/api/shops")
app.include_router(sales_router, prefix="/api/shops")
app.include_router(reports_router, prefix="/api/shops")
app.include_router(purchases_router, prefix="/api/shops")
app.include_router(expenses_router, prefix="/api/shops")
app.include_router(audit_router, prefix="/api/shops")
app.include_router(invites_router, prefix="/api/shops")
app.include_router(invites_public_router, prefix="/api/invites")
app.include_router(admin_router)


class PublicMediaFiles(StaticFiles):
    """``/media`` for public files only: shop documents are refused here (they
    are served via signed links), and nothing is ever content-sniffed."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        if DOCUMENTS_SEGMENT in f"/{path}":
            return Response(status_code=404)
        response = await super().get_response(path, scope)
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response


# Serves whatever app.core.storage.save_upload wrote to disk. Only relevant
# for media_storage_driver="local" — an S3 deployment serves files from the
# bucket directly and needs no local mount.
if settings.media_storage_driver == "local":
    media_dir = Path(settings.media_local_upload_dir)
    media_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/media", PublicMediaFiles(directory=media_dir), name="media")


@app.get("/api/files/{relative:path}", include_in_schema=False)
async def private_file(relative: str, exp: int, sig: str) -> Response:
    """Serves a private shop document behind a signed, expiring link."""
    path = resolve_signed_document(relative, exp, sig)
    if path is None:
        return error_response(message="This link is invalid or has expired", status_code=404)
    return FileResponse(
        path,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=600",
        },
        content_disposition_type="inline",
    )


register_spa(app)
