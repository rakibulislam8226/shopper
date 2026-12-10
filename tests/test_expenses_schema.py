"""Expense request validation — no database required."""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from pydantic import ValidationError

from app.modules.expenses.schemas import CreateExpenseRequest, UpdateExpenseRequest

CATEGORY = "11111111-1111-1111-1111-111111111111"


def test_rejects_future_date() -> None:
    with pytest.raises(ValidationError):
        CreateExpenseRequest.model_validate(
            {
                "category_uid": CATEGORY,
                "amount": "10",
                # +2: "tomorrow" is still today somewhere (UTC+14), so it is allowed.
                "expense_date": str(date.today() + timedelta(days=2)),
            }
        )


def test_rejects_zero_amount() -> None:
    with pytest.raises(ValidationError):
        CreateExpenseRequest.model_validate(
            {"category_uid": CATEGORY, "amount": "0", "expense_date": str(date.today())}
        )


def test_update_tells_null_apart_from_omitted() -> None:
    cleared = UpdateExpenseRequest.model_validate({"staff_uid": None})
    untouched = UpdateExpenseRequest.model_validate({"amount": "5"})
    assert "staff_uid" in cleared.model_fields_set
    assert "staff_uid" not in untouched.model_fields_set
