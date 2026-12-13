"""File storage for user-uploaded files (shop documents, logos, product images).

Local disk today, driven by ``settings.media_storage_driver``. The S3 branch
is not implemented — it raises rather than silently falling back to local, so
a misconfigured production deployment fails on first use, not silently.

Logos and product images are public (served from ``/media``). Shop documents
(owner NID, trade licence, ...) are private: ``/media`` refuses them, and the
API hands out short-lived signed links instead (``signed_document_url``).
"""

from __future__ import annotations

import hashlib
import hmac
import re
import time
import uuid
from pathlib import Path
from typing import Literal

import anyio
from fastapi import UploadFile

from app.config import settings
from app.core.exceptions import AppError

# Matches the extension only (e.g. ".pdf"); anything else in the client's
# filename is discarded so a hostile name can't traverse or overwrite paths.
_EXTENSION_RE = re.compile(r"\.[A-Za-z0-9]{1,10}$")

_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
_ALLOWED = {
    "image": _IMAGE_EXTENSIONS,
    "document": _IMAGE_EXTENSIONS | {".pdf"},
}
_MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
_CHUNK = 1024 * 1024

UploadKind = Literal["image", "document"]

DOCUMENTS_SEGMENT = "/documents/"
SIGNED_FILES_PREFIX = "/api/files/"
_SIGNED_URL_TTL_SECONDS = 3600


def _safe_extension(filename: str | None, kind: UploadKind) -> str:
    match = _EXTENSION_RE.search(filename or "")
    ext = match.group(0).lower() if match else ""
    if ext not in _ALLOWED[kind]:
        allowed = ", ".join(sorted(_ALLOWED[kind]))
        raise AppError(
            "Unsupported file type: {ext} (allowed: {allowed})",
            params={"ext": ext or "unknown", "allowed": allowed},
        )
    return ext


def _matches_extension(head: bytes, ext: str) -> bool:
    """The file really is what its extension claims (magic bytes), so a
    script renamed to .png is never stored or served."""
    if ext == ".pdf":
        return head.startswith(b"%PDF-")
    if ext == ".png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return head.startswith(b"\xff\xd8\xff")
    if ext == ".webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    return False


async def _read_limited(file: UploadFile) -> bytes:
    """Read at most the size limit, refusing early instead of buffering a huge body."""
    if file.size is not None and file.size > _MAX_UPLOAD_BYTES:
        raise AppError("File too large (max 10 MB)")
    chunks: list[bytes] = []
    total = 0
    while chunk := await file.read(_CHUNK):
        total += len(chunk)
        if total > _MAX_UPLOAD_BYTES:
            raise AppError("File too large (max 10 MB)")
        chunks.append(chunk)
    return b"".join(chunks)


async def save_upload(file: UploadFile, *, subdir: str, kind: UploadKind = "document") -> str:
    """Validate and persist ``file`` under ``<upload_dir>/<subdir>/``; return its URL."""
    if settings.media_storage_driver != "local":
        raise AppError("S3 storage is not configured yet", status_code=500)

    extension = _safe_extension(file.filename, kind)
    body = await _read_limited(file)
    if not body:
        raise AppError("Uploaded file is empty")
    if not _matches_extension(body[:16], extension):
        raise AppError(
            "The file content doesn't match its {extension} extension",
            params={"extension": extension},
        )

    directory = Path(settings.media_local_upload_dir) / subdir
    filename = f"{uuid.uuid4()}{extension}"

    def _write() -> None:
        directory.mkdir(parents=True, exist_ok=True)
        (directory / filename).write_bytes(body)

    # Off the event loop: a 10 MB write must not stall every other request.
    await anyio.to_thread.run_sync(_write)
    return f"{settings.media_local_base_url.rstrip('/')}/{subdir}/{filename}"


async def delete_uploads(urls: list[str]) -> None:
    """Best-effort removal of files written by ``save_upload`` (failed request cleanup)."""

    def _delete() -> None:
        root = Path(settings.media_local_upload_dir).resolve()
        for url in urls:
            path = (root / _relative_media_path(url)).resolve()
            if path.is_relative_to(root):
                path.unlink(missing_ok=True)

    if urls:
        await anyio.to_thread.run_sync(_delete)


def _relative_media_path(stored_url: str) -> str:
    base = settings.media_local_base_url.rstrip("/") + "/"
    return stored_url.removeprefix(base) if stored_url.startswith(base) else stored_url


def _signature(relative: str, expires: int) -> str:
    key = hashlib.sha256(f"files:{settings.jwt_refresh_secret}".encode()).digest()
    return hmac.new(key, f"{relative}:{expires}".encode(), hashlib.sha256).hexdigest()


def signed_document_url(stored_url: str) -> str:
    """A link to a private document that works for one hour, no login needed
    (so it opens in a new tab), and is useless after it expires."""
    relative = _relative_media_path(stored_url)
    expires = int(time.time()) + _SIGNED_URL_TTL_SECONDS
    return f"{SIGNED_FILES_PREFIX}{relative}?exp={expires}&sig={_signature(relative, expires)}"


def resolve_signed_document(relative: str, expires: int, signature: str) -> Path | None:
    """The on-disk path for a valid, unexpired signed link; None otherwise."""
    if expires < time.time() or DOCUMENTS_SEGMENT not in f"/{relative}":
        return None
    if not hmac.compare_digest(_signature(relative, expires), signature):
        return None
    root = Path(settings.media_local_upload_dir).resolve()
    path = (root / relative).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        return None
    return path
