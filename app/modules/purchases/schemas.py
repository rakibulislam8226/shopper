"""Request/response schemas for purchase (supplier) returns. Money is Decimal."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

_MAX_QUANTITY = Decimal("1000000")
_MAX_MONEY = Decimal("99999999.99")


class PurchaseReturnRequest(BaseModel):
    batch_uid: UUID
    quantity: Decimal = Field(gt=0, le=_MAX_QUANTITY, decimal_places=2)
    # Omitted → the landed cost of the returned units.
    refund_amount: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    reason: str | None = Field(default=None, max_length=500)


class PurchaseReturnProductRef(BaseModel):
    uid: UUID
    name: str
    unit: str


class PurchaseReturnPublic(BaseModel):
    uid: UUID
    product: PurchaseReturnProductRef
    batch_uid: UUID
    batch_purchased_at: date
    supplier_name: str | None
    quantity: Decimal
    refund_amount: Decimal
    reason: str | None
    processed_by_name: str
    returned_at: datetime


class PurchaseReturnsListResponse(BaseModel):
    returns: list[PurchaseReturnPublic]
    total_refunded: Decimal
