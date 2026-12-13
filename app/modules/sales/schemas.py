"""Request/response schemas for the sales module.

Money and quantities are ``Decimal`` with two decimal places, matching the
``Numeric(12, 2)`` columns they land in. Never float.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.db.enums import MembershipRole

_MAX_QUANTITY = 1_000_000
_MAX_MONEY = Decimal("99999999.99")
MAX_CART_ITEMS = 50


class SaleProductRef(BaseModel):
    uid: UUID
    name: str
    sku: str | None
    unit: str


class SaleItemRequest(BaseModel):
    product_uid: UUID
    # Sell from this batch only; omitted, the oldest batches are used (FIFO).
    batch_uid: UUID | None = None
    quantity: int = Field(gt=0, le=_MAX_QUANTITY)
    unit_price: Decimal = Field(ge=0, le=_MAX_MONEY, decimal_places=2)


class CheckoutRequest(BaseModel):
    """One checkout: several products sold together, all-or-nothing."""

    items: list[SaleItemRequest] = Field(min_length=1, max_length=MAX_CART_ITEMS)
    sold_for: str | None = Field(default=None, max_length=255)


class SalePublic(BaseModel):
    """One sale row. A checkout line that spans several FIFO batches is
    recorded as one row per batch, so a line can come back as several rows."""

    uid: UUID
    product: SaleProductRef
    batch_uid: UUID
    quantity: int
    unit_price: Decimal
    total_amount: Decimal
    returned_quantity: int
    refunded_amount: Decimal
    sold_for: str | None
    sold_by_name: str
    sold_at: datetime


class CheckoutResponse(BaseModel):
    sales: list[SalePublic]
    total_amount: Decimal


class SalesSummary(BaseModel):
    """Totals over every sale matching the list's filters, not just one page."""

    count: int
    gross_amount: Decimal
    refunded_amount: Decimal
    net_amount: Decimal


class SalesListResponse(BaseModel):
    sales: list[SalePublic]
    summary: SalesSummary
    viewer_role: MembershipRole


class SaleReturnRequest(BaseModel):
    quantity: int = Field(gt=0, le=_MAX_QUANTITY)
    # Omitted → the full price of the returned units.
    refund_amount: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    reason: str | None = Field(default=None, max_length=500)


class SaleReturnPublic(BaseModel):
    uid: UUID
    sale_uid: UUID
    quantity: int
    refund_amount: Decimal
    reason: str | None
    returned_at: datetime
