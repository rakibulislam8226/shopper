"""Report routes — read-only aggregates for the dashboard."""

from __future__ import annotations

from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.core.response import success_response
from app.db.session import get_db
from app.modules.reports import service
from app.modules.users.models import User

router = APIRouter(tags=["reports"])


@router.get("/{shop_uid}/reports/overview", summary="Dashboard overview for a period")
async def overview(
    shop_uid: UUID,
    days: int = Query(default=1, ge=1, le=366, description="Last N local days, today included"),
    tz: str = Query(default="UTC", max_length=64, description="IANA time zone, e.g. Asia/Dhaka"),
    low_stock_threshold: Decimal = Query(default=Decimal("5"), ge=0, le=1000000, decimal_places=2),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.overview(
        db,
        shop_uid=shop_uid,
        user_id=current_user.id,
        days=days,
        tz=tz,
        low_stock_threshold=low_stock_threshold,
    )
    return success_response(data=result.model_dump(mode="json"))
