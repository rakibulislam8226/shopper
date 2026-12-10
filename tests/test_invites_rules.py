"""Invite helpers and request validation — pure logic, no database required."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

import app.db.models  # noqa: F401  (registers every mapper before service import)
from app.db.enums import MembershipRole
from app.modules.invites.models import ShopInvite
from app.modules.invites.schemas import CreateInviteRequest
from app.modules.invites.service import hash_token, invite_status

NOW = datetime(2026, 12, 10, 12, 0, tzinfo=UTC)


def _invite(**overrides: object) -> ShopInvite:
    values: dict[str, object] = {"expires_at": NOW + timedelta(days=1)}
    values.update(overrides)
    return ShopInvite(**values)


def test_token_hash_is_stable_and_not_the_token() -> None:
    assert hash_token("abc") == hash_token("abc")
    assert hash_token("abc") != "abc"
    assert len(hash_token("abc")) == 64


@pytest.mark.parametrize(
    ("overrides", "expected"),
    [
        ({}, "pending"),
        ({"expires_at": NOW}, "expired"),
        ({"revoked_at": NOW}, "cancelled"),
        ({"accepted_at": NOW, "expires_at": NOW - timedelta(days=1)}, "accepted"),
    ],
)
def test_invite_status(overrides: dict[str, object], expected: str) -> None:
    assert invite_status(_invite(**overrides), NOW) == expected


def test_owner_role_cannot_be_invited() -> None:
    with pytest.raises(ValidationError):
        CreateInviteRequest(name="A", phone="01700000000", role=MembershipRole.OWNER)


def test_name_and_phone_are_trimmed() -> None:
    body = CreateInviteRequest(name="  Rina ", phone=" 01700000000 ", role=MembershipRole.SALESMAN)
    assert (body.name, body.phone) == ("Rina", "01700000000")


def test_blank_name_is_rejected() -> None:
    with pytest.raises(ValidationError):
        CreateInviteRequest(name="   ", phone="01700000000", role=MembershipRole.SALESMAN)
