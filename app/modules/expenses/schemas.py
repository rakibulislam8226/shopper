"""Request/response schemas for shop expenses. Money is ``Decimal``, never float."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.validation import blank_to_none, is_future_date, reject_explicit_null

_MAX_MONEY = Decimal("99999999.99")


def _not_in_future(value: date | None) -> date | None:
    if value is not None and is_future_date(value):
        raise ValueError("Expense date can't be in the future")
    return value


class ExpenseCategoryPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    uid: UUID
    name: str


class CreateExpenseCategoryRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=255)


class ExpenseCategoriesResponse(BaseModel):
    categories: list[ExpenseCategoryPublic]


class ExpenseStaffRef(BaseModel):
    uid: UUID
    name: str


class ExpensePublic(BaseModel):
    uid: UUID
    category: ExpenseCategoryPublic
    amount: Decimal
    expense_date: date
    description: str | None
    staff: ExpenseStaffRef | None
    added_by_name: str
    created_at: datetime


class CreateExpenseRequest(BaseModel):
    category_uid: UUID
    amount: Decimal = Field(gt=0, le=_MAX_MONEY, decimal_places=2)
    expense_date: date
    description: str | None = Field(default=None, max_length=500)
    # Set when the expense is a payment to a staff member (salary, advance…).
    staff_uid: UUID | None = None

    _check_date = field_validator("expense_date")(_not_in_future)


class UpdateExpenseRequest(BaseModel):
    """Only the fields sent (``model_fields_set``) change; ``staff_uid: null``
    clears the staff link, omitting it leaves it as-is."""

    category_uid: UUID | None = None
    amount: Decimal | None = Field(default=None, gt=0, le=_MAX_MONEY, decimal_places=2)
    expense_date: date | None = None
    description: str | None = Field(default=None, max_length=500)
    staff_uid: UUID | None = None

    _check_date = field_validator("expense_date")(_not_in_future)
    _blank = field_validator("description", mode="before")(blank_to_none)

    @model_validator(mode="after")
    def _required_stay_set(self) -> UpdateExpenseRequest:
        reject_explicit_null(self, "category_uid", "amount", "expense_date")
        return self


class CategoryTotal(BaseModel):
    uid: UUID
    name: str
    amount: Decimal


class ExpensesSummary(BaseModel):
    """Totals over every expense matching the filters, not just one page."""

    count: int
    total_amount: Decimal
    by_category: list[CategoryTotal]


class ExpensesListResponse(BaseModel):
    expenses: list[ExpensePublic]
    summary: ExpensesSummary
