"""Purchase return routes — stock sent back to a supplier."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.core.response import PaginationMeta, success_response
from app.db.session import get_db
from app.modules.purchases import service
from app.modules.purchases.schemas import PurchaseReturnRequest
from app.modules.users.models import User

router = APIRouter(tags=["purchases"])


@router.get("/{shop_uid}/purchases/returns", summary="List stock returned to suppliers")
async def list_returns(
    shop_uid: UUID,
    product_uid: UUID | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result, total = await service.list_returns(
        db,
        shop_uid=shop_uid,
        user_id=current_user.id,
        product_uid=product_uid,
        page=page,
        limit=limit,
    )
    meta = PaginationMeta.create(page=page, limit=limit, total=total)
    return success_response(data=result.model_dump(mode="json"), meta=meta)


@router.post("/{shop_uid}/purchases/returns", summary="Return stock from a batch to its supplier")
async def return_to_supplier(
    shop_uid: UUID,
    payload: PurchaseReturnRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.return_to_supplier(
        db, shop_uid=shop_uid, user_id=current_user.id, payload=payload
    )
    return success_response(
        data=result.model_dump(mode="json"),
        message="Returned to supplier",
        status_code=status.HTTP_201_CREATED,
    )
