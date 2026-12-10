"""The one shop-access check every shop-scoped endpoint goes through.

Kept apart from ``memberships.service`` so modules that service itself
imports (audit) can use it without an import cycle.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.db.enums import ShopStatus
from app.modules.memberships.models import ShopMembership
from app.modules.memberships.repository import get_active_membership
from app.modules.shops.models import Shop
from app.modules.shops.repository import get_shop_by_uid

SHOP_NOT_FOUND = "Shop not found"


def shop_unavailable_message(shop_status: ShopStatus) -> str:
    if shop_status == ShopStatus.PENDING:
        return "This shop is under admin review and is not yet active."
    if shop_status == ShopStatus.REJECTED:
        return "This shop's approval was rejected. Contact support."
    if shop_status == ShopStatus.SUSPENDED:
        return "This shop has been suspended. Contact your administrator."
    return "This shop is no longer available."


async def require_shop_member(
    db: AsyncSession, *, shop_uid: UUID, user_id: int
) -> tuple[Shop, ShopMembership]:
    """Return the shop and the caller's ACTIVE membership, for an ACTIVE shop only.

    404 when the shop is unknown or the caller isn't an active member — no
    reason to confirm the uid exists. 403 when the shop is pending, rejected,
    suspended or removed: the frontend gate alone must not be the only thing
    stopping business operations on a shop an admin has locked.
    """
    shop = await get_shop_by_uid(db, shop_uid)
    if shop is None:
        raise AppError(SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    membership = await get_active_membership(db, user_id=user_id, shop_id=shop.id)
    if membership is None:
        raise AppError(SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    if shop.status != ShopStatus.ACTIVE:
        raise AppError(shop_unavailable_message(shop.status), status_code=status.HTTP_403_FORBIDDEN)
    return shop, membership
