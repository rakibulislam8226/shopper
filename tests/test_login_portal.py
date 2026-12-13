"""Login portal rule: superusers sign in only via the admin portal, everyone
else only via the public one. Repository, hashing and token minting are
stubbed — no database or Redis required."""

from __future__ import annotations

from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest

import app.db.models
import app.modules.shops.schemas  # noqa: F401  (resolves UserPublic.active_shop)
from app.core.exceptions import AppError
from app.modules.users import service
from app.modules.users.models import User
from app.modules.users.schemas import LoginRequest, TokenPair


def _user(*, is_superuser: bool) -> User:
    return User(
        uid=uuid4(),
        name="Test",
        phone="01700000000",
        password_hash="hash",
        is_superuser=is_superuser,
        is_active=True,
        must_change_password=False,
        language="en",
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )


@pytest.fixture
def issue_tokens(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    tokens = AsyncMock(return_value=TokenPair(access_token="a", refresh_token="r", expires_in=1))
    monkeypatch.setattr(service, "issue_tokens", tokens)
    monkeypatch.setattr(service, "verify_password", lambda *_: True)
    monkeypatch.setattr(service, "needs_rehash", lambda *_: False)
    return tokens


def _db() -> MagicMock:
    db = MagicMock()
    db.commit = AsyncMock()
    db.refresh = AsyncMock()
    return db


@pytest.mark.parametrize(("is_superuser", "admin"), [(True, False), (False, True)])
async def test_wrong_portal_is_rejected_without_tokens(
    monkeypatch: pytest.MonkeyPatch, issue_tokens: AsyncMock, is_superuser: bool, admin: bool
) -> None:
    monkeypatch.setattr(
        service, "get_user_by_phone", AsyncMock(return_value=_user(is_superuser=is_superuser))
    )
    db = _db()

    with pytest.raises(AppError) as exc:
        await service.login(db, phone="01700000000", password="x", admin=admin)

    assert exc.value.status_code == 401
    assert exc.value.detail == "Invalid phone number or password"
    issue_tokens.assert_not_awaited()
    db.commit.assert_not_awaited()


@pytest.mark.parametrize("is_superuser", [True, False])
async def test_matching_portal_signs_in(
    monkeypatch: pytest.MonkeyPatch, issue_tokens: AsyncMock, is_superuser: bool
) -> None:
    monkeypatch.setattr(
        service, "get_user_by_phone", AsyncMock(return_value=_user(is_superuser=is_superuser))
    )

    result = await service.login(_db(), phone="01700000000", password="x", admin=is_superuser)

    assert result.user.is_superuser is is_superuser
    issue_tokens.assert_awaited_once()


def test_login_request_defaults_to_public_portal() -> None:
    assert LoginRequest(phone="01700000000", password="x").admin is False
