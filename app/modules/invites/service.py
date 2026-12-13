"""Business logic for staff invites.

Flow: an owner/manager creates an invite for a name + phone + role and gets a
one-time link (``/invite/<token>``) to share however they like. Opening the
link shows the shop and role; accepting it either creates the account with a
password the invitee chooses, or — when the phone is already registered —
asks for that account's current password. Either way the invitee ends up an
active member and signed in.
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.core.security import hash_password, verify_password
from app.db.enums import MembershipRole, MembershipStatus, ShopStatus
from app.modules.audit.service import record_audit
from app.modules.invites.models import ShopInvite
from app.modules.invites.repository import (
    get_invite_by_token_hash,
    get_invite_by_uid,
    get_open_invite_for_phone,
    list_open_invites,
)
from app.modules.invites.schemas import (
    AcceptInviteRequest,
    AcceptInviteResponse,
    CreateInviteRequest,
    InviteLinkResponse,
    InvitePreview,
    InvitePublic,
    InvitesListResponse,
    InviteStatus,
)
from app.modules.memberships.repository import get_membership
from app.modules.memberships.service import attach_member, require_shop_manager
from app.modules.shops.models import Shop
from app.modules.users.models import User
from app.modules.users.repository import get_user_by_phone, get_user_by_uid
from app.modules.users.schemas import UserPublic
from app.modules.users.service import issue_tokens

logger = get_logger(__name__)

INVITE_TTL = timedelta(days=7)
_MIN_PASSWORD_LENGTH = 8

_ONLY_OWNER_INVITES_MANAGER = "Only the shop owner can invite a manager"
_ALREADY_A_MEMBER = "This phone number already belongs to a member of this shop"
_ALREADY_INVITED = (
    "This phone number already has a pending invite — resend or cancel it from the list"
)
_INVITE_NOT_FOUND = "Invite not found"
_INVITE_CLOSED = "This invite is no longer open"
_LINK_INVALID = "This invite link is not valid"
_LINK_USED = "This invite has already been used"
_LINK_CANCELLED = "This invite was cancelled. Ask the shop for a new link."
_LINK_EXPIRED = "This invite has expired. Ask the shop for a new link."
_SHOP_GONE = "This shop is no longer available"
_WRONG_PASSWORD = "Incorrect password for this account"
_ACCOUNT_INACTIVE = "This account has been deactivated. Contact your administrator."


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def invite_status(invite: ShopInvite, now: datetime) -> InviteStatus:
    if invite.accepted_at is not None:
        return "accepted"
    if invite.revoked_at is not None:
        return "cancelled"
    if invite.expires_at <= now:
        return "expired"
    return "pending"


def _invite_url(token: str) -> str:
    return f"{settings.web_base_url.rstrip('/')}/invite/{token}"


def _new_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def _public(invite: ShopInvite, *, inviter_name: str, now: datetime) -> InvitePublic:
    return InvitePublic(
        uid=invite.uid,
        name=invite.name,
        phone=invite.phone,
        role=invite.role,
        status=invite_status(invite, now),
        invited_by=inviter_name,
        expires_at=invite.expires_at,
        created_at=invite.created_at,
    )


def _check_role_rights(actor_role: MembershipRole, invite_role: MembershipRole) -> None:
    """Same rule as direct add: only the owner hands out the manager role."""
    if invite_role == MembershipRole.MANAGER and actor_role != MembershipRole.OWNER:
        raise AppError(_ONLY_OWNER_INVITES_MANAGER, status_code=status.HTTP_403_FORBIDDEN)


async def create_invite(
    db: AsyncSession, *, shop_uid: UUID, actor: User, payload: CreateInviteRequest
) -> InviteLinkResponse:
    shop, actor_membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=actor.id)
    _check_role_rights(actor_membership.role, payload.role)

    existing_user = await get_user_by_phone(db, payload.phone)
    if existing_user is not None:
        membership = await get_membership(db, user_id=existing_user.id, shop_id=shop.id)
        if membership is not None and membership.status == MembershipStatus.ACTIVE:
            raise AppError(_ALREADY_A_MEMBER, status_code=status.HTTP_409_CONFLICT, field="phone")

    now = datetime.now(UTC)
    open_invite = await get_open_invite_for_phone(db, shop_id=shop.id, phone=payload.phone)
    if open_invite is not None:
        if open_invite.expires_at > now:
            raise AppError(_ALREADY_INVITED, status_code=status.HTTP_409_CONFLICT, field="phone")
        # A stale, expired invite shouldn't block a fresh one.
        open_invite.revoked_at = now
        await db.flush()

    token, token_hash = _new_token()
    invite = ShopInvite(
        shop_id=shop.id,
        role=payload.role,
        name=payload.name,
        phone=payload.phone,
        token_hash=token_hash,
        invited_by_user_id=actor.id,
        expires_at=now + INVITE_TTL,
    )
    db.add(invite)
    await db.flush()
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=actor.id,
        action="member.invited",
        entity_type="ShopInvite",
        entity_id=invite.id,
        after={"name": invite.name, "phone": invite.phone, "role": invite.role},
    )
    await db.commit()
    await db.refresh(invite)

    logger.info("shop_invite_created", shop_uid=str(shop.uid), invite_uid=str(invite.uid))
    return InviteLinkResponse(
        invite=_public(invite, inviter_name=actor.name, now=now), invite_url=_invite_url(token)
    )


async def list_invites(db: AsyncSession, *, shop_uid: UUID, actor: User) -> InvitesListResponse:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=actor.id)
    now = datetime.now(UTC)
    invites = await list_open_invites(db, shop_id=shop.id)
    return InvitesListResponse(
        invites=[_public(i, inviter_name=i.invited_by.name, now=now) for i in invites]
    )


async def _require_open_invite(
    db: AsyncSession, *, shop_uid: UUID, actor: User, invite_uid: UUID
) -> tuple[Shop, ShopInvite]:
    shop, actor_membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=actor.id)
    invite = await get_invite_by_uid(db, shop_id=shop.id, uid=invite_uid)
    if invite is None:
        raise AppError(_INVITE_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    if invite.accepted_at is not None or invite.revoked_at is not None:
        raise AppError(_INVITE_CLOSED, status_code=status.HTTP_409_CONFLICT)
    _check_role_rights(actor_membership.role, invite.role)
    return shop, invite


async def resend_invite(
    db: AsyncSession, *, shop_uid: UUID, actor: User, invite_uid: UUID
) -> InviteLinkResponse:
    """Issue a fresh link (the old one stops working) and restart the 7-day clock."""
    shop, invite = await _require_open_invite(
        db, shop_uid=shop_uid, actor=actor, invite_uid=invite_uid
    )
    now = datetime.now(UTC)
    token, invite.token_hash = _new_token()
    invite.expires_at = now + INVITE_TTL
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=actor.id,
        action="member.invite_resent",
        entity_type="ShopInvite",
        entity_id=invite.id,
        after={"name": invite.name, "role": invite.role},
    )
    await db.commit()

    logger.info("shop_invite_resent", shop_uid=str(shop.uid), invite_uid=str(invite.uid))
    return InviteLinkResponse(
        invite=_public(invite, inviter_name=invite.invited_by.name, now=now),
        invite_url=_invite_url(token),
    )


async def cancel_invite(db: AsyncSession, *, shop_uid: UUID, actor: User, invite_uid: UUID) -> None:
    shop, invite = await _require_open_invite(
        db, shop_uid=shop_uid, actor=actor, invite_uid=invite_uid
    )
    invite.revoked_at = datetime.now(UTC)
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=actor.id,
        action="member.invite_cancelled",
        entity_type="ShopInvite",
        entity_id=invite.id,
        before={"name": invite.name, "role": invite.role},
    )
    await db.commit()
    logger.info("shop_invite_cancelled", shop_uid=str(shop.uid), invite_uid=str(invite.uid))


def _ensure_redeemable(invite: ShopInvite | None, now: datetime) -> ShopInvite:
    if invite is None:
        raise AppError(_LINK_INVALID, status_code=status.HTTP_404_NOT_FOUND)
    state = invite_status(invite, now)
    if state == "accepted":
        raise AppError(_LINK_USED, status_code=status.HTTP_410_GONE)
    if state == "cancelled":
        raise AppError(_LINK_CANCELLED, status_code=status.HTTP_410_GONE)
    if state == "expired":
        raise AppError(_LINK_EXPIRED, status_code=status.HTTP_410_GONE)
    if invite.shop.status in (ShopStatus.REMOVED, ShopStatus.REJECTED):
        raise AppError(_SHOP_GONE, status_code=status.HTTP_410_GONE)
    return invite


async def preview_invite(db: AsyncSession, *, token: str) -> InvitePreview:
    invite = _ensure_redeemable(
        await get_invite_by_token_hash(db, hash_token(token)), datetime.now(UTC)
    )
    return InvitePreview(
        shop_name=invite.shop.name,
        role=invite.role,
        name=invite.name,
        phone=invite.phone,
        invited_by=invite.invited_by.name,
        expires_at=invite.expires_at,
        has_account=await get_user_by_phone(db, invite.phone) is not None,
    )


async def accept_invite(
    db: AsyncSession, *, token: str, payload: AcceptInviteRequest
) -> AcceptInviteResponse:
    """Join the shop and sign in. The invite row is locked, so a double
    submit or two tabs can't redeem it twice."""
    now = datetime.now(UTC)
    invite = _ensure_redeemable(
        await get_invite_by_token_hash(db, hash_token(token), for_update=True), now
    )
    shop = invite.shop

    user = await get_user_by_phone(db, invite.phone)
    created_new_account = user is None
    if user is None:
        if len(payload.password) < _MIN_PASSWORD_LENGTH:
            raise AppError(
                "Password must be at least {length} characters",
                params={"length": _MIN_PASSWORD_LENGTH},
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                field="password",
            )
        if payload.password != payload.confirm_password:
            raise AppError(
                "Password and confirm password do not match",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                field="confirm_password",
            )
        user = User(
            name=invite.name, phone=invite.phone, password_hash=hash_password(payload.password)
        )
        db.add(user)
        await db.flush()
    else:
        if not verify_password(payload.password, user.password_hash):
            # 400, not 401: the client treats a 401 as a stale session to refresh.
            raise AppError(
                _WRONG_PASSWORD, status_code=status.HTTP_400_BAD_REQUEST, field="password"
            )
        if not user.is_active:
            raise AppError(_ACCOUNT_INACTIVE, status_code=status.HTTP_403_FORBIDDEN)

    membership = await attach_member(
        db, user=user, shop=shop, role=invite.role, invited_by_user_id=invite.invited_by_user_id
    )
    invite.accepted_at = now
    invite.accepted_user_id = user.id
    if shop.status == ShopStatus.ACTIVE:
        user.last_active_shop_id = shop.id
    user.last_login_at = now
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user.id,
        action="member.joined",
        entity_type="ShopMembership",
        entity_id=membership.id,
        after={"name": user.name, "role": invite.role, "new_account": created_new_account},
    )
    await db.commit()

    # Re-read with active_shop eager-loaded for the response.
    fresh_user = await get_user_by_uid(db, user.uid)
    assert fresh_user is not None
    tokens = await issue_tokens(fresh_user)
    logger.info(
        "shop_invite_accepted",
        shop_uid=str(shop.uid),
        user_uid=str(fresh_user.uid),
        created_new_account=created_new_account,
    )
    return AcceptInviteResponse(
        user=UserPublic.model_validate(fresh_user), tokens=tokens, shop_uid=shop.uid
    )
