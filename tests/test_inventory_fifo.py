"""FIFO allocation — pure logic, no database required."""

from __future__ import annotations

from decimal import Decimal

import pytest

import app.db.models  # noqa: F401  (registers every mapper before service import)
from app.modules.inventory.service import allocate_fifo

D = Decimal


def test_takes_from_oldest_batch_first() -> None:
    assert allocate_fifo([(1, D("5")), (2, D("10"))], D("3")) == [(1, D("3"))]


def test_spills_into_next_batch() -> None:
    assert allocate_fifo([(1, D("5")), (2, D("10"))], D("7.5")) == [
        (1, D("5")),
        (2, D("2.5")),
    ]


def test_exact_total_consumes_everything() -> None:
    assert allocate_fifo([(1, D("1.25")), (2, D("0.75"))], D("2")) == [
        (1, D("1.25")),
        (2, D("0.75")),
    ]


def test_skips_empty_batches() -> None:
    assert allocate_fifo([(1, D("0")), (2, D("4"))], D("4")) == [(2, D("4"))]


def test_insufficient_stock_raises() -> None:
    with pytest.raises(ValueError):
        allocate_fifo([(1, D("1"))], D("2"))


@pytest.mark.parametrize("quantity", [D("0"), D("-1")])
def test_non_positive_quantity_raises(quantity: Decimal) -> None:
    with pytest.raises(ValueError):
        allocate_fifo([(1, D("5"))], quantity)
