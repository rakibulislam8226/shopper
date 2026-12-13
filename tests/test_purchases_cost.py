"""Landed-cost refund cap for supplier returns — pure logic, no database."""

from __future__ import annotations

from decimal import Decimal

import app.db.models  # noqa: F401  (registers every mapper before service import)
from app.modules.inventory.models import InventoryBatch
from app.modules.purchases.service import landed_cost, refundable_lot_cost

D = Decimal


def test_share_of_lot_cost() -> None:
    # 10 units for ৳500 → 3 units are ৳150.
    assert landed_cost(D("500"), 10, 3) == D("150.00")


def test_rounds_to_cents() -> None:
    # 3 units for ৳70 → 1 unit is ৳23.333…
    assert landed_cost(D("70"), 3, 1) == D("23.33")


def test_whole_lot_is_exact() -> None:
    # A total that doesn't divide evenly still refunds exactly when all return.
    assert landed_cost(D("100"), 3, 3) == D("100.00")


def test_empty_lot_refunds_nothing() -> None:
    assert landed_cost(D("20"), 0, 1) == D("0.00")


def test_other_costs_are_not_refundable() -> None:
    batch = InventoryBatch(
        quantity=10,
        unit_cost=D("50"),
        carry_cost=D("30"),
        other_cost=D("20"),
        total_unit_cost=D("550"),
    )
    assert refundable_lot_cost(batch) == D("530")
