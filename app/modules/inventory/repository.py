"""Database access for the inventory module. No business rules live here."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.enums import InventoryMovementType
from app.modules.inventory.models import InventoryBatch, InventoryMovementLog
from app.modules.products.models import Product
from app.modules.users.models import User

BatchStatusFilter = Literal["open", "depleted", "all"]


async def lock_product(db: AsyncSession, *, shop_id: int, uid: UUID) -> Product | None:
    """Fetch a product ``FOR UPDATE`` — every stock change serialises on it so
    ``Product.stock_quantity`` can't drift under concurrent writes."""
    result = await db.execute(
        select(Product)
        .where(Product.shop_id == shop_id, Product.uid == uid, Product.deleted_at.is_(None))
        .with_for_update()
    )
    return result.scalar_one_or_none()


async def lock_product_by_id(db: AsyncSession, *, product_id: int) -> Product:
    result = await db.execute(select(Product).where(Product.id == product_id).with_for_update())
    return result.scalar_one()


async def get_batch_by_uid(db: AsyncSession, *, shop_id: int, uid: UUID) -> InventoryBatch | None:
    result = await db.execute(
        select(InventoryBatch).where(
            InventoryBatch.shop_id == shop_id,
            InventoryBatch.uid == uid,
            InventoryBatch.deleted_at.is_(None),
        )
    )
    return result.scalar_one_or_none()


async def lock_batch(db: AsyncSession, *, batch_id: int) -> InventoryBatch:
    result = await db.execute(
        select(InventoryBatch).where(InventoryBatch.id == batch_id).with_for_update()
    )
    return result.scalar_one()


async def lock_open_batches_fifo(
    db: AsyncSession, *, shop_id: int, product_id: int
) -> list[InventoryBatch]:
    """Open batches for a product, oldest first — the FIFO consumption order."""
    result = await db.execute(
        select(InventoryBatch)
        .where(
            InventoryBatch.shop_id == shop_id,
            InventoryBatch.product_id == product_id,
            InventoryBatch.remaining_quantity > 0,
            InventoryBatch.deleted_at.is_(None),
        )
        .order_by(InventoryBatch.purchased_at, InventoryBatch.id)
        .with_for_update()
    )
    return list(result.scalars().all())


async def net_adjustment(db: AsyncSession, *, batch_id: int) -> int:
    """Sum of every manual adjustment / stock-out on a batch (negative = removed)."""
    total = await db.scalar(
        select(func.coalesce(func.sum(InventoryMovementLog.quantity_change), 0)).where(
            InventoryMovementLog.inventory_batch_id == batch_id,
            InventoryMovementLog.type == InventoryMovementType.ADJUSTMENT,
        )
    )
    return int(total or 0)


async def list_batches(
    db: AsyncSession,
    *,
    shop_id: int,
    product_id: int | None,
    status: BatchStatusFilter,
    page: int,
    limit: int,
) -> tuple[list[tuple[InventoryBatch, Product]], int]:
    conditions = [InventoryBatch.shop_id == shop_id, InventoryBatch.deleted_at.is_(None)]
    if product_id is not None:
        conditions.append(InventoryBatch.product_id == product_id)
    if status == "open":
        conditions.append(InventoryBatch.remaining_quantity > 0)
    elif status == "depleted":
        conditions.append(InventoryBatch.remaining_quantity == 0)

    base_query = (
        select(InventoryBatch, Product)
        .join(Product, Product.id == InventoryBatch.product_id)
        .where(*conditions)
    )
    total = await db.scalar(select(func.count()).select_from(base_query.subquery()))
    result = await db.execute(
        base_query.order_by(InventoryBatch.purchased_at.desc(), InventoryBatch.id.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    return [(row[0], row[1]) for row in result.all()], total or 0


async def list_movements(
    db: AsyncSession,
    *,
    shop_id: int,
    product_id: int | None,
    movement_type: InventoryMovementType | None,
    page: int,
    limit: int,
    batch_id: int | None = None,
) -> tuple[list[tuple[InventoryMovementLog, Product, InventoryBatch, User]], int]:
    conditions = [InventoryMovementLog.shop_id == shop_id]
    if product_id is not None:
        conditions.append(InventoryMovementLog.product_id == product_id)
    if batch_id is not None:
        conditions.append(InventoryMovementLog.inventory_batch_id == batch_id)
    if movement_type is not None:
        conditions.append(InventoryMovementLog.type == movement_type)

    base_query = (
        select(InventoryMovementLog, Product, InventoryBatch, User)
        .join(Product, Product.id == InventoryMovementLog.product_id)
        .join(InventoryBatch, InventoryBatch.id == InventoryMovementLog.inventory_batch_id)
        .join(User, User.id == InventoryMovementLog.created_by_user_id)
        .where(*conditions)
    )
    # The joins are inner joins on NOT NULL foreign keys, so they can't change
    # the count — count the log table alone.
    total = await db.scalar(
        select(func.count()).select_from(InventoryMovementLog).where(*conditions)
    )
    result = await db.execute(
        base_query.order_by(InventoryMovementLog.created_at.desc(), InventoryMovementLog.id.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    return [(row[0], row[1], row[2], row[3]) for row in result.all()], total or 0


async def stock_totals(
    db: AsyncSession, *, product_ids: list[int]
) -> dict[int, dict[InventoryMovementType, int]]:
    """Lifetime net quantity change per product and movement type, from the
    ledger. One grouped query for a whole page of products."""
    if not product_ids:
        return {}
    result = await db.execute(
        select(
            InventoryMovementLog.product_id,
            InventoryMovementLog.type,
            func.sum(InventoryMovementLog.quantity_change),
        )
        .where(InventoryMovementLog.product_id.in_(product_ids))
        .group_by(InventoryMovementLog.product_id, InventoryMovementLog.type)
    )
    totals: dict[int, dict[InventoryMovementType, int]] = {}
    for product_id, movement_type, amount in result.all():
        totals.setdefault(product_id, {})[movement_type] = int(amount)
    return totals
