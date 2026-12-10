"""Landed-cost refund cap for supplier returns — pure logic, no database."""

from __future__ import annotations

from decimal import Decimal

import app.db.models  # noqa: F401  (registers every mapper before service import)
from app.modules.purchases.service import landed_cost

D = Decimal


def test_unit_cost_only() -> None:
    assert landed_cost(D("50"), D("0"), D("10"), D("3")) == D("150.00")


def test_includes_share_of_carry_cost() -> None:
    # 10 units, ৳30 freight → ৳3 per unit on top of ৳50.
    assert landed_cost(D("50"), D("30"), D("10"), D("4")) == D("212.00")


def test_rounds_to_cents() -> None:
    # 3 units, ৳10 freight → ৳3.333… per unit; 1 unit lands at ৳23.33.
    assert landed_cost(D("20"), D("10"), D("3"), D("1")) == D("23.33")


def test_zero_quantity_batch_has_no_carry_share() -> None:
    assert landed_cost(D("20"), D("10"), D("0"), D("1")) == D("20.00")
