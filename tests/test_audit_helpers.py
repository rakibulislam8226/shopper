"""Audit snapshot helpers — pure logic, no database required."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from uuid import UUID

import app.db.models  # noqa: F401  (registers every mapper before service import)
from app.db.enums import MembershipRole
from app.modules.audit.service import _jsonable, changed_fields


def test_changed_fields_keeps_only_differences() -> None:
    before = {"name": "Rice", "min_price": Decimal("10"), "unit": "kg"}
    after = {"name": "Rice", "min_price": Decimal("12"), "unit": "kg"}
    assert changed_fields(before, after) == (
        {"min_price": Decimal("10")},
        {"min_price": Decimal("12")},
    )


def test_unchanged_values_are_dropped() -> None:
    old, new = changed_fields({"amount": Decimal("10")}, {"amount": Decimal("10")})
    assert old == new == {}


def test_jsonable_converts_domain_types() -> None:
    value = {
        "amount": Decimal("1.50"),
        "role": MembershipRole.MANAGER,
        "on": date(2026, 12, 10),
        "uid": UUID("11111111-1111-1111-1111-111111111111"),
        "items": [{"qty": Decimal("2")}],
    }
    assert _jsonable(value) == {
        "amount": "1.50",
        "role": "manager",
        "on": "2026-12-10",
        "uid": "11111111-1111-1111-1111-111111111111",
        "items": [{"qty": "2.00"}],
    }
