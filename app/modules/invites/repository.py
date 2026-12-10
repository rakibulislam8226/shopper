"""Database access for staff invites. No business rules live here."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.invites.models import ShopInvite

_WITH_RELATIONS = (selectinload(ShopInvite.shop), selectinload(ShopInvite.invited_by))


async def get_invite_by_token_hash(
    db: AsyncSession, token_hash: str, *, for_update: bool = False
) -> ShopInvite | None:
    query = select(ShopInvite).where(ShopInvite.token_hash == token_hash).options(*_WITH_RELATIONS)
    if for_update:
        query = query.with_for_update(of=ShopInvite)
    return (await db.execute(query)).scalar_one_or_none()


async def get_invite_by_uid(db: AsyncSession, *, shop_id: int, uid: UUID) -> ShopInvite | None:
    result = await db.execute(
        select(ShopInvite)
        .where(ShopInvite.shop_id == shop_id, ShopInvite.uid == uid)
        .options(*_WITH_RELATIONS)
        .with_for_update(of=ShopInvite)
    )
    return result.scalar_one_or_none()


async def get_open_invite_for_phone(
    db: AsyncSession, *, shop_id: int, phone: str
) -> ShopInvite | None:
    """The invite still blocking a new one for this phone: not accepted, not cancelled."""
    result = await db.execute(
        select(ShopInvite).where(
            ShopInvite.shop_id == shop_id,
            ShopInvite.phone == phone,
            ShopInvite.accepted_at.is_(None),
            ShopInvite.revoked_at.is_(None),
        )
    )
    return result.scalar_one_or_none()


async def list_open_invites(db: AsyncSession, *, shop_id: int) -> list[ShopInvite]:
    """Every invite not yet accepted or cancelled, newest first (expired included)."""
    result = await db.execute(
        select(ShopInvite)
        .where(
            ShopInvite.shop_id == shop_id,
            ShopInvite.accepted_at.is_(None),
            ShopInvite.revoked_at.is_(None),
        )
        .options(*_WITH_RELATIONS)
        .order_by(ShopInvite.created_at.desc())
    )
    return list(result.scalars().all())
