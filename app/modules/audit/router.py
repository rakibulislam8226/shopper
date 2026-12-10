"""Audit log routes."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.core.response import PaginationMeta, success_response
from app.db.session import get_db
from app.modules.audit import service
from app.modules.users.models import User

router = APIRouter(tags=["audit"])

AuditCategory = Literal["product", "inventory", "sale", "purchase", "expense", "member", "shop"]


@router.get("/{shop_uid}/audit", summary="The shop's audit log (owner only)")
async def list_audit(
    shop_uid: UUID,
    category: AuditCategory | None = Query(default=None),
    actor_uid: UUID | None = Query(default=None),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result, total = await service.list_shop_audit(
        db,
        shop_uid=shop_uid,
        user_id=current_user.id,
        category=category,
        actor_uid=actor_uid,
        start=start,
        end=end,
        page=page,
        limit=limit,
    )
    meta = PaginationMeta.create(page=page, limit=limit, total=total)
    return success_response(data=result.model_dump(mode="json"), meta=meta)
