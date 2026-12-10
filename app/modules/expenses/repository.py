"""Database access for shop expenses. No business rules live here."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.modules.expenses.models import ExpenseCategory, ShopExpense
from app.modules.users.models import User


async def get_category_by_name(
    db: AsyncSession, *, shop_id: int, name: str
) -> ExpenseCategory | None:
    result = await db.execute(
        select(ExpenseCategory).where(
            ExpenseCategory.shop_id == shop_id,
            func.lower(ExpenseCategory.name) == name.lower(),
            ExpenseCategory.deleted_at.is_(None),
        )
    )
    return result.scalars().first()


async def get_category_by_uid(
    db: AsyncSession, *, shop_id: int, uid: UUID
) -> ExpenseCategory | None:
    result = await db.execute(
        select(ExpenseCategory).where(
            ExpenseCategory.shop_id == shop_id,
            ExpenseCategory.uid == uid,
            ExpenseCategory.deleted_at.is_(None),
        )
    )
    return result.scalar_one_or_none()


async def list_categories(db: AsyncSession, *, shop_id: int) -> list[ExpenseCategory]:
    result = await db.execute(
        select(ExpenseCategory)
        .where(ExpenseCategory.shop_id == shop_id, ExpenseCategory.deleted_at.is_(None))
        .order_by(func.lower(ExpenseCategory.name))
    )
    return list(result.scalars().all())


async def get_expense_by_uid(db: AsyncSession, *, shop_id: int, uid: UUID) -> ShopExpense | None:
    result = await db.execute(
        select(ShopExpense).where(
            ShopExpense.shop_id == shop_id,
            ShopExpense.uid == uid,
            ShopExpense.deleted_at.is_(None),
        )
    )
    return result.scalar_one_or_none()


@dataclass(frozen=True)
class ExpenseFilter:
    shop_id: int
    category_id: int | None = None
    start_date: date | None = None
    end_date: date | None = None  # inclusive

    def conditions(self) -> list[Any]:
        conditions: list[Any] = [
            ShopExpense.shop_id == self.shop_id,
            ShopExpense.deleted_at.is_(None),
        ]
        if self.category_id is not None:
            conditions.append(ShopExpense.expense_category_id == self.category_id)
        if self.start_date is not None:
            conditions.append(ShopExpense.expense_date >= self.start_date)
        if self.end_date is not None:
            conditions.append(ShopExpense.expense_date <= self.end_date)
        return conditions


@dataclass(frozen=True)
class ExpenseRow:
    expense: ShopExpense
    category: ExpenseCategory
    staff: User | None
    added_by: User


async def list_expenses(
    db: AsyncSession, *, filters: ExpenseFilter, page: int, limit: int
) -> tuple[list[ExpenseRow], int]:
    staff = aliased(User)
    added_by = aliased(User)
    total = await db.scalar(
        select(func.count()).select_from(ShopExpense).where(*filters.conditions())
    )
    result = await db.execute(
        select(ShopExpense, ExpenseCategory, staff, added_by)
        .join(ExpenseCategory, ExpenseCategory.id == ShopExpense.expense_category_id)
        .outerjoin(staff, staff.id == ShopExpense.staff_id)
        .join(added_by, added_by.id == ShopExpense.added_by_user_id)
        .where(*filters.conditions())
        .order_by(ShopExpense.expense_date.desc(), ShopExpense.id.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    rows = [ExpenseRow(r[0], r[1], r[2], r[3]) for r in result.all()]
    return rows, total or 0


async def summarize(
    db: AsyncSession, *, filters: ExpenseFilter
) -> tuple[int, Decimal, list[tuple[ExpenseCategory, Decimal]]]:
    count, total = (
        await db.execute(
            select(func.count(), func.coalesce(func.sum(ShopExpense.amount), 0)).where(
                *filters.conditions()
            )
        )
    ).one()
    amount = func.sum(ShopExpense.amount)
    result = await db.execute(
        select(ExpenseCategory, amount)
        .join(ShopExpense, ShopExpense.expense_category_id == ExpenseCategory.id)
        .where(*filters.conditions())
        .group_by(ExpenseCategory.id)
        .order_by(amount.desc())
    )
    return int(count), Decimal(total), [(r[0], Decimal(r[1])) for r in result.all()]


async def total_between(db: AsyncSession, *, shop_id: int, start: date, end: date) -> Decimal:
    """Sum of expenses dated ``start``..``end`` inclusive — used by reports."""
    filters = ExpenseFilter(shop_id=shop_id, start_date=start, end_date=end)
    value = await db.scalar(
        select(func.coalesce(func.sum(ShopExpense.amount), 0)).where(*filters.conditions())
    )
    return Decimal(value or 0)
