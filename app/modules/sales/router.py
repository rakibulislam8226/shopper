"""Sales routes — checkout, the sales ledger, and returns."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.core.response import PaginationMeta, success_response
from app.db.session import get_db
from app.modules.sales import service
from app.modules.sales.schemas import CheckoutRequest, SaleReturnRequest
from app.modules.users.models import User

router = APIRouter(tags=["sales"])


@router.get("/{shop_uid}/sales", summary="List sales, with totals for the same filters")
async def list_sales(
    shop_uid: UUID,
    product_uid: UUID | None = Query(default=None),
    start: datetime | None = Query(default=None, description="Inclusive, ISO-8601 with offset"),
    end: datetime | None = Query(default=None, description="Exclusive, ISO-8601 with offset"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result, total = await service.list_sales(
        db,
        shop_uid=shop_uid,
        user_id=current_user.id,
        product_uid=product_uid,
        start=start,
        end=end,
        page=page,
        limit=limit,
    )
    meta = PaginationMeta.create(page=page, limit=limit, total=total)
    return success_response(data=result.model_dump(mode="json"), meta=meta)


@router.post("/{shop_uid}/sales", summary="Checkout: sell one or more products")
async def checkout(
    shop_uid: UUID,
    payload: CheckoutRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.checkout(db, shop_uid=shop_uid, user_id=current_user.id, payload=payload)
    return success_response(
        data=result.model_dump(mode="json"),
        message="Sale recorded",
        status_code=status.HTTP_201_CREATED,
    )


@router.post("/{shop_uid}/sales/{sale_uid}/returns", summary="Return part or all of a sale")
async def return_sale(
    shop_uid: UUID,
    sale_uid: UUID,
    payload: SaleReturnRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.return_sale(
        db, shop_uid=shop_uid, sale_uid=sale_uid, user_id=current_user.id, payload=payload
    )
    return success_response(
        data=result.model_dump(mode="json"),
        message="Return recorded",
        status_code=status.HTTP_201_CREATED,
    )
