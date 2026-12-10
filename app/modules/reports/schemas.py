"""Response schemas for the reports module. Money is ``Decimal``, never float."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel

from app.db.enums import MembershipRole


class PeriodTotals(BaseModel):
    """Sales in the period. Refunds count against the day the sale was made,
    matching the Sales page totals.

    ``cost_of_goods``/``gross_profit``/``expenses``/``net_profit`` are ``None``
    for a salesman.
    """

    sales_count: int
    items_sold: Decimal
    gross_amount: Decimal
    refunded_amount: Decimal
    net_amount: Decimal
    cost_of_goods: Decimal | None
    gross_profit: Decimal | None
    # Expenses dated inside the period, and gross profit minus them.
    expenses: Decimal | None
    net_profit: Decimal | None


class DailyPoint(BaseModel):
    date: date
    sales_count: int
    net_amount: Decimal


class TopProduct(BaseModel):
    uid: UUID
    name: str
    unit: str
    quantity: Decimal
    net_amount: Decimal


class LowStockProduct(BaseModel):
    uid: UUID
    name: str
    unit: str
    stock_quantity: Decimal


class OverviewResponse(BaseModel):
    viewer_role: MembershipRole
    timezone: str
    start_date: date
    end_date: date
    totals: PeriodTotals
    daily: list[DailyPoint]
    top_products: list[TopProduct]
    low_stock_threshold: Decimal
    low_stock_count: int
    low_stock: list[LowStockProduct]
    # Cost of every unit still on the shelf; ``None`` for a salesman.
    inventory_value: Decimal | None
    active_staff: int
