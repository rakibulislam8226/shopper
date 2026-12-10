"""Report period windows — pure logic, no database required."""

from __future__ import annotations

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

import pytest

import app.db.models  # noqa: F401  (registers every mapper before service import)
from app.core.exceptions import AppError
from app.modules.reports.service import period_window, resolve_timezone

DHAKA = ZoneInfo("Asia/Dhaka")  # UTC+6, no DST


def test_today_in_local_zone_not_utc() -> None:
    # 20:00 UTC on Dec 9 is already 02:00 on Dec 10 in Dhaka.
    window = period_window(1, DHAKA, now=datetime(2026, 12, 9, 20, 0, tzinfo=UTC))
    assert window.start_date == window.end_date == date(2026, 12, 10)
    assert window.start == datetime(2026, 12, 9, 18, 0, tzinfo=UTC)
    assert window.end == datetime(2026, 12, 10, 18, 0, tzinfo=UTC)


def test_seven_days_includes_today() -> None:
    window = period_window(7, DHAKA, now=datetime(2026, 12, 10, 6, 0, tzinfo=UTC))
    assert window.start_date == date(2026, 12, 4)
    assert window.dates()[-1] == date(2026, 12, 10)
    assert len(window.dates()) == 7


def test_dst_change_inside_window() -> None:
    # Europe/London springs forward on 2026-03-29: that local day is 23h long.
    london = ZoneInfo("Europe/London")
    window = period_window(2, london, now=datetime(2026, 3, 29, 12, 0, tzinfo=UTC))
    assert window.start == datetime(2026, 3, 28, 0, 0, tzinfo=UTC)
    assert window.end == datetime(2026, 3, 29, 23, 0, tzinfo=UTC)


def test_unknown_timezone_rejected() -> None:
    with pytest.raises(AppError):
        resolve_timezone("Mars/Olympus")
