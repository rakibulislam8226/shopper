"""Business logic for shop registration and document submission."""

from __future__ import annotations

import re
import secrets
from datetime import UTC, datetime
from uuid import UUID

from fastapi import UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.core.security import hash_password, verify_password
from app.core.storage import delete_uploads, save_upload
from app.db.enums import MembershipRole, ShopDocumentType
from app.modules.audit.service import changed_fields, record_audit
from app.modules.memberships.models import ShopMembership
from app.modules.memberships.repository import get_active_membership
from app.modules.shops.models import Shop, ShopDocument
from app.modules.shops.repository import (
    get_current_shop_document,
    get_shop_by_uid,
    get_shop_documents,
    slug_exists,
)
from app.modules.shops.schemas import (
    ShopDetailResponse,
    ShopDocumentPublic,
    ShopPublic,
    ShopRegisterRequest,
    ShopRegisterResponse,
    ShopUpdateRequest,
)
from app.modules.users.models import User
from app.modules.users.repository import get_user_by_phone
from app.modules.users.schemas import UserPublic
from app.modules.users.service import issue_tokens

logger = get_logger(__name__)

_WRONG_PASSWORD = "Invalid password for this phone number"
_SHOP_NOT_FOUND = "Shop not found"
_OWNER_NID_REQUIRED = "Owner NID is required"
_NOT_SHOP_OWNER = "Only the shop owner can do this"
_SLUG_INVALID_CHARS = re.compile(r"[^a-z0-9]+")


async def require_shop_owner(db: AsyncSession, *, shop_uid: UUID, user_id: int) -> Shop:
    """Return the shop if ``user_id`` is its ACTIVE owner; raise otherwise.

    Shared by every settings-style endpoint (profile view/edit, document
    view/upload) — a shop's documents and profile are only ever the
    concern of the person who owns it, not every member.
    """
    shop = await get_shop_by_uid(db, shop_uid)
    if shop is None:
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    membership = await get_active_membership(db, user_id=user_id, shop_id=shop.id)
    if membership is None or membership.role != MembershipRole.OWNER:
        # 404, not 403: confirming a shop UID exists (via a distinct
        # "forbidden" response) to a non-owner is its own small leak.
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    return shop


async def _unique_slug(db: AsyncSession, name: str) -> str:
    """Slugify ``name``; on a clash add a short random suffix.

    Random, not -2/-3/…: non-Latin names (e.g. Bangla) all slugify to the
    same fallback, and counting up would cost one query per existing shop.
    The base is trimmed so base + suffix always fits the 255-char column.
    """
    base = (_SLUG_INVALID_CHARS.sub("-", name.lower()).strip("-") or "shop")[:240].strip("-")
    slug = base or "shop"
    while await slug_exists(db, slug):
        slug = f"{base}-{secrets.token_hex(3)}"
    return slug


async def _save_document(
    db: AsyncSession,
    *,
    shop: Shop,
    document_type: ShopDocumentType,
    file: UploadFile,
    uploaded_by_user_id: int,
) -> ShopDocument:
    """Save ``file`` as the current document of ``document_type`` for ``shop``.

    Soft-supersedes rather than overwrites or deletes: if a document of this
    type already exists, it is soft-deleted (excluded from every query going
    forward) and its file stays on disk — a submitted compliance document
    (NID, trade license, ...) is exactly the kind of thing you don't want to
    lose just because a better copy arrived, in case a reviewer already
    looked at it. Never more than one *current* row per (shop, type),
    enforced here rather than as a DB constraint so history can accumulate.
    """
    current = await get_current_shop_document(db, shop_id=shop.id, document_type=document_type)
    if current is not None:
        current.deleted_at = datetime.now(UTC)

    file_url = await save_upload(file, subdir=f"shops/{shop.uid}/documents")
    document = ShopDocument(
        shop_id=shop.id,
        type=document_type,
        file_url=file_url,
        uploaded_by_user_id=uploaded_by_user_id,
    )
    db.add(document)
    return document


async def register_shop(
    db: AsyncSession,
    payload: ShopRegisterRequest,
    *,
    owner_nid: UploadFile,
    shop_logo: UploadFile | None,
    trade_license: UploadFile | None,
    tin_certificate: UploadFile | None,
    other_document: UploadFile | None,
) -> ShopRegisterResponse:
    """Create a shop together with its owner and its supporting documents, in
    one transaction, from one `multipart/form-data` request.

    ``owner_nid`` is required — the caller (the router) enforces this by
    declaring the parameter without a default, so a request missing it never
    reaches this function; validated again here in case a caller passes an
    empty/zero-byte file through. The other three document types are
    optional and simply skipped when absent.

    An existing user (matched by phone) can own more than one shop: the
    password is verified and a new ShopMembership is attached to that
    account instead of creating a second User row. Every shop starts
    PENDING and stays that way until a superuser approves it. Tokens are
    issued immediately; the owner can log in right away, they just can't
    select this shop as active (see
    `users/service.py:switch_active_shop`) until it's approved.
    """
    if not owner_nid.filename or not owner_nid.size:
        raise AppError(_OWNER_NID_REQUIRED)

    user = await get_user_by_phone(db, payload.phone)

    if user is not None:
        if not verify_password(payload.password, user.password_hash):
            logger.info("shop_register_rejected_wrong_password", phone=payload.phone)
            raise AppError(
                _WRONG_PASSWORD, status_code=status.HTTP_401_UNAUTHORIZED, field="password"
            )
    else:
        user = User(
            name=payload.owner_name,
            phone=payload.phone,
            password_hash=hash_password(payload.password),
        )
        db.add(user)
        await db.flush()  # assign user.id for the FKs below

    # Files hit the disk before the commit; if anything after that fails, the
    # rollback must not leave them behind with no row pointing at them.
    saved_files: list[str] = []
    try:
        slug = await _unique_slug(db, payload.shop_name)
        shop = Shop(
            name=payload.shop_name,
            slug=slug,
            email=payload.shop_email,
            phone=payload.shop_phone,
            address=payload.shop_address,
            created_by_user_id=user.id,
        )
        db.add(shop)
        await db.flush()  # assign shop.id for the membership + document FKs

        if shop_logo is not None and shop_logo.filename and shop_logo.size:
            shop.logo = await save_upload(shop_logo, subdir=f"shops/{shop.uid}/logo", kind="image")
            saved_files.append(shop.logo)

        membership = ShopMembership(
            user_id=user.id,
            shop_id=shop.id,
            role=MembershipRole.OWNER,
            invited_by_user_id=user.id,
        )
        db.add(membership)

        documents: list[ShopDocument] = []
        for document_type, file in (
            (ShopDocumentType.OWNER_NID, owner_nid),
            (ShopDocumentType.TRADE_LICENSE, trade_license),
            (ShopDocumentType.TIN_CERTIFICATE, tin_certificate),
            (ShopDocumentType.OTHER, other_document),
        ):
            if file is not None and file.filename and file.size:
                document = await _save_document(
                    db,
                    shop=shop,
                    document_type=document_type,
                    file=file,
                    uploaded_by_user_id=user.id,
                )
                saved_files.append(document.file_url)
                documents.append(document)

        user.active_shop = shop
        await db.commit()
    except BaseException:
        await delete_uploads(saved_files)
        raise
    await db.refresh(user)
    await db.refresh(shop)
    for document in documents:
        await db.refresh(document)

    tokens = await issue_tokens(user)
    logger.info(
        "shop_registered",
        shop_uid=str(shop.uid),
        user_uid=str(user.uid),
        document_count=len(documents),
    )

    return ShopRegisterResponse(
        user=UserPublic.model_validate(user),
        shop=ShopPublic.model_validate(shop),
        tokens=tokens,
        documents=[ShopDocumentPublic.model_validate(document) for document in documents],
    )


async def upload_document(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    document_type: ShopDocumentType,
    file: UploadFile,
    uploaded_by_user_id: int,
) -> ShopDocumentPublic:
    """Attach one more document to a shop's approval file after registration.

    Documents stay addable at any time — a superuser reviews and approves
    the shop once it has what it needs, regardless of when each document
    arrived. Owner-only: see `require_shop_owner`.
    """
    shop = await require_shop_owner(db, shop_uid=shop_uid, user_id=uploaded_by_user_id)

    document = await _save_document(
        db,
        shop=shop,
        document_type=document_type,
        file=file,
        uploaded_by_user_id=uploaded_by_user_id,
    )
    await db.flush()
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=uploaded_by_user_id,
        action="shop.document_uploaded",
        entity_type="ShopDocument",
        entity_id=document.id,
        after={"document_type": document_type},
    )
    await db.commit()
    await db.refresh(document)

    logger.info(
        "shop_document_uploaded",
        shop_uid=str(shop.uid),
        document_type=document_type.value,
    )
    return ShopDocumentPublic.model_validate(document)


async def upload_logo(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, file: UploadFile
) -> ShopPublic:
    """Replace a shop's logo image. Owner-only; overwrites in place — a logo
    is branding, not a compliance artifact, so there's no reason to keep the
    old file around once a new one is set.
    """
    shop = await require_shop_owner(db, shop_uid=shop_uid, user_id=user_id)

    shop.logo = await save_upload(file, subdir=f"shops/{shop.uid}/logo", kind="image")
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="shop.logo_updated",
        entity_type="Shop",
        entity_id=shop.id,
    )
    await db.commit()
    await db.refresh(shop)

    logger.info("shop_logo_updated", shop_uid=str(shop.uid))
    return ShopPublic.model_validate(shop)


async def get_shop_status(db: AsyncSession, *, shop_uid: UUID, user_id: int) -> ShopPublic:
    """Shop status, for any active member (not owner-only) to gate the
    dashboard: products/sales/employees stay off-limits until a superuser
    approves the shop, regardless of the caller's role.
    """
    shop = await get_shop_by_uid(db, shop_uid)
    if shop is None:
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    membership = await get_active_membership(db, user_id=user_id, shop_id=shop.id)
    if membership is None:
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    return ShopPublic.model_validate(shop)


async def get_shop_detail(db: AsyncSession, *, shop_uid: UUID, user_id: int) -> ShopDetailResponse:
    """Shop profile plus its documents, for the Settings screen. Owner-only."""
    shop = await require_shop_owner(db, shop_uid=shop_uid, user_id=user_id)
    documents = await get_shop_documents(db, shop.id)

    return ShopDetailResponse(
        shop=ShopPublic.model_validate(shop),
        documents=[ShopDocumentPublic.model_validate(document) for document in documents],
    )


async def update_shop(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: ShopUpdateRequest
) -> ShopPublic:
    """Update shop profile fields. Only fields present in the request change;
    owner-only, same as every other settings action.
    """
    shop = await require_shop_owner(db, shop_uid=shop_uid, user_id=user_id)

    updates = payload.model_dump(exclude_unset=True)
    before = {field: getattr(shop, field) for field in updates}
    for field, value in updates.items():
        setattr(shop, field, value)

    old, new = changed_fields(before, updates)
    if new:
        record_audit(
            db,
            shop_id=shop.id,
            actor_user_id=user_id,
            action="shop.profile_updated",
            entity_type="Shop",
            entity_id=shop.id,
            before=old,
            after=new,
        )
    await db.commit()
    await db.refresh(shop)

    logger.info("shop_updated", shop_uid=str(shop.uid), fields=list(updates))
    return ShopPublic.model_validate(shop)
