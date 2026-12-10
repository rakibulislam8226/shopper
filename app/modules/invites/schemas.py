"""Request/response schemas for staff invites."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.db.enums import MembershipRole
from app.modules.users.schemas import LoginResponse

InviteStatus = Literal["pending", "expired", "accepted", "cancelled"]

_INVITABLE_ROLES = (MembershipRole.MANAGER, MembershipRole.SALESMAN)


class CreateInviteRequest(BaseModel):
    """Body for `POST /api/shops/{shop_uid}/invites`."""

    name: str = Field(min_length=1, max_length=255)
    phone: str = Field(min_length=3, max_length=32, examples=["01700000000"])
    role: MembershipRole

    @model_validator(mode="after")
    def _validate(self) -> CreateInviteRequest:
        self.name = self.name.strip()
        self.phone = self.phone.strip()
        if not self.name:
            raise ValueError("Name is required")
        if self.role not in _INVITABLE_ROLES:
            raise ValueError("role must be 'manager' or 'salesman'")
        return self


class InvitePublic(BaseModel):
    """One invite as the shop's owner/manager sees it."""

    uid: UUID
    name: str
    phone: str
    role: MembershipRole
    status: InviteStatus
    invited_by: str
    expires_at: datetime
    created_at: datetime


class InviteLinkResponse(BaseModel):
    """Returned on create and resend — the only time the link is visible,
    since the server keeps just a hash of its token."""

    invite: InvitePublic
    invite_url: str


class InvitesListResponse(BaseModel):
    invites: list[InvitePublic]


class InvitePreview(BaseModel):
    """What the invited person sees on the link's landing page."""

    shop_name: str
    role: MembershipRole
    name: str
    phone: str
    invited_by: str
    expires_at: datetime
    has_account: bool


class AcceptInviteRequest(BaseModel):
    """Body for `POST /api/invites/{token}/accept`.

    A new account needs ``password`` + ``confirm_password``. An existing
    account (the phone is already registered) proves ownership with its
    current ``password``; ``confirm_password`` is then ignored.
    """

    password: str = Field(min_length=1, max_length=128)
    confirm_password: str | None = Field(default=None, max_length=128)


class AcceptInviteResponse(LoginResponse):
    shop_uid: UUID
