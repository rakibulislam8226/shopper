"""Database access for purchase returns. No business rules live here."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.inventory.models import InventoryBatch
from app.modules.products.models import Product
from app.modules.purchases.models import PurchaseReturn
from app.modules.users.models import User


async def list_returns(
    db: AsyncSession, *, shop_id: int, product_id: int | None, page: int, limit: int
) -> tuple[list[tuple[PurchaseReturn, Product, InventoryBatch, User]], int, Decimal]:
    conditions: list[Any] = [PurchaseReturn.shop_id == shop_id, PurchaseReturn.deleted_at.is_(None)]
    if product_id is not None:
        conditions.append(PurchaseReturn.product_id == product_id)

    total, refunded = (
        await db.execute(
            select(func.count(), func.coalesce(func.sum(PurchaseReturn.refund_amount), 0)).where(
                *conditions
            )
        )
    ).one()
    result = await db.execute(
        select(PurchaseReturn, Product, InventoryBatch, User)
        .join(Product, Product.id == PurchaseReturn.product_id)
        .join(InventoryBatch, InventoryBatch.id == PurchaseReturn.inventory_batch_id)
        .join(User, User.id == PurchaseReturn.processed_by_user_id)
        .where(*conditions)
        .order_by(PurchaseReturn.returned_at.desc(), PurchaseReturn.id.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    rows = [(r[0], r[1], r[2], r[3]) for r in result.all()]
    return rows, int(total), Decimal(refunded)


async def returned_so_far(db: AsyncSession, *, batch_id: int) -> tuple[Decimal, Decimal]:
    """``(quantity, refund)`` already returned to the supplier from this batch."""
    row = (
        await db.execute(
            select(
                func.coalesce(func.sum(PurchaseReturn.quantity), 0),
                func.coalesce(func.sum(PurchaseReturn.refund_amount), 0),
            ).where(
                PurchaseReturn.inventory_batch_id == batch_id,
                PurchaseReturn.deleted_at.is_(None),
            )
        )
    ).one()
    return Decimal(row[0]), Decimal(row[1])
