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


def _returns_for(sale_ids: Any) -> Any:
    """Returned quantity/refund per sale, for the given sales only.

    Restricting to ``sale_ids`` (the window's sales) keeps the aggregate to
    the rows the report needs instead of every return of every shop.
    """
    return (
        select(
            SaleReturn.sale_transaction_id.label("sale_id"),
            func.sum(SaleReturn.quantity).label("quantity"),
            func.sum(SaleReturn.refund_amount).label("refunded"),
        )
        .where(SaleReturn.deleted_at.is_(None), SaleReturn.sale_transaction_id.in_(sale_ids))
        .group_by(SaleReturn.sale_transaction_id)
        .subquery()
    )


def _return_conditions(
    *, shop_id: int, seller_id: int | None, start: datetime, end: datetime
) -> list[Any]:
    """Returns *made* in the window — refunds are booked on the day money goes back."""
    conditions: list[Any] = [
        SaleReturn.shop_id == shop_id,
        SaleReturn.deleted_at.is_(None),
        SaleReturn.returned_at >= start,
        SaleReturn.returned_at < end,
    ]
    if seller_id is not None:
        conditions.append(SaleTransaction.sold_by_user_id == seller_id)
    return conditions


def _unit_cost() -> Any:
    """Per-unit cost of a batch: its booked total (goods + carry + other)
    spread over the units received. The total is exact even when a purchase
    price doesn't divide evenly into a per-unit price."""
    return func.coalesce(
        InventoryBatch.total_unit_cost,
        InventoryBatch.unit_cost * InventoryBatch.quantity
        + InventoryBatch.carry_cost
        + InventoryBatch.other_cost,
    ) / func.nullif(
        InventoryBatch.quantity, 0
    )


async def period_totals(
    db: AsyncSession, *, shop_id: int, seller_id: int | None, start: datetime, end: datetime
) -> tuple[int, int, Decimal, Decimal, Decimal]:
    """``(count, items_sold, gross, refunded, cost_of_goods)`` for the window.

    Sales count by when they were made; returns by when they were made, so a
    refund today for last week's sale lowers today's figures (as the cash
    drawer does) and never rewrites a past period.
    """
    sold = (
        await db.execute(
            select(
                func.count(SaleTransaction.id),
                func.coalesce(func.sum(SaleTransaction.quantity), 0),
                func.coalesce(func.sum(SaleTransaction.total_amount), 0),
                func.coalesce(func.sum(SaleTransaction.quantity * _unit_cost()), 0),
            )
            .join(InventoryBatch, InventoryBatch.id == SaleTransaction.inventory_batch_id)
            .where(*_sale_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end))
        )
    ).one()
    returned = (
        await db.execute(
            select(
                func.coalesce(func.sum(SaleReturn.quantity), 0),
                func.coalesce(func.sum(SaleReturn.refund_amount), 0),
                func.coalesce(func.sum(SaleReturn.quantity * _unit_cost()), 0),
            )
            .join(SaleTransaction, SaleTransaction.id == SaleReturn.sale_transaction_id)
            .join(InventoryBatch, InventoryBatch.id == SaleTransaction.inventory_batch_id)
            .where(*_return_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end))
        )
    ).one()
    return (
        int(sold[0]),
        int(sold[1]) - int(returned[0]),
        Decimal(sold[2]),
        Decimal(returned[1]),
        Decimal(sold[3]) - Decimal(returned[2]),
    )


async def daily_totals(
    db: AsyncSession,
    *,
    shop_id: int,
    seller_id: int | None,
    start: datetime,
    end: datetime,
    tz: str,
) -> dict[date, tuple[int, Decimal]]:
    """``{local_date: (count, net)}`` grouped in ``tz``: each day's sales minus
    the refunds paid out that day (same booking rule as ``period_totals``)."""
    sale_day = cast(func.timezone(tz, SaleTransaction.sold_at), Date).label("day")
    sales = await db.execute(
        select(sale_day, func.count(SaleTransaction.id), func.sum(SaleTransaction.total_amount))
        .where(*_sale_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end))
        .group_by(sale_day)
    )
    by_day: dict[date, tuple[int, Decimal]] = {
        row[0]: (int(row[1]), Decimal(row[2])) for row in sales.all()
    }
    return_day = cast(func.timezone(tz, SaleReturn.returned_at), Date).label("day")
    refunds = await db.execute(
        select(return_day, func.sum(SaleReturn.refund_amount))
        .join(SaleTransaction, SaleTransaction.id == SaleReturn.sale_transaction_id)
        .where(*_return_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end))
        .group_by(return_day)
    )
    for day, refunded in refunds.all():
        count, gross = by_day.get(day, (0, Decimal("0")))
        by_day[day] = (count, gross - Decimal(refunded))
    return by_day


async def top_products(
    db: AsyncSession,
    *,
    shop_id: int,
    seller_id: int | None,
    start: datetime,
    end: datetime,
    limit: int,
) -> list[tuple[Product, int, Decimal]]:
    """``(product, quantity_kept, net)`` ranked by net revenue, for the
    window's sales net of their own returns."""
    conditions = _sale_conditions(shop_id=shop_id, seller_id=seller_id, start=start, end=end)
    returns = _returns_for(select(SaleTransaction.id).where(*conditions))
    net = func.sum(SaleTransaction.total_amount - func.coalesce(returns.c.refunded, 0))
    quantity = func.sum(SaleTransaction.quantity - func.coalesce(returns.c.quantity, 0))
    result = await db.execute(
        select(Product, quantity, net)
        .join(SaleTransaction, SaleTransaction.product_id == Product.id)
        .outerjoin(returns, returns.c.sale_id == SaleTransaction.id)
        .where(*conditions)
        .group_by(Product.id)
        .having(net > 0)
        .order_by(net.desc(), Product.name)
        .limit(limit)
    )
    return [(row[0], int(row[1]), Decimal(row[2])) for row in result.all()]


async def low_stock(
    db: AsyncSession, *, shop_id: int, threshold: int, limit: int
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
