from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.modules.inventory.schemas import StockInRequest


def _stock_in(**overrides: object) -> StockInRequest:
    data: dict[str, object] = {"product_uid": uuid4(), "quantity": 5, "unit_cost": "10.00"}
    data.update(overrides)
    return StockInRequest.model_validate(data)


def test_sale_price_is_optional() -> None:
    assert _stock_in().sale_price is None


def test_sale_price_at_or_above_minimum_is_accepted() -> None:
    payload = _stock_in(min_price="12.00", sale_price="12.00")
    assert payload.sale_price == Decimal("12.00")


def test_sale_price_below_minimum_is_rejected() -> None:
    with pytest.raises(ValidationError, match="Sale price can't be below the minimum price"):
        _stock_in(min_price="12.00", sale_price="11.99")


def test_negative_sale_price_is_rejected() -> None:
    with pytest.raises(ValidationError):
        _stock_in(sale_price="-1")
