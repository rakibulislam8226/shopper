"""ShopInvite — a pending offer to join a shop, redeemed through a link.

Only a SHA-256 hash of the link's token is stored, so a leaked database row
can't be turned back into a working link. Rows are never deleted: an invite
ends by being accepted (``accepted_at``) or cancelled (``revoked_at``), or by
simply passing ``expires_at``.
"""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import BaseModel
from app.db.enums import MEMBERSHIP_ROLE_ENUM, MembershipRole

if TYPE_CHECKING:
    from app.modules.shops.models import Shop
    from app.modules.users.models import User


class ShopInvite(BaseModel):
    __tablename__ = "shop_invites"
    __table_args__ = (
        # At most one open (not accepted, not cancelled) invite per phone per
        # shop — a second "invite" for the same person is a resend instead.
        Index(
            "uq_shop_invites_open_phone",
            "shop_id",
            "phone",
            unique=True,
            postgresql_where=text("accepted_at IS NULL AND revoked_at IS NULL"),
        ),
    )

    shop_id: Mapped[int] = mapped_column(
        ForeignKey("shops.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    role: Mapped[MembershipRole] = mapped_column(MEMBERSHIP_ROLE_ENUM, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str] = mapped_column(String(32), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)

    invited_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(nullable=True)
    accepted_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    revoked_at: Mapped[datetime | None] = mapped_column(nullable=True)

    shop: Mapped[Shop] = relationship()
    invited_by: Mapped[User] = relationship(foreign_keys=[invited_by_user_id])

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<ShopInvite id={self.id} shop_id={self.shop_id} role={self.role.value}>"
