"""Database access for the sales module. No business rules live here."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.inventory.models import InventoryBatch
from app.modules.products.models import Product
from app.modules.sales.models import SaleReturn, SaleTransaction
from app.modules.users.models import User


@dataclass(frozen=True)
class SalesFilter:
    shop_id: int
    seller_id: int | None = None
    product_id: int | None = None
    start: datetime | None = None
    end: datetime | None = None

    def conditions(self) -> list[Any]:
        conditions: list[Any] = [
            SaleTransaction.shop_id == self.shop_id,
            SaleTransaction.deleted_at.is_(None),
        ]
        if self.seller_id is not None:
            conditions.append(SaleTransaction.sold_by_user_id == self.seller_id)
        if self.product_id is not None:
            conditions.append(SaleTransaction.product_id == self.product_id)
        if self.start is not None:
            conditions.append(SaleTransaction.sold_at >= self.start)
        if self.end is not None:
            conditions.append(SaleTransaction.sold_at < self.end)
        return conditions


@dataclass(frozen=True)
class SaleRow:
    sale: SaleTransaction
    product: Product
    batch: InventoryBatch
    seller: User
    returned_quantity: Decimal
    refunded_amount: Decimal


def _returns_subquery(filters: SalesFilter) -> Any:
    """Per-sale return totals, limited to the sales ``filters`` selects —
    never an aggregate over the whole ``sale_returns`` table."""
    sale_ids = select(SaleTransaction.id).where(*filters.conditions())
    return (
        select(
            SaleReturn.sale_transaction_id.label("sale_id"),
            func.sum(SaleReturn.quantity).label("returned_quantity"),
            func.sum(SaleReturn.refund_amount).label("refunded_amount"),
        )
        .where(
            SaleReturn.shop_id == filters.shop_id,
            SaleReturn.deleted_at.is_(None),
            SaleReturn.sale_transaction_id.in_(sale_ids),
        )
        .group_by(SaleReturn.sale_transaction_id)
        .subquery()
    )


async def list_sales(
    db: AsyncSession, *, filters: SalesFilter, page: int, limit: int
) -> tuple[list[SaleRow], int]:
    returns = _returns_subquery(filters)
    base_query = (
        select(
            SaleTransaction,
            Product,
            InventoryBatch,
            User,
            func.coalesce(returns.c.returned_quantity, 0),
            func.coalesce(returns.c.refunded_amount, 0),
        )
        .join(Product, Product.id == SaleTransaction.product_id)
        .join(InventoryBatch, InventoryBatch.id == SaleTransaction.inventory_batch_id)
        .join(User, User.id == SaleTransaction.sold_by_user_id)
        .outerjoin(returns, returns.c.sale_id == SaleTransaction.id)
        .where(*filters.conditions())
    )
    total = await db.scalar(
        select(func.count()).select_from(SaleTransaction).where(*filters.conditions())
    )
    result = await db.execute(
        base_query.order_by(SaleTransaction.sold_at.desc(), SaleTransaction.id.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    rows = [
        SaleRow(
            sale=row[0],
            product=row[1],
            batch=row[2],
            seller=row[3],
            returned_quantity=Decimal(row[4]),
            refunded_amount=Decimal(row[5]),
        )
        for row in result.all()
    ]
    return rows, total or 0


async def summarize_sales(
    db: AsyncSession, *, filters: SalesFilter
) -> tuple[int, Decimal, Decimal]:
    """``(count, gross, refunded)`` over every sale matching ``filters``."""
    count, gross = (
        await db.execute(
            select(
                func.count(),
                func.coalesce(func.sum(SaleTransaction.total_amount), 0),
            ).where(*filters.conditions())
        )
    ).one()
    refunded = await db.scalar(
        select(func.coalesce(func.sum(SaleReturn.refund_amount), 0))
        .join(SaleTransaction, SaleTransaction.id == SaleReturn.sale_transaction_id)
        .where(SaleReturn.deleted_at.is_(None), *filters.conditions())
    )
    return int(count), Decimal(gross), Decimal(refunded or 0)


async def lock_sale(db: AsyncSession, *, shop_id: int, uid: UUID) -> SaleTransaction | None:
    """``FOR UPDATE`` so concurrent returns against one sale serialise."""
    result = await db.execute(
        select(SaleTransaction)
        .where(
            SaleTransaction.shop_id == shop_id,
            SaleTransaction.uid == uid,
            SaleTransaction.deleted_at.is_(None),
        )
        .with_for_update()
    )
    return result.scalar_one_or_none()


async def returned_totals(db: AsyncSession, *, sale_id: int) -> tuple[Decimal, Decimal]:
    """``(quantity, refund_amount)`` already returned against one sale."""
    quantity, refunded = (
        await db.execute(
            select(
                func.coalesce(func.sum(SaleReturn.quantity), 0),
                func.coalesce(func.sum(SaleReturn.refund_amount), 0),
            ).where(SaleReturn.sale_transaction_id == sale_id, SaleReturn.deleted_at.is_(None))
        )
    ).one()
    return Decimal(quantity), Decimal(refunded)
