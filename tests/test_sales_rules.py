"""Sales pricing rules — pure logic, no database required."""

from __future__ import annotations

from decimal import Decimal

import pytest

import app.db.models  # noqa: F401  (registers every mapper before service import)
from app.modules.sales.schemas import CheckoutRequest
from app.modules.sales.service import money, price_floor

D = Decimal


def test_money_rounds_half_up_to_cents() -> None:
    assert money(D("2.345")) == D("2.35")
    assert money(D("2.344")) == D("2.34")
    assert money(D("10")) == D("10.00")


def test_batch_floor_wins_over_product_floor() -> None:
    assert price_floor(D("5"), D("9")) == D("5")


def test_product_floor_used_when_batch_has_none() -> None:
    assert price_floor(None, D("9")) == D("9")


def test_no_floor_when_neither_set() -> None:
    assert price_floor(None, None) is None


def test_checkout_requires_an_item() -> None:
    with pytest.raises(ValueError):
        CheckoutRequest.model_validate({"items": []})
