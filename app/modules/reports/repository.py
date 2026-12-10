"""Read-only aggregate queries for reports. No business rules live here."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Date, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.enums import MembershipStatus
from app.modules.inventory.models import InventoryBatch
from app.modules.memberships.models import ShopMembership
from app.modules.products.models import Product
from app.modules.sales.models import SaleReturn, SaleTransaction


def _sale_conditions(
    *, shop_id: int, seller_id: int | None, start: datetime, end: datetime
) -> list[Any]:
    conditions: list[Any] = [
        SaleTransaction.shop_id == shop_id,
        SaleTransaction.deleted_at.is_(None),
        SaleTransaction.sold_at >= start,
        SaleTransaction.sold_at < end,
    ]
    if seller_id is not None:
        conditions.append(SaleTransaction.sold_by_user_id == seller_id)
    return conditions


def _returns_subquery() -> Any:
    return (
        select(
            SaleReturn.sale_transaction_id.label("sale_id"),
            func.sum(SaleReturn.quantity).label("quantity"),
            func.sum(SaleReturn.refund_amount).label("refunded"),
        )
        .where(SaleReturn.deleted_at.is_(None))
        .group_by(SaleReturn.sale_transaction_id)
        .subquery()
    )


def _unit_cost() -> Any:
    """Per-unit landed cost of a batch: unit cost plus its share of carry cost."""
    return InventoryBatch.unit_cost + InventoryBatch.carry_cost / func.nullif(
        InventoryBatch.quantity, 0
    )


async def period_totals(
    db: AsyncSession, *, shop_id: int, seller_id: int | None, start: datetime, end: datetime
) -> tuple[int, Decimal, Decimal, Decimal, Decimal]:
    """``(count, items_sold, gross, refunded, cost_of_goods)``; returned units
    are taken out of items sold and cost of goods."""
    returns = _returns_subquery()
    kept = SaleTransaction.quantity - func.coalesce(returns.c.quantity, 0)
    row = (
        await db.execute(
            select(
                func.count(SaleTransaction.id),
                func.coalesce(func.sum(kept), 0),
                func.coalesce(func.sum(SaleTransaction.total_amount), 0),
                func.coalesce(func.sum(returns.c.refunded), 0),
                func.coalesce(func.sum(kept * _unit_cost()), 0),
            )
            .join(InventoryBatch, InventoryBatch.id == SaleTransaction.inventory_batch_id)
            .outerjoin(returns, returns.c.sale_id == SaleTransaction.id)
            .where(*_sale_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end))
        )
    ).one()
    return int(row[0]), Decimal(row[1]), Decimal(row[2]), Decimal(row[3]), Decimal(row[4])


async def daily_totals(
    db: AsyncSession,
    *,
    shop_id: int,
    seller_id: int | None,
    start: datetime,
    end: datetime,
    tz: str,
) -> dict[date, tuple[int, Decimal]]:
    """``{local_date: (count, net)}`` for days that had sales, grouped in ``tz``."""
    returns = _returns_subquery()
    day = cast(func.timezone(tz, SaleTransaction.sold_at), Date).label("day")
    result = await db.execute(
        select(
            day,
            func.count(SaleTransaction.id),
            func.sum(SaleTransaction.total_amount - func.coalesce(returns.c.refunded, 0)),
        )
        .outerjoin(returns, returns.c.sale_id == SaleTransaction.id)
        .where(*_sale_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end))
        .group_by(day)
    )
    return {row[0]: (int(row[1]), Decimal(row[2])) for row in result.all()}


async def top_products(
    db: AsyncSession,
    *,
    shop_id: int,
    seller_id: int | None,
    start: datetime,
    end: datetime,
    limit: int,
) -> list[tuple[Product, Decimal, Decimal]]:
    """``(product, quantity_kept, net)`` ranked by net revenue."""
    returns = _returns_subquery()
    net = func.sum(SaleTransaction.total_amount - func.coalesce(returns.c.refunded, 0))
    quantity = func.sum(SaleTransaction.quantity - func.coalesce(returns.c.quantity, 0))
    result = await db.execute(
        select(Product, quantity, net)
        .join(SaleTransaction, SaleTransaction.product_id == Product.id)
        .outerjoin(returns, returns.c.sale_id == SaleTransaction.id)
        .where(*_sale_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end))
        .group_by(Product.id)
        .having(net > 0)
        .order_by(net.desc(), Product.name)
        .limit(limit)
    )
    return [(row[0], Decimal(row[1]), Decimal(row[2])) for row in result.all()]


async def low_stock(
    db: AsyncSession, *, shop_id: int, threshold: Decimal, limit: int
) -> tuple[list[Product], int]:
    """Active products at or below ``threshold``, lowest first, plus the full count."""
    conditions = [
        Product.shop_id == shop_id,
        Product.deleted_at.is_(None),
        Product.is_active.is_(True),
        Product.stock_quantity <= threshold,
    ]
    total = await db.scalar(select(func.count()).select_from(Product).where(*conditions))
    result = await db.execute(
        select(Product)
        .where(*conditions)
        .order_by(Product.stock_quantity, func.lower(Product.name))
        .limit(limit)
    )
    return list(result.scalars().all()), total or 0


async def inventory_value(db: AsyncSession, *, shop_id: int) -> Decimal:
    value = await db.scalar(
        select(func.coalesce(func.sum(InventoryBatch.remaining_quantity * _unit_cost()), 0)).where(
            InventoryBatch.shop_id == shop_id,
            InventoryBatch.deleted_at.is_(None),
            InventoryBatch.remaining_quantity > 0,
        )
    )
    return Decimal(value or 0)


async def active_staff_count(db: AsyncSession, *, shop_id: int) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(ShopMembership)
        .where(
            ShopMembership.shop_id == shop_id,
            ShopMembership.status == MembershipStatus.ACTIVE,
            ShopMembership.deleted_at.is_(None),
        )
    )
    return count or 0
