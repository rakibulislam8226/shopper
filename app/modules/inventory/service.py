"""Business logic for inventory: stock in, stock out (FIFO), batch adjustments.

Every quantity change goes through this module and does three things in one
transaction: mutate ``InventoryBatch.remaining_quantity``, append an
``InventoryMovementLog`` row, and move ``Product.stock_quantity`` by the same
amount. The product row is locked ``FOR UPDATE`` first so concurrent writers
serialise and the denormalised total can never drift from the batches.

Read (list batches/movements) is open to any active shop member; cost fields
are hidden from a salesman. Write is owner/manager-only.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.db.enums import InventoryMovementType, MembershipRole
from app.modules.audit.service import record_audit
from app.modules.inventory.models import InventoryBatch, InventoryMovementLog
from app.modules.inventory.repository import (
    BatchStatusFilter,
    get_batch_by_uid,
    lock_batch,
    lock_open_batches_fifo,
    lock_product,
    lock_product_by_id,
    net_adjustment,
)
from app.modules.inventory.repository import list_batches as list_batches_repo
from app.modules.inventory.repository import list_movements as list_movements_repo
from app.modules.inventory.schemas import (
    AdjustBatchRequest,
    BatchDetailResponse,
    BatchesListResponse,
    InventoryBatchPublic,
    InventoryMovementPublic,
    InventoryProductRef,
    MovementsListResponse,
    StockInRequest,
    StockOutRequest,
    StockOutResponse,
)
from app.modules.memberships.access import require_shop_member
from app.modules.memberships.models import ShopMembership
from app.modules.memberships.service import require_shop_manager
from app.modules.products.models import Product
from app.modules.products.repository import (
    get_product_by_name,
    get_product_by_uid,
    lock_product_names,
)
from app.modules.products.schemas import DEFAULT_UNIT
from app.modules.shops.models import Shop
from app.modules.users.models import User

logger = get_logger(__name__)

_SHOP_NOT_FOUND = "Shop not found"
_PRODUCT_NOT_FOUND = "Product not found"
_BATCH_NOT_FOUND = "Batch not found"
_PRODUCT_INACTIVE = "This product is inactive. Activate it before adding stock."
_INSUFFICIENT_STOCK = "Not enough stock: only {available} {unit} available"
_ADJUST_BELOW_ZERO = "This batch only has {remaining} left — can't remove {requested}"
_ADJUST_ABOVE_REMOVED = (
    "Only {removed} can be added back to this batch (stock removed by earlier "
    "adjustments). Record new stock as a stock-in instead."
)
_AMOUNT_TOO_LARGE = "This amount is too large"

# Numeric(12, 2): anything at or above 10^10 doesn't fit.
_NUMERIC_LIMIT = Decimal("10000000000")
_CENT = Decimal("0.01")


def allocate_fifo(
    open_batches: Sequence[tuple[int, int]], quantity: int
) -> list[tuple[int, int]]:
    """Split ``quantity`` across ``(batch_id, remaining)`` pairs, oldest first.

    ``open_batches`` must already be in FIFO order. Returns ``(batch_id, take)``
    for each batch touched. Raises ``ValueError`` if the batches don't hold
    enough — callers check availability first, so this is a guard, not a path.
    """
    if quantity <= 0:
        raise ValueError("quantity must be positive")

    allocations: list[tuple[int, int]] = []
    outstanding = quantity
    for batch_id, remaining in open_batches:
        if outstanding <= 0:
            break
        if remaining <= 0:
            continue
        take = min(remaining, outstanding)
        allocations.append((batch_id, take))
        outstanding -= take

    if outstanding > 0:
        raise ValueError("insufficient stock")
    return allocations


async def _require_member(
    db: AsyncSession, *, shop_uid: UUID, user_id: int
) -> tuple[Shop, ShopMembership]:
    return await require_shop_member(db, shop_uid=shop_uid, user_id=user_id)


def _product_ref(product: Product) -> InventoryProductRef:
    return InventoryProductRef(
        uid=product.uid, name=product.name, sku=product.sku, unit=product.unit
    )


def _batch_public(
    batch: InventoryBatch, product: Product, *, show_cost: bool
) -> InventoryBatchPublic:
    return InventoryBatchPublic(
        uid=batch.uid,
        product=_product_ref(product),
        quantity=batch.quantity,
        remaining_quantity=batch.remaining_quantity,
        unit_cost=batch.unit_cost if show_cost else None,
        carry_cost=batch.carry_cost if show_cost else None,
        other_cost=batch.other_cost if show_cost else None,
        total_cost=batch.total_unit_cost if show_cost else None,
        min_price=batch.min_price,
        sale_price=batch.sale_price,
        supplier_name=batch.supplier_name,
        purchased_at=batch.purchased_at,
        created_at=batch.created_at,
    )


def _movement_public(
    movement: InventoryMovementLog, product: Product, batch_uid: UUID, created_by_name: str
) -> InventoryMovementPublic:
    return InventoryMovementPublic(
        uid=movement.uid,
        product=_product_ref(product),
        batch_uid=batch_uid,
        type=movement.type,
        quantity_change=movement.quantity_change,
        balance_after=movement.balance_after,
        note=movement.note,
        created_by_name=created_by_name,
        created_at=movement.created_at,
    )


def _ensure_fits(value: Decimal | int, field: str) -> None:
    if value >= _NUMERIC_LIMIT:
        raise AppError(
            _AMOUNT_TOO_LARGE, status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, field=field
        )


async def _resolve_product_id(
    db: AsyncSession, *, shop_id: int, product_uid: UUID | None
) -> int | None:
    if product_uid is None:
        return None
    row = await get_product_by_uid(db, shop_id=shop_id, uid=product_uid)
    if row is None:
        raise AppError(
            _PRODUCT_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="product_uid"
        )
    return row[0].id


def record_movement(
    db: AsyncSession,
    *,
    batch: InventoryBatch,
    movement_type: InventoryMovementType,
    quantity_change: int,
    note: str | None,
    user_id: int,
    reference_type: str | None = None,
    reference_id: int | None = None,
) -> InventoryMovementLog:
    """Append one ledger row. Call *after* mutating ``batch.remaining_quantity``
    — ``balance_after`` is read from it. Shared with the sales module."""
    movement = InventoryMovementLog(
        shop_id=batch.shop_id,
        product_id=batch.product_id,
        inventory_batch_id=batch.id,
        type=movement_type,
        quantity_change=quantity_change,
        balance_after=batch.remaining_quantity,
        note=note,
        reference_type=reference_type,
        reference_id=reference_id,
        created_by_user_id=user_id,
    )
    db.add(movement)
    return movement


async def list_batches(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    product_uid: UUID | None,
    status_filter: BatchStatusFilter,
    page: int,
    limit: int,
) -> tuple[BatchesListResponse, int]:
    shop, membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)
    product_id = await _resolve_product_id(db, shop_id=shop.id, product_uid=product_uid)
    rows, total = await list_batches_repo(
        db, shop_id=shop.id, product_id=product_id, status=status_filter, page=page, limit=limit
    )
    show_cost = membership.role != MembershipRole.SALESMAN
    return (
        BatchesListResponse(
            batches=[_batch_public(b, p, show_cost=show_cost) for b, p in rows],
            viewer_role=membership.role,
        ),
        total,
    )


async def _require_batch(db: AsyncSession, *, shop_id: int, batch_uid: UUID) -> InventoryBatch:
    batch = await get_batch_by_uid(db, shop_id=shop_id, uid=batch_uid)
    if batch is None:
        raise AppError(_BATCH_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="batch_uid")
    return batch


async def get_batch(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, batch_uid: UUID
) -> BatchDetailResponse:
    shop, membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)
    batch = await _require_batch(db, shop_id=shop.id, batch_uid=batch_uid)
    product = await db.get(Product, batch.product_id)
    assert product is not None  # NOT NULL foreign key
    return BatchDetailResponse(
        batch=_batch_public(batch, product, show_cost=membership.role != MembershipRole.SALESMAN),
        viewer_role=membership.role,
    )


async def list_movements(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    product_uid: UUID | None,
    movement_type: InventoryMovementType | None,
    page: int,
    limit: int,
    batch_uid: UUID | None = None,
) -> tuple[MovementsListResponse, int]:
    shop, membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)
    product_id = await _resolve_product_id(db, shop_id=shop.id, product_uid=product_uid)
    batch_id = (
        (await _require_batch(db, shop_id=shop.id, batch_uid=batch_uid)).id
        if batch_uid is not None
        else None
    )
    rows, total = await list_movements_repo(
        db,
        shop_id=shop.id,
        product_id=product_id,
        movement_type=movement_type,
        page=page,
        limit=limit,
        batch_id=batch_id,
    )
    return (
        MovementsListResponse(
            movements=[_movement_public(m, p, b.uid, u.name) for m, p, b, u in rows],
            viewer_role=membership.role,
        ),
        total,
    )


async def _stock_in_product(
    db: AsyncSession, *, shop_id: int, user_id: int, payload: StockInRequest
) -> Product:
    """The product receiving stock, locked. Picked by uid, or found/created by
    name so a new item can be stocked without visiting the Products page."""
    if payload.product_uid is not None:
        product = await lock_product(db, shop_id=shop_id, uid=payload.product_uid)
        if product is None:
            raise AppError(
                _PRODUCT_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="product_uid"
            )
    else:
        name = payload.product_name or ""
        await lock_product_names(db, shop_id=shop_id)
        existing = await get_product_by_name(db, shop_id=shop_id, name=name)
        if existing is not None:
            product = await lock_product_by_id(db, product_id=existing.id)
        else:
            product = Product(
                shop_id=shop_id,
                name=name,
                unit=DEFAULT_UNIT,
                stock_quantity=Decimal("0"),
                is_active=True,
                created_by_user_id=user_id,
            )
            db.add(product)
            await db.flush()
            record_audit(
                db,
                shop_id=shop_id,
                actor_user_id=user_id,
                action="product.created",
                entity_type="Product",
                entity_id=product.id,
                after={"name": product.name, "unit": product.unit, "source": "stock_in"},
            )
    if not product.is_active:
        raise AppError(_PRODUCT_INACTIVE, status_code=status.HTTP_409_CONFLICT, field="product_uid")
    return product


async def stock_in(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: StockInRequest
) -> InventoryBatchPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    product = await _stock_in_product(db, shop_id=shop.id, user_id=user_id, payload=payload)

    # A purchase total is kept exact in the batch total; the per-unit figure is
    # only rounded for display (100 for 3 units is 33.33 each, total still 100).
    if payload.purchase_total is not None:
        goods_cost = payload.purchase_total
        unit_cost = (goods_cost / payload.quantity).quantize(_CENT, rounding=ROUND_HALF_UP)
    else:
        unit_cost = payload.unit_cost or Decimal("0")
        goods_cost = unit_cost * payload.quantity
    total_cost = goods_cost + payload.carry_cost + payload.other_cost
    _ensure_fits(total_cost, "unit_cost")
    new_stock = product.stock_quantity + payload.quantity
    _ensure_fits(new_stock, "quantity")

    batch = InventoryBatch(
        shop_id=shop.id,
        product_id=product.id,
        quantity=payload.quantity,
        remaining_quantity=payload.quantity,
        unit_cost=unit_cost,
        carry_cost=payload.carry_cost,
        other_cost=payload.other_cost,
        total_unit_cost=total_cost,
        min_price=payload.min_price,
        sale_price=payload.sale_price,
        purchased_at=payload.purchased_at or date.today(),
        supplier_name=(payload.supplier_name or "").strip() or None,
        added_by_user_id=user_id,
    )
    db.add(batch)
    await db.flush()

    record_movement(
        db,
        batch=batch,
        movement_type=InventoryMovementType.PURCHASE,
        quantity_change=payload.quantity,
        note=payload.note,
        user_id=user_id,
    )
    product.stock_quantity = new_stock
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="inventory.stock_in",
        entity_type="InventoryBatch",
        entity_id=batch.id,
        after={
            "product": product.name,
            "quantity": payload.quantity,
            "unit": product.unit,
            "unit_cost": unit_cost,
            "total": total_cost,
            "carry_cost": payload.carry_cost,
            "other_cost": payload.other_cost,
            "min_price": payload.min_price,
            "sale_price": payload.sale_price,
            "supplier": batch.supplier_name,
            "purchased_at": batch.purchased_at,
        },
    )
    await db.commit()
    await db.refresh(batch)

    logger.info(
        "inventory_stock_in",
        shop_uid=str(shop.uid),
        product_uid=str(product.uid),
        batch_uid=str(batch.uid),
        quantity=str(payload.quantity),
    )
    return _batch_public(batch, product, show_cost=True)


async def adjust_batch(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    batch_uid: UUID,
    user_id: int,
    payload: AdjustBatchRequest,
) -> InventoryBatchPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)

    found = await get_batch_by_uid(db, shop_id=shop.id, uid=batch_uid)
    if found is None:
        raise AppError(_BATCH_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    # Lock order is always product → batch, matching stock_in/stock_out.
    product = await lock_product_by_id(db, product_id=found.product_id)
    batch = await lock_batch(db, batch_id=found.id)

    change = payload.quantity_change
    new_remaining = batch.remaining_quantity + change
    if new_remaining < 0:
        raise AppError(
            _ADJUST_BELOW_ZERO,
            params={"remaining": batch.remaining_quantity, "requested": -change},
            status_code=status.HTTP_409_CONFLICT,
            field="quantity_change",
        )
    if change > 0:
        # Adding back is only undoing an earlier manual removal (miscount,
        # stock-out). Sold or supplier-returned units can't be re-added —
        # that would invent stock, and later returns could push the batch
        # past what it was received with.
        removed = -min(await net_adjustment(db, batch_id=batch.id), 0)
        if change > removed or new_remaining > batch.quantity:
            raise AppError(
                _ADJUST_ABOVE_REMOVED,
                params={"removed": removed},
                status_code=status.HTTP_409_CONFLICT,
                field="quantity_change",
            )

    batch.remaining_quantity = new_remaining
    product.stock_quantity = product.stock_quantity + change
    record_movement(
        db,
        batch=batch,
        movement_type=InventoryMovementType.ADJUSTMENT,
        quantity_change=change,
        note=payload.note,
        user_id=user_id,
    )
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="inventory.batch_adjusted",
        entity_type="InventoryBatch",
        entity_id=batch.id,
        before={"product": product.name, "remaining": new_remaining - change},
        after={
            "product": product.name,
            "remaining": new_remaining,
            "change": change,
            "unit": product.unit,
            "note": payload.note,
        },
    )
    await db.commit()
    await db.refresh(batch)

    logger.info(
        "inventory_batch_adjusted",
        shop_uid=str(shop.uid),
        batch_uid=str(batch.uid),
        quantity_change=str(change),
    )
    return _batch_public(batch, product, show_cost=True)


async def stock_out(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: StockOutRequest
) -> StockOutResponse:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)

    product = await lock_product(db, shop_id=shop.id, uid=payload.product_uid)
    if product is None:
        raise AppError(
            _PRODUCT_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="product_uid"
        )

    batches = await lock_open_batches_fifo(db, shop_id=shop.id, product_id=product.id)
    available = sum(b.remaining_quantity for b in batches)
    if available < payload.quantity:
        raise AppError(
            _INSUFFICIENT_STOCK,
            params={"available": available, "unit": product.unit},
            status_code=status.HTTP_409_CONFLICT,
            field="quantity",
        )

    by_id = {b.id: b for b in batches}
    allocations = allocate_fifo([(b.id, b.remaining_quantity) for b in batches], payload.quantity)

    movements: list[tuple[InventoryMovementLog, InventoryBatch]] = []
    for batch_id, take in allocations:
        batch = by_id[batch_id]
        batch.remaining_quantity = batch.remaining_quantity - take
        movement = record_movement(
            db,
            batch=batch,
            movement_type=InventoryMovementType.ADJUSTMENT,
            quantity_change=-take,
            note=payload.note,
            user_id=user_id,
        )
        movements.append((movement, batch))

    product.stock_quantity = product.stock_quantity - payload.quantity
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="inventory.stock_out",
        entity_type="Product",
        entity_id=product.id,
        after={
            "product": product.name,
            "quantity": payload.quantity,
            "unit": product.unit,
            "note": payload.note,
            "batches": len(allocations),
        },
    )
    await db.commit()
    for movement, _batch in movements:
        await db.refresh(movement)

    user = await db.get(User, user_id)
    created_by_name = user.name if user else ""

    logger.info(
        "inventory_stock_out",
        shop_uid=str(shop.uid),
        product_uid=str(product.uid),
        quantity=str(payload.quantity),
        batches=len(allocations),
    )
    return StockOutResponse(
        product_uid=product.uid,
        stock_quantity=product.stock_quantity,
        movements=[_movement_public(m, product, b.uid, created_by_name) for m, b in movements],
    )
