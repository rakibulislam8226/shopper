"""Business logic for shop operating expenses.

Owner/manager-only, reading and writing: expenses are the shop's private
books. Expenses are soft-deleted (``deleted_at``) so a mistaken entry can be
removed from every total without destroying the record.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.modules.audit.service import changed_fields, record_audit
from app.modules.expenses import repository as repo
from app.modules.expenses.models import ExpenseCategory, ShopExpense
from app.modules.expenses.schemas import (
    CategoryTotal,
    CreateExpenseCategoryRequest,
    CreateExpenseRequest,
    ExpenseCategoriesResponse,
    ExpenseCategoryPublic,
    ExpensePublic,
    ExpensesListResponse,
    ExpensesSummary,
    ExpenseStaffRef,
    UpdateExpenseRequest,
)
from app.modules.memberships.repository import get_membership
from app.modules.memberships.service import require_shop_manager
from app.modules.users.models import User
from app.modules.users.repository import get_user_by_uid

logger = get_logger(__name__)

_CATEGORY_NOT_FOUND = "Category not found"
_CATEGORY_EXISTS = "A category with this name already exists"
_EXPENSE_NOT_FOUND = "Expense not found"
_STAFF_NOT_FOUND = "That person isn't a member of this shop"
_BAD_RANGE = "Start date must be on or before end date"
_CENT = Decimal("0.01")


async def _audit_state(db: AsyncSession, expense: ShopExpense) -> dict[str, object]:
    category = await db.get(ExpenseCategory, expense.expense_category_id)
    staff = await db.get(User, expense.staff_id) if expense.staff_id else None
    return {
        "category": category.name if category else None,
        "amount": expense.amount,
        "date": expense.expense_date,
        "description": expense.description,
        "paid_to": staff.name if staff else None,
    }


def _public(row: repo.ExpenseRow) -> ExpensePublic:
    return ExpensePublic(
        uid=row.expense.uid,
        category=ExpenseCategoryPublic.model_validate(row.category),
        amount=row.expense.amount,
        expense_date=row.expense.expense_date,
        description=row.expense.description,
        staff=ExpenseStaffRef(uid=row.staff.uid, name=row.staff.name) if row.staff else None,
        added_by_name=row.added_by.name,
        created_at=row.expense.created_at,
    )


async def _resolve_category(db: AsyncSession, *, shop_id: int, uid: UUID) -> ExpenseCategory:
    category = await repo.get_category_by_uid(db, shop_id=shop_id, uid=uid)
    if category is None:
        raise AppError(
            _CATEGORY_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="category_uid"
        )
    return category


async def _resolve_staff(db: AsyncSession, *, shop_id: int, uid: UUID | None) -> User | None:
    """Any person who is or was a member — salary can be paid to someone who
    has since left."""
    if uid is None:
        return None
    user = await get_user_by_uid(db, uid)
    if user is None or await get_membership(db, user_id=user.id, shop_id=shop_id) is None:
        raise AppError(_STAFF_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="staff_uid")
    return user


async def _row(db: AsyncSession, expense: ShopExpense) -> repo.ExpenseRow:
    category = await db.get(ExpenseCategory, expense.expense_category_id)
    staff = await db.get(User, expense.staff_id) if expense.staff_id else None
    added_by = await db.get(User, expense.added_by_user_id)
    if category is None or added_by is None:  # pragma: no cover - FK guarantees both
        raise AppError(_EXPENSE_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    return repo.ExpenseRow(expense, category, staff, added_by)


async def list_categories(
    db: AsyncSession, *, shop_uid: UUID, user_id: int
) -> ExpenseCategoriesResponse:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    categories = await repo.list_categories(db, shop_id=shop.id)
    return ExpenseCategoriesResponse(
        categories=[ExpenseCategoryPublic.model_validate(c) for c in categories]
    )


async def create_category(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: CreateExpenseCategoryRequest
) -> ExpenseCategoryPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    name = payload.name.strip()
    if not name or await repo.get_category_by_name(db, shop_id=shop.id, name=name):
        raise AppError(_CATEGORY_EXISTS, status_code=status.HTTP_409_CONFLICT, field="name")

    category = ExpenseCategory(shop_id=shop.id, name=name)
    db.add(category)
    await db.flush()
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="expense.category_created",
        entity_type="ExpenseCategory",
        entity_id=category.id,
        after={"name": name},
    )
    await db.commit()
    await db.refresh(category)
    logger.info("expense_category_created", shop_uid=str(shop.uid), name=name)
    return ExpenseCategoryPublic.model_validate(category)


async def list_expenses(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    category_uid: UUID | None,
    start_date: date | None,
    end_date: date | None,
    page: int,
    limit: int,
) -> tuple[ExpensesListResponse, int]:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    if start_date and end_date and start_date > end_date:
        raise AppError(
            _BAD_RANGE, status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, field="start_date"
        )

    category_id = None
    if category_uid is not None:
        category_id = (await _resolve_category(db, shop_id=shop.id, uid=category_uid)).id

    filters = repo.ExpenseFilter(
        shop_id=shop.id, category_id=category_id, start_date=start_date, end_date=end_date
    )
    rows, total = await repo.list_expenses(db, filters=filters, page=page, limit=limit)
    count, amount, by_category = await repo.summarize(db, filters=filters)
    return (
        ExpensesListResponse(
            expenses=[_public(row) for row in rows],
            summary=ExpensesSummary(
                count=count,
                total_amount=amount.quantize(_CENT),
                by_category=[
                    CategoryTotal(uid=c.uid, name=c.name, amount=a.quantize(_CENT))
                    for c, a in by_category
                ],
            ),
        ),
        total,
    )


async def create_expense(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: CreateExpenseRequest
) -> ExpensePublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    category = await _resolve_category(db, shop_id=shop.id, uid=payload.category_uid)
    staff = await _resolve_staff(db, shop_id=shop.id, uid=payload.staff_uid)

    expense = ShopExpense(
        shop_id=shop.id,
        expense_category_id=category.id,
        staff_id=staff.id if staff else None,
        added_by_user_id=user_id,
        amount=payload.amount,
        description=(payload.description or "").strip() or None,
        expense_date=payload.expense_date,
    )
    db.add(expense)
    await db.flush()
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="expense.created",
        entity_type="ShopExpense",
        entity_id=expense.id,
        after=await _audit_state(db, expense),
    )
    await db.commit()
    await db.refresh(expense)

    logger.info("expense_created", shop_uid=str(shop.uid), expense_uid=str(expense.uid))
    return _public(await _row(db, expense))


async def update_expense(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    expense_uid: UUID,
    user_id: int,
    payload: UpdateExpenseRequest,
) -> ExpensePublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    expense = await repo.get_expense_by_uid(db, shop_id=shop.id, uid=expense_uid)
    if expense is None:
        raise AppError(_EXPENSE_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    sent = payload.model_fields_set
    before = await _audit_state(db, expense)
    if "category_uid" in sent and payload.category_uid is not None:
        expense.expense_category_id = (
            await _resolve_category(db, shop_id=shop.id, uid=payload.category_uid)
        ).id
    if "amount" in sent and payload.amount is not None:
        expense.amount = payload.amount
    if "expense_date" in sent and payload.expense_date is not None:
        expense.expense_date = payload.expense_date
    if "description" in sent:
        expense.description = (payload.description or "").strip() or None
    if "staff_uid" in sent:
        staff = await _resolve_staff(db, shop_id=shop.id, uid=payload.staff_uid)
        expense.staff_id = staff.id if staff else None

    old, new = changed_fields(before, await _audit_state(db, expense))
    if new:
        record_audit(
            db,
            shop_id=shop.id,
            actor_user_id=user_id,
            action="expense.updated",
            entity_type="ShopExpense",
            entity_id=expense.id,
            before=old,
            after=new,
        )
    await db.commit()
    await db.refresh(expense)
    logger.info(
        "expense_updated", shop_uid=str(shop.uid), expense_uid=str(expense.uid), fields=list(sent)
    )
    return _public(await _row(db, expense))


async def delete_expense(
    db: AsyncSession, *, shop_uid: UUID, expense_uid: UUID, user_id: int
) -> None:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    expense = await repo.get_expense_by_uid(db, shop_id=shop.id, uid=expense_uid)
    if expense is None:
        raise AppError(_EXPENSE_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="expense.deleted",
        entity_type="ShopExpense",
        entity_id=expense.id,
        before=await _audit_state(db, expense),
    )
    expense.deleted_at = datetime.now(UTC)
    await db.commit()
    logger.info("expense_deleted", shop_uid=str(shop.uid), expense_uid=str(expense.uid))
