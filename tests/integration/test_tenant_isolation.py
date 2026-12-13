"""Tenant isolation: a member of shop A must never read or change shop B's data.

Two attacks, run against every shop-scoped route the app registers:

1. Shop A's owner calls shop B's URLs directly (``/api/shops/{B}/...``).
2. Shop A's owner calls their own shop's URLs with shop B's record UIDs, in
   the path, the query string or the body.

Every call must fail with 404 and must not echo any of shop B's data, and shop
B's records must be unchanged afterwards. Routes are read from the app itself,
so a new shop-scoped endpoint is covered (or fails here) without editing this
file beyond adding a valid body for it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import pytest
import pytest_asyncio
from httpx import AsyncClient

from app.core.security import create_access_token, hash_password
from app.db.enums import MembershipRole, MembershipStatus, ShopStatus
from app.modules.memberships.models import ShopMembership
from app.modules.shops.models import Shop
from app.modules.users.models import User

pytestmark = pytest.mark.asyncio(loop_scope="session")

SHOP_PREFIX = "/api/shops/{shop_uid}"
# A 1x1 PNG, for the upload routes.
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


@dataclass
class Tenant:
    shop_uid: str = ""
    owner_token: str = ""
    ids: dict[str, str] = field(default_factory=dict)

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.owner_token}"}


async def _seed_shop(label: str, phone: str) -> tuple[Shop, User]:
    from app.db.session import async_session_factory

    async with async_session_factory() as db:
        owner = User(name=f"Owner {label}", phone=phone, password_hash=hash_password("x"))
        db.add(owner)
        await db.flush()
        shop = Shop(
            name=f"Shop {label}",
            slug=f"shop-{label.lower()}",
            status=ShopStatus.ACTIVE,
            created_by_user_id=owner.id,
        )
        db.add(shop)
        await db.flush()
        db.add(
            ShopMembership(
                user_id=owner.id,
                shop_id=shop.id,
                role=MembershipRole.OWNER,
                status=MembershipStatus.ACTIVE,
                invited_by_user_id=owner.id,
            )
        )
        owner.last_active_shop_id = shop.id
        await db.commit()
        return shop, owner


async def _ok(client: AsyncClient, tenant: Tenant, method: str, path: str, **kw: Any) -> Any:
    url = f"/api/shops/{tenant.shop_uid}{path}"
    res = await client.request(method, url, headers=tenant.headers, **kw)
    assert res.status_code < 300, f"setup {method} {path}: {res.status_code} {res.text}"
    return res.json()["data"]


def _find_uid(data: Any) -> str:
    """The first ``uid`` in a response, wherever the endpoint nests it."""
    if isinstance(data, dict):
        if "uid" in data:
            return str(data["uid"])
        for value in data.values():
            if isinstance(value, dict | list) and (found := _find_uid_or_none(value)):
                return found
    if isinstance(data, list) and data:
        return _find_uid(data[0])
    raise AssertionError(f"no uid in {data!r}")


def _find_uid_or_none(data: Any) -> str | None:
    try:
        return _find_uid(data)
    except AssertionError:
        return None


@pytest_asyncio.fixture(scope="module", loop_scope="session")
async def tenants(client: AsyncClient) -> tuple[Tenant, Tenant]:
    shop_a, owner_a = await _seed_shop("A", "01900000001")
    shop_b, owner_b = await _seed_shop("B", "01900000002")
    a = Tenant(str(shop_a.uid), create_access_token(str(owner_a.uid)).token)
    b = Tenant(str(shop_b.uid), create_access_token(str(owner_b.uid)).token)

    # Shop B gets one of everything; shop A stays empty.
    ids = b.ids
    ids["category_uid"] = _find_uid(
        await _ok(client, b, "POST", "/products/categories", json={"name": "B category"})
    )
    ids["product_uid"] = _find_uid(
        await _ok(
            client,
            b,
            "POST",
            "/products",
            json={"name": "B secret product", "category_uid": ids["category_uid"]},
        )
    )
    ids["batch_uid"] = _find_uid(
        await _ok(
            client,
            b,
            "POST",
            "/inventory/batches",
            json={"product_uid": ids["product_uid"], "quantity": 10, "unit_cost": "5.00"},
        )
    )
    ids["sale_uid"] = _find_uid(
        await _ok(
            client,
            b,
            "POST",
            "/sales",
            json={
                "items": [
                    {
                        "product_uid": ids["product_uid"],
                        "batch_uid": ids["batch_uid"],
                        "quantity": 1,
                        "unit_price": "9.00",
                    }
                ]
            },
        )
    )
    ids["expense_category_uid"] = _find_uid(
        await _ok(client, b, "POST", "/expenses/categories", json={"name": "B rent"})
    )
    ids["expense_uid"] = _find_uid(
        await _ok(
            client,
            b,
            "POST",
            "/expenses",
            json={
                "category_uid": ids["expense_category_uid"],
                "amount": "100.00",
                "expense_date": date.today().isoformat(),
            },
        )
    )
    member = await _ok(
        client,
        b,
        "POST",
        "/members",
        json={
            "name": "B salesman",
            "phone": "01900000003",
            "password": "S3cret!pass",
            "confirm_password": "S3cret!pass",
            "role": "salesman",
        },
    )
    ids["user_uid"] = str(member["member"]["user_uid"])
    ids["invite_uid"] = _find_uid(
        await _ok(
            client,
            b,
            "POST",
            "/invites",
            json={"name": "B invitee", "phone": "01900000004", "role": "manager"},
        )
    )
    return a, b


def _request_kwargs(method: str, path: str, ids: dict[str, str]) -> dict[str, Any]:
    """A body that passes validation, so the call reaches the shop check."""
    p = path.removeprefix(SHOP_PREFIX)
    today = date.today().isoformat()
    item = {"product_uid": ids["product_uid"], "batch_uid": ids["batch_uid"]}
    bodies: dict[tuple[str, str], dict[str, Any]] = {
        ("PATCH", ""): {"name": "Hacked"},
        ("POST", "/members"): {
            "name": "Intruder",
            "phone": "01900000099",
            "password": "S3cret!pass",
            "confirm_password": "S3cret!pass",
            "role": "manager",
        },
        ("PATCH", "/members/{user_uid}"): {"role": "manager"},
        ("POST", "/products/categories"): {"name": "Hacked"},
        ("POST", "/products"): {"name": "Hacked", "category_uid": ids["category_uid"]},
        ("PATCH", "/products/{product_uid}"): {
            "name": "Hacked",
            "category_uid": ids["category_uid"],
        },
        ("POST", "/inventory/batches"): {
            "product_uid": ids["product_uid"],
            "quantity": 5,
            "unit_cost": "1.00",
        },
        ("POST", "/inventory/batches/{batch_uid}/adjust"): {
            "quantity_change": -5,
            "note": "x",
        },
        ("POST", "/inventory/stock-out"): {
            "product_uid": ids["product_uid"],
            "quantity": 1,
            "note": "x",
        },
        ("POST", "/sales"): {"items": [{**item, "quantity": 1, "unit_price": "1.00"}]},
        ("POST", "/sales/{sale_uid}/returns"): {"quantity": 1},
        ("POST", "/purchases/returns"): {"batch_uid": ids["batch_uid"], "quantity": 1},
        ("POST", "/expenses/categories"): {"name": "Hacked"},
        ("POST", "/expenses"): {
            "category_uid": ids["expense_category_uid"],
            "amount": "1.00",
            "expense_date": today,
        },
        ("PATCH", "/expenses/{expense_uid}"): {
            "category_uid": ids["expense_category_uid"],
            "amount": "1.00",
        },
        ("POST", "/invites"): {"name": "Intruder", "phone": "01900000098", "role": "manager"},
    }
    if (method, p) in bodies:
        return {"json": bodies[(method, p)]}
    if p in {"/logo", "/products/{product_uid}/image"}:
        return {"files": {"file": ("x.png", PNG, "image/png")}}
    if p == "/documents":
        return {"data": {"type": "other"}, "files": {"file": ("x.png", PNG, "image/png")}}
    if method == "GET":
        # B's record UIDs in every filter a list accepts.
        return {"params": {"product_uid": ids["product_uid"], "batch_uid": ids["batch_uid"]}}
    return {}


def _shop_routes() -> list[tuple[str, str]]:
    from app.main import app

    # The OpenAPI schema lists every registered route, however routers nest.
    return [
        (method.upper(), path)
        for path, operations in app.openapi()["paths"].items()
        if path.startswith(SHOP_PREFIX)
        for method in operations
    ]


def _assert_blocked(res: Any, b: Tenant, label: str) -> None:
    assert res.status_code == 404, f"{label}: expected 404, got {res.status_code} {res.text}"
    leaked = [uid for uid in (b.shop_uid, *b.ids.values()) if uid in res.text]
    leaked += [w for w in ("B secret product", "B rent", "B salesman") if w in res.text]
    assert not leaked, f"{label}: response leaks shop B data {leaked}"


@pytest.mark.asyncio(loop_scope="session")
async def test_every_shop_route_is_covered() -> None:
    # Sanity: the route scan finds the shop API, so the tests below aren't vacuous.
    assert len(_shop_routes()) >= 40


async def test_cannot_use_another_shops_urls(
    client: AsyncClient, tenants: tuple[Tenant, Tenant]
) -> None:
    a, b = tenants
    for method, path in _shop_routes():
        url = path.format(shop_uid=b.shop_uid, **b.ids)
        res = await client.request(
            method, url, headers=a.headers, **_request_kwargs(method, path, b.ids)
        )
        _assert_blocked(res, b, f"{method} {path} on shop B")


async def test_cannot_reference_another_shops_records(
    client: AsyncClient, tenants: tuple[Tenant, Tenant]
) -> None:
    a, b = tenants
    checked = 0
    for method, path in _shop_routes():
        kwargs = _request_kwargs(method, path, b.ids)
        uses_b_ids = bool(re.search(r"\{(?!shop_uid)\w+\}", path)) or any(
            uid in str(kwargs.get("json") or kwargs.get("params") or "") for uid in b.ids.values()
        )
        if not uses_b_ids:
            continue
        url = path.format(shop_uid=a.shop_uid, **b.ids)
        res = await client.request(method, url, headers=a.headers, **kwargs)
        # A list given a foreign filter may also just come back empty.
        if method == "GET" and res.status_code == 200 and "{" not in path.removeprefix(SHOP_PREFIX):
            _assert_no_leak(res, b, f"{method} {path} with B's uids")
        else:
            _assert_blocked(res, b, f"{method} {path} with B's uids")
        checked += 1
    assert checked >= 15


def _assert_no_leak(res: Any, b: Tenant, label: str) -> None:
    leaked = [uid for uid in b.ids.values() if uid in res.text]
    assert not leaked, f"{label}: response leaks shop B data {leaked}"


async def test_shop_b_is_untouched(client: AsyncClient, tenants: tuple[Tenant, Tenant]) -> None:
    _, b = tenants
    product = await _ok(client, b, "GET", f"/products/{b.ids['product_uid']}")
    assert "B secret product" in str(product)
    assert '"current": 9' in str(product).replace("'", '"')

    sales = await _ok(client, b, "GET", "/sales")
    assert sales["summary"]["count"] == 1
    assert sales["sales"][0]["returned_quantity"] == 0

    expenses = await _ok(client, b, "GET", "/expenses")
    assert len(expenses["expenses"]) == 1

    members = await _ok(client, b, "GET", "/members")
    roles = {m["name"]: m["role"] for m in members["members"]}
    assert set(roles) == {"Owner B", "B salesman"} and roles["B salesman"] == "salesman"

    shop = await _ok(client, b, "GET", "")
    assert "Shop B" in str(shop)
