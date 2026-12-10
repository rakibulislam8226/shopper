"""Response schemas for the audit log."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel


class AuditActor(BaseModel):
    uid: UUID
    name: str
    # A platform admin acting on the shop (approve, suspend…), not a member.
    is_platform_admin: bool


class AuditEntryPublic(BaseModel):
    uid: UUID
    action: str
    entity_type: str
    before: dict[str, Any] | None
    after: dict[str, Any] | None
    actor: AuditActor
    created_at: datetime


class AuditListResponse(BaseModel):
    entries: list[AuditEntryPublic]
