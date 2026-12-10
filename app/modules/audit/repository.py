"""Database access for the audit log. Read-only — rows are written by
``audit.service.record_audit`` inside each module's own transaction."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.audit.models import AuditLog
from app.modules.users.models import User


@dataclass(frozen=True)
class AuditFilter:
    shop_id: int
    # The part of the action before the dot: "product", "sale", "expense"…
    category: str | None = None
    actor_id: int | None = None
    start: datetime | None = None
    end: datetime | None = None

    def conditions(self) -> list[Any]:
        conditions: list[Any] = [AuditLog.shop_id == self.shop_id]
        if self.category:
            conditions.append(AuditLog.action.startswith(f"{self.category}.", autoescape=True))
        if self.actor_id is not None:
            conditions.append(AuditLog.actor_user_id == self.actor_id)
        if self.start is not None:
            conditions.append(AuditLog.created_at >= self.start)
        if self.end is not None:
            conditions.append(AuditLog.created_at < self.end)
        return conditions


async def list_audit_logs(
    db: AsyncSession, *, filters: AuditFilter, page: int, limit: int
) -> tuple[list[tuple[AuditLog, User]], int]:
    total = await db.scalar(select(func.count()).select_from(AuditLog).where(*filters.conditions()))
    result = await db.execute(
        select(AuditLog, User)
        .join(User, User.id == AuditLog.actor_user_id)
        .where(*filters.conditions())
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    return [(row[0], row[1]) for row in result.all()], total or 0
