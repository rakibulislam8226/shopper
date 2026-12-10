"""Audit trail: who changed what, and when.

``record_audit`` only *adds* a row to the caller's session — it never
commits. Call it before the service's own ``db.commit()`` so the audit row
and the change it describes land in the same transaction: either both are
written or neither is, and the log can never claim a change that rolled back.

States are small, human-readable snapshots (names, amounts, statuses), not
whole rows — enough for an owner to read "price 100 → 120" without joins.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Any
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.db.enums import MembershipRole
from app.modules.audit.models import AuditLog
from app.modules.audit.repository import AuditFilter, list_audit_logs
from app.modules.audit.schemas import AuditActor, AuditEntryPublic, AuditListResponse
from app.modules.memberships.repository import get_active_membership
from app.modules.shops.repository import get_shop_by_uid
from app.modules.users.repository import get_user_by_uid

_SHOP_NOT_FOUND = "Shop not found"
_ONLY_OWNER = "Only the shop owner can view the audit log"
_ACTOR_NOT_FOUND = "That person isn't a member of this shop"
_CENT = Decimal("0.01")


def _jsonable(value: Any) -> Any:
    if isinstance(value, Decimal):
        # Every amount and quantity in this app is Numeric(12, 2): show "75.00"
        # whether it came from the request ("75") or the database.
        return str(value.quantize(_CENT))
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_jsonable(v) for v in value]
    return value


def changed_fields(
    before: dict[str, Any], after: dict[str, Any]
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Keep only the keys whose value actually changed, on both sides."""
    keys = [key for key in after if _jsonable(before.get(key)) != _jsonable(after.get(key))]
    return {key: before.get(key) for key in keys}, {key: after.get(key) for key in keys}


def record_audit(
    db: AsyncSession,
    *,
    shop_id: int | None,
    actor_user_id: int,
    action: str,
    entity_type: str,
    entity_id: int,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> AuditLog:
    """Stage one audit row in ``db``. The caller's commit writes it."""
    entry = AuditLog(
        shop_id=shop_id,
        actor_user_id=actor_user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        before_state=_jsonable(before) if before is not None else None,
        after_state=_jsonable(after) if after is not None else None,
    )
    db.add(entry)
    return entry


async def list_shop_audit(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    category: str | None,
    actor_uid: UUID | None,
    start: datetime | None,
    end: datetime | None,
    page: int,
    limit: int,
) -> tuple[AuditListResponse, int]:
    """Owner-only: the audit log exists to oversee everyone else, managers included."""
    shop = await get_shop_by_uid(db, shop_uid)
    if shop is None:
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    membership = await get_active_membership(db, user_id=user_id, shop_id=shop.id)
    if membership is None:
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    if membership.role != MembershipRole.OWNER:
        raise AppError(_ONLY_OWNER, status_code=status.HTTP_403_FORBIDDEN)

    actor_id = None
    if actor_uid is not None:
        actor = await get_user_by_uid(db, actor_uid)
        if actor is None:
            raise AppError(
                _ACTOR_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="actor_uid"
            )
        actor_id = actor.id

    filters = AuditFilter(
        shop_id=shop.id, category=category, actor_id=actor_id, start=start, end=end
    )
    rows, total = await list_audit_logs(db, filters=filters, page=page, limit=limit)
    return (
        AuditListResponse(
            entries=[
                AuditEntryPublic(
                    uid=entry.uid,
                    action=entry.action,
                    entity_type=entry.entity_type,
                    before=entry.before_state,
                    after=entry.after_state,
                    actor=AuditActor(
                        uid=actor.uid, name=actor.name, is_platform_admin=actor.is_superuser
                    ),
                    created_at=entry.created_at,
                )
                for entry, actor in rows
            ]
        ),
        total,
    )
