"""Inventory routes — batches (FIFO cost lots), stock in/out, movement ledger."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.core.response import PaginationMeta, success_response
from app.db.enums import InventoryMovementType
from app.db.session import get_db
from app.modules.inventory import service
from app.modules.inventory.repository import BatchStatusFilter
from app.modules.inventory.schemas import AdjustBatchRequest, StockInRequest, StockOutRequest
from app.modules.users.models import User

router = APIRouter(tags=["inventory"])


@router.get("/{shop_uid}/inventory/batches", summary="List a shop's inventory batches")
async def list_batches(
    shop_uid: UUID,
    product_uid: UUID | None = Query(default=None),
    status_filter: BatchStatusFilter = Query(default="open", alias="status"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result, total = await service.list_batches(
        db,
        shop_uid=shop_uid,
        user_id=current_user.id,
        product_uid=product_uid,
        status_filter=status_filter,
        page=page,
        limit=limit,
    )
    meta = PaginationMeta.create(page=page, limit=limit, total=total)
    return success_response(data=result.model_dump(mode="json"), meta=meta)


@router.get("/{shop_uid}/inventory/batches/{batch_uid}", summary="One inventory batch")
async def get_batch(
    shop_uid: UUID,
    batch_uid: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.get_batch(
        db, shop_uid=shop_uid, user_id=current_user.id, batch_uid=batch_uid
    )
    return success_response(data=result.model_dump(mode="json"))


@router.post("/{shop_uid}/inventory/batches", summary="Stock in: receive a new batch")
async def stock_in(
    shop_uid: UUID,
    payload: StockInRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.stock_in(db, shop_uid=shop_uid, user_id=current_user.id, payload=payload)
    return success_response(
        data=result.model_dump(mode="json"),
        message="Stock added",
        status_code=status.HTTP_201_CREATED,
    )


@router.post(
    "/{shop_uid}/inventory/batches/{batch_uid}/adjust", summary="Correct one batch's quantity"
)
async def adjust_batch(
    shop_uid: UUID,
    batch_uid: UUID,
    payload: AdjustBatchRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.adjust_batch(
        db, shop_uid=shop_uid, batch_uid=batch_uid, user_id=current_user.id, payload=payload
    )
    return success_response(data=result.model_dump(mode="json"), message="Batch adjusted")


@router.post("/{shop_uid}/inventory/stock-out", summary="Stock out: remove stock FIFO")
async def stock_out(
    shop_uid: UUID,
    payload: StockOutRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.stock_out(
        db, shop_uid=shop_uid, user_id=current_user.id, payload=payload
    )
    return success_response(data=result.model_dump(mode="json"), message="Stock removed")


@router.get("/{shop_uid}/inventory/movements", summary="List the stock movement ledger")
async def list_movements(
    shop_uid: UUID,
    product_uid: UUID | None = Query(default=None),
    batch_uid: UUID | None = Query(default=None),
    movement_type: InventoryMovementType | None = Query(default=None, alias="type"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result, total = await service.list_movements(
        db,
        shop_uid=shop_uid,
        user_id=current_user.id,
        product_uid=product_uid,
        movement_type=movement_type,
        page=page,
        limit=limit,
        batch_uid=batch_uid,
    )
    meta = PaginationMeta.create(page=page, limit=limit, total=total)
    return success_response(data=result.model_dump(mode="json"), meta=meta)
