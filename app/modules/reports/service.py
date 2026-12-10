"""Dashboard overview: sales totals, daily trend, top sellers, low stock.

Any active member can read it. A salesman sees only their own sales and no
cost figures (cost of goods, gross profit, inventory value) — the same rule
the Sales and Inventory screens apply.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.db.enums import MembershipRole
from app.modules.expenses.repository import total_between as expenses_between
from app.modules.memberships.repository import get_active_membership
from app.modules.reports import repository as repo
from app.modules.reports.schemas import (
    DailyPoint,
    LowStockProduct,
    OverviewResponse,
    PeriodTotals,
    TopProduct,
)
from app.modules.shops.repository import get_shop_by_uid

_SHOP_NOT_FOUND = "Shop not found"
_UNKNOWN_TIMEZONE = "Unknown time zone"

_CENT = Decimal("0.01")
TOP_PRODUCTS_LIMIT = 5
LOW_STOCK_LIMIT = 8


def _money(value: Decimal) -> Decimal:
    return value.quantize(_CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class PeriodWindow:
    """The last ``days`` local calendar days, today included, as UTC bounds."""

    start_date: date
    end_date: date  # inclusive
    start: datetime  # inclusive, UTC
    end: datetime  # exclusive, UTC

    def dates(self) -> list[date]:
        span = (self.end_date - self.start_date).days + 1
        return [self.start_date + timedelta(days=offset) for offset in range(span)]


def resolve_timezone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise AppError(
            _UNKNOWN_TIMEZONE, status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, field="tz"
        ) from exc


def period_window(days: int, zone: ZoneInfo, now: datetime | None = None) -> PeriodWindow:
    """Local midnight ``days - 1`` days ago up to local midnight tomorrow.

    Bounds are computed per local date, so a DST change inside the window
    shifts the UTC offset correctly instead of drifting by an hour.
    """
    today = (now or datetime.now(UTC)).astimezone(zone).date()
    start_date = today - timedelta(days=days - 1)
    start = datetime.combine(start_date, time.min, tzinfo=zone).astimezone(UTC)
    end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=zone).astimezone(UTC)
    return PeriodWindow(start_date=start_date, end_date=today, start=start, end=end)


async def overview(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    days: int,
    tz: str,
    low_stock_threshold: Decimal,
) -> OverviewResponse:
    shop = await get_shop_by_uid(db, shop_uid)
    if shop is None:
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    membership = await get_active_membership(db, user_id=user_id, shop_id=shop.id)
    if membership is None:
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    zone = resolve_timezone(tz)
    window = period_window(days, zone)
    is_salesman = membership.role == MembershipRole.SALESMAN
    seller_id = user_id if is_salesman else None

    count, items, gross, refunded, cogs = await repo.period_totals(
        db, shop_id=shop.id, seller_id=seller_id, start=window.start, end=window.end
    )
    net = gross - refunded
    by_day = await repo.daily_totals(
        db, shop_id=shop.id, seller_id=seller_id, start=window.start, end=window.end, tz=zone.key
    )
    top = await repo.top_products(
        db,
        shop_id=shop.id,
        seller_id=seller_id,
        start=window.start,
        end=window.end,
        limit=TOP_PRODUCTS_LIMIT,
    )
    low, low_count = await repo.low_stock(
        db, shop_id=shop.id, threshold=low_stock_threshold, limit=LOW_STOCK_LIMIT
    )
    stock_value = None if is_salesman else _money(await repo.inventory_value(db, shop_id=shop.id))
    staff = await repo.active_staff_count(db, shop_id=shop.id)
    expenses = (
        None
        if is_salesman
        else await expenses_between(
            db, shop_id=shop.id, start=window.start_date, end=window.end_date
        )
    )

    return OverviewResponse(
        viewer_role=membership.role,
        timezone=zone.key,
        start_date=window.start_date,
        end_date=window.end_date,
        totals=PeriodTotals(
            sales_count=count,
            items_sold=_money(items),
            gross_amount=_money(gross),
            refunded_amount=_money(refunded),
            net_amount=_money(net),
            cost_of_goods=None if is_salesman else _money(cogs),
            gross_profit=None if is_salesman else _money(net - cogs),
            expenses=None if expenses is None else _money(expenses),
            net_profit=None if expenses is None else _money(net - cogs - expenses),
        ),
        daily=[
            DailyPoint(
                date=day,
                sales_count=by_day.get(day, (0, Decimal("0")))[0],
                net_amount=_money(by_day.get(day, (0, Decimal("0")))[1]),
            )
            for day in window.dates()
        ],
        top_products=[
            TopProduct(
                uid=p.uid, name=p.name, unit=p.unit, quantity=_money(q), net_amount=_money(n)
            )
            for p, q, n in top
        ],
        low_stock_threshold=_money(low_stock_threshold),
        low_stock_count=low_count,
        low_stock=[
            LowStockProduct(uid=p.uid, name=p.name, unit=p.unit, stock_quantity=p.stock_quantity)
            for p in low
        ],
        inventory_value=stock_value,
        active_staff=staff,
    )
