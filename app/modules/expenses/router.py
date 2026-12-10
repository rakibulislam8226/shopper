"""Shop expense routes — categories and expenses."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.core.response import PaginationMeta, success_response
from app.db.session import get_db
from app.modules.expenses import service
from app.modules.expenses.schemas import (
    CreateExpenseCategoryRequest,
    CreateExpenseRequest,
    UpdateExpenseRequest,
)
from app.modules.users.models import User

router = APIRouter(tags=["expenses"])


@router.get("/{shop_uid}/expenses/categories", summary="List expense categories")
async def list_categories(
    shop_uid: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.list_categories(db, shop_uid=shop_uid, user_id=current_user.id)
    return success_response(data=result.model_dump(mode="json"))


@router.post("/{shop_uid}/expenses/categories", summary="Create an expense category")
async def create_category(
    shop_uid: UUID,
    payload: CreateExpenseCategoryRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.create_category(
        db, shop_uid=shop_uid, user_id=current_user.id, payload=payload
    )
    return success_response(
        data=result.model_dump(mode="json"),
        message="Category created",
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/{shop_uid}/expenses", summary="List expenses, with totals for the same filters")
async def list_expenses(
    shop_uid: UUID,
    category_uid: UUID | None = Query(default=None),
    start_date: date | None = Query(default=None, description="Inclusive"),
    end_date: date | None = Query(default=None, description="Inclusive"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result, total = await service.list_expenses(
        db,
        shop_uid=shop_uid,
        user_id=current_user.id,
        category_uid=category_uid,
        start_date=start_date,
        end_date=end_date,
        page=page,
        limit=limit,
    )
    meta = PaginationMeta.create(page=page, limit=limit, total=total)
    return success_response(data=result.model_dump(mode="json"), meta=meta)


@router.post("/{shop_uid}/expenses", summary="Record an expense")
async def create_expense(
    shop_uid: UUID,
    payload: CreateExpenseRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.create_expense(
        db, shop_uid=shop_uid, user_id=current_user.id, payload=payload
    )
    return success_response(
        data=result.model_dump(mode="json"),
        message="Expense recorded",
        status_code=status.HTTP_201_CREATED,
    )


@router.patch("/{shop_uid}/expenses/{expense_uid}", summary="Update an expense")
async def update_expense(
    shop_uid: UUID,
    expense_uid: UUID,
    payload: UpdateExpenseRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.update_expense(
        db, shop_uid=shop_uid, expense_uid=expense_uid, user_id=current_user.id, payload=payload
    )
    return success_response(data=result.model_dump(mode="json"), message="Expense updated")


@router.delete("/{shop_uid}/expenses/{expense_uid}", summary="Delete an expense")
async def delete_expense(
    shop_uid: UUID,
    expense_uid: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    await service.delete_expense(
        db, shop_uid=shop_uid, expense_uid=expense_uid, user_id=current_user.id
    )
    return success_response(message="Expense deleted")
