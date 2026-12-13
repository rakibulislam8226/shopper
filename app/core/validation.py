"""Small validation helpers shared by request schemas."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from pydantic import BaseModel


def reject_explicit_null(model: BaseModel, *fields: str) -> None:
    """For PATCH bodies: these fields may be omitted, but not sent as ``null``.

    Omitting a field means "leave it"; ``null`` on a column that can't be empty
    would otherwise reach the database as a NOT NULL violation.
    """
    for field in fields:
        if field in model.model_fields_set and getattr(model, field) is None:
            raise ValueError("This field can't be empty")


def blank_to_none(value: Any) -> Any:
    """Treat an empty or whitespace-only optional string as "no value"."""
    if isinstance(value, str) and not value.strip():
        return None
    return value


def is_future_date(value: date) -> bool:
    """True if ``value`` is after today in *every* time zone.

    The server runs on UTC; a shop in Dhaka (UTC+6) is already on "tomorrow"
    from midnight to 06:00 UTC. Comparing against the latest calendar date
    anywhere (UTC+14) never rejects a shop's own today.
    """
    return value > (datetime.now(UTC) + timedelta(hours=14)).date()
