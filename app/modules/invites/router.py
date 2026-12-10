"""Staff invite routes: shop-scoped management plus the public link endpoints."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Path, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.core.rate_limit import rate_limit
from app.core.response import success_response
from app.db.session import get_db
from app.modules.invites import service
from app.modules.invites.schemas import AcceptInviteRequest, CreateInviteRequest
from app.modules.users.models import User

router = APIRouter(tags=["invites"])
public_router = APIRouter(tags=["invites"])

_Token = Path(min_length=20, max_length=128)


@router.post("/{shop_uid}/invites", summary="Invite a manager or salesman by link")
async def create_invite(
    shop_uid: UUID,
    payload: CreateInviteRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.create_invite(db, shop_uid=shop_uid, actor=current_user, payload=payload)
    return success_response(
        data=result.model_dump(mode="json"),
        message="Invite link created",
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/{shop_uid}/invites", summary="List a shop's open invites")
async def list_invites(
    shop_uid: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.list_invites(db, shop_uid=shop_uid, actor=current_user)
    return success_response(data=result.model_dump(mode="json"), status_code=status.HTTP_200_OK)


@router.post("/{shop_uid}/invites/{invite_uid}/resend", summary="Issue a fresh invite link")
async def resend_invite(
    shop_uid: UUID,
    invite_uid: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    result = await service.resend_invite(
        db, shop_uid=shop_uid, actor=current_user, invite_uid=invite_uid
    )
    return success_response(
        data=result.model_dump(mode="json"),
        message="New invite link created",
        status_code=status.HTTP_200_OK,
    )


@router.delete("/{shop_uid}/invites/{invite_uid}", summary="Cancel an invite")
async def cancel_invite(
    shop_uid: UUID,
    invite_uid: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    await service.cancel_invite(db, shop_uid=shop_uid, actor=current_user, invite_uid=invite_uid)
    return success_response(message="Invite cancelled", status_code=status.HTTP_200_OK)


@public_router.get("/{token}", summary="Show what an invite link is for")
@rate_limit(times=30, seconds=60)
async def preview_invite(
    token: str = _Token,
    db: AsyncSession = Depends(get_db),
) -> JSONResponse:
    result = await service.preview_invite(db, token=token)
    return success_response(data=result.model_dump(mode="json"), status_code=status.HTTP_200_OK)


@public_router.post("/{token}/accept", summary="Accept an invite and sign in")
@rate_limit(times=10, seconds=60)  # guards the existing-account password check
async def accept_invite(
    payload: AcceptInviteRequest,
    token: str = _Token,
    db: AsyncSession = Depends(get_db),
) -> JSONResponse:
    result = await service.accept_invite(db, token=token, payload=payload)
    return success_response(
        data=result.model_dump(mode="json"),
        message="Welcome to the shop",
        status_code=status.HTTP_200_OK,
    )
