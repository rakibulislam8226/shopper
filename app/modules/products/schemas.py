"""Request/response schemas for the products module."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.validation import blank_to_none, reject_explicit_null
from app.db.enums import MembershipRole

_MAX_MONEY = Decimal("99999999.99")
DEFAULT_UNIT = "pcs"
_STRIP = ConfigDict(str_strip_whitespace=True)


class ProductCategoryPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    uid: UUID
    name: str


class CreateCategoryRequest(BaseModel):
    model_config = _STRIP

    name: str = Field(min_length=1, max_length=255)


class CategoriesListResponse(BaseModel):
    categories: list[ProductCategoryPublic]


class ProductStock(BaseModel):
    """Lifetime quantities from the movement ledger, kept apart so a shop sees
    what it bought and where it went. ``current`` = purchased - sold +
    customer_returned - supplier_returned + adjusted."""

    purchased: int
    sold: int
    customer_returned: int
    supplier_returned: int
    adjusted: int
    current: int


class ProductPublic(BaseModel):
    uid: UUID
    name: str
    sku: str | None
    unit: str
    description: str | None
    image: str | None
    category: ProductCategoryPublic | None
    stock_quantity: int
    stock: ProductStock
    min_price: Decimal | None
    is_active: bool
    created_at: datetime


class CreateProductRequest(BaseModel):
    model_config = _STRIP

    name: str = Field(min_length=1, max_length=255)
    sku: str | None = Field(default=None, max_length=64)
    unit: str = Field(default=DEFAULT_UNIT, min_length=1, max_length=32)
    description: str | None = Field(default=None, max_length=2000)
    min_price: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    category_uid: UUID | None = None

    _blank = field_validator("sku", "description", mode="before")(blank_to_none)


class UpdateProductRequest(BaseModel):
    """Every field is optional — only what's sent (``model_fields_set``) changes.

    ``category_uid: null`` clears the category; omitting the field leaves it
    as-is — the two are told apart via ``model_fields_set``, not the value.
    """

    model_config = _STRIP

    name: str | None = Field(default=None, min_length=1, max_length=255)
    sku: str | None = Field(default=None, max_length=64)
    unit: str | None = Field(default=None, min_length=1, max_length=32)
    description: str | None = Field(default=None, max_length=2000)
    min_price: Decimal | None = Field(default=None, ge=0, le=_MAX_MONEY, decimal_places=2)
    category_uid: UUID | None = None

    _blank = field_validator("sku", "description", mode="before")(blank_to_none)

    @model_validator(mode="after")
    def _required_stay_set(self) -> UpdateProductRequest:
        reject_explicit_null(self, "name", "unit")
        return self


class ProductsListResponse(BaseModel):
    products: list[ProductPublic]
    viewer_role: MembershipRole
