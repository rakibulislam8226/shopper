"""Request/response schemas for the inventory module.

Money and quantities are ``Decimal`` with two decimal places, matching the
``Numeric(12, 2)`` columns they land in. Never float.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.validation import is_future_date
from app.db.enums import InventoryMovementType, MembershipRole

# Numeric(12, 2) holds at most 10 integer digits. Inputs are capped well below
# that; the service additionally checks the derived totals.
_MAX_QUANTITY = 1_000_000
_MAX_MONEY = Decimal("99999999.99")


class InventoryProductRef(BaseModel):
    uid: UUID
    name: str
    sku: str | None
    unit: str


class InventoryBatchPublic(BaseModel):
    """One FIFO cost lot.

    Cost fields are ``None`` for a salesman — they can see what stock exists,
    not what the shop paid for it.
    """

    uid: UUID
    product: InventoryProductRef
    quantity: int
    remaining_quantity: int
    unit_cost: Decimal | None
    carry_cost: Decimal | None
    other_cost: Decimal | None
    total_cost: Decimal | None
    min_price: Decimal | None
    sale_price: Decimal | None
    supplier_name: str | None
    purchased_at: date
    created_at: datetime


class InventoryMovementPublic(BaseModel):
    uid: UUID
    product: InventoryProductRef
    batch_uid: UUID
    type: InventoryMovementType
    quantity_change: int
    balance_after: int
    note: str | None
    created_by_name: str
    created_at: datetime


class BatchesListResponse(BaseModel):
    batches: list[InventoryBatchPublic]
    viewer_role: MembershipRole


class BatchDetailResponse(BaseModel):
    batch: InventoryBatchPublic
    viewer_role: MembershipRole


class MovementsListResponse(BaseModel):
    movements: list[InventoryMovementPublic]
    viewer_role: MembershipRole


class StockInRequest(BaseModel):
    """Receive stock: creates one new batch at its own unit cost.

    Name the product by ``product_uid``, or by ``product_name``: an existing
    product with that name (case-insensitive) is used, otherwise a new one is
    created with just the name, all in the same transaction as the stock-in.
    """

    model_config = ConfigDict(str_strip_whitespace=True)

    product_uid: UUID | None = None
    product_name: str | None = Field(default=None, min_length=1, max_length=255)
    quantity: int = Field(gt=0, le=_MAX_QUANTITY)
    # Price paid for the goods, either per unit or for the whole quantity.
    unit_cost: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    purchase_total: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    carry_cost: Decimal = Field(default=Decimal("0"), ge=0, le=_MAX_MONEY, decimal_places=2)
    other_cost: Decimal = Field(default=Decimal("0"), ge=0, le=_MAX_MONEY, decimal_places=2)
    min_price: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    sale_price: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    purchased_at: date | None = None
    supplier_name: str | None = Field(default=None, max_length=255)
    note: str | None = Field(default=None, max_length=500)

    @field_validator("purchased_at")
    @classmethod
    def _not_in_future(cls, value: date | None) -> date | None:
        if value is not None and is_future_date(value):
            raise ValueError("Purchase date can't be in the future")
        return value

    @model_validator(mode="after")
    def _one_product(self) -> StockInRequest:
        if (self.product_uid is None) == (self.product_name is None):
            raise ValueError("Pick a product or type a new product name")
        if (self.unit_cost is None) == (self.purchase_total is None):
            raise ValueError("Enter either the unit cost or the total price")
        if (
            self.sale_price is not None
            and self.min_price is not None
            and self.sale_price < self.min_price
        ):
            raise ValueError("Sale price can't be below the minimum price")
        return self


class AdjustBatchRequest(BaseModel):
    """Manual correction on one batch. Signed: negative removes stock."""

    quantity_change: int = Field(ge=-_MAX_QUANTITY, le=_MAX_QUANTITY)
    note: str = Field(min_length=1, max_length=500)

    @field_validator("quantity_change")
    @classmethod
    def _non_zero(cls, value: Decimal) -> Decimal:
        if value == 0:
            raise ValueError("Quantity change can't be zero")
        return value


class StockOutRequest(BaseModel):
    """Remove stock from a product, consuming its oldest batches first (FIFO)."""

    product_uid: UUID
    quantity: int = Field(gt=0, le=_MAX_QUANTITY)
    note: str = Field(min_length=1, max_length=500)


class StockOutResponse(BaseModel):
    product_uid: UUID
    stock_quantity: int
    movements: list[InventoryMovementPublic]
