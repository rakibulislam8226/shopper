"""Business logic for returning stock to a supplier.

A purchase return takes units off one specific batch (the lot they were
bought in), so the refund can be checked against what that lot actually
cost. It follows the inventory rule: lock product → batch, mutate the batch,
append a PURCHASE_RETURN movement, and move ``Product.stock_quantity``.

Owner/manager-only — reading and writing — because it exposes cost.
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.db.enums import InventoryMovementType
from app.modules.audit.service import record_audit
from app.modules.inventory.models import InventoryBatch
from app.modules.inventory.repository import get_batch_by_uid, lock_batch, lock_product_by_id
from app.modules.inventory.service import record_movement
from app.modules.memberships.service import require_shop_manager
from app.modules.products.models import Product
from app.modules.products.repository import get_product_by_uid
from app.modules.purchases.models import PurchaseReturn
from app.modules.purchases.repository import list_returns as list_returns_repo
from app.modules.purchases.repository import returned_so_far
from app.modules.purchases.schemas import (
    PurchaseReturnProductRef,
    PurchaseReturnPublic,
    PurchaseReturnRequest,
    PurchaseReturnsListResponse,
)
from app.modules.users.models import User

logger = get_logger(__name__)

_BATCH_NOT_FOUND = "Batch not found"
_PRODUCT_NOT_FOUND = "Product not found"
_TOO_MANY = "This batch only has {remaining} {unit} left to return"
_REFUND_TOO_LARGE = "Refund can't exceed ৳{limit}, what these units cost"
_REFERENCE = "purchase_return"
_CENT = Decimal("0.01")


def landed_cost(lot_cost: Decimal, lot_quantity: int, quantity: int) -> Decimal:
    """What ``quantity`` units of a lot cost: their share of ``lot_cost``,
    rounded to cents."""
    if lot_quantity <= 0:
        return Decimal("0.00")
    return (lot_cost * quantity / lot_quantity).quantize(_CENT, rounding=ROUND_HALF_UP)


def refundable_lot_cost(batch: InventoryBatch) -> Decimal:
    """What the supplier was paid for the lot: goods plus carry. Other costs
    (rent, labour) are the shop's own and never come back on a return."""
    if batch.total_unit_cost is not None:
        return batch.total_unit_cost - batch.other_cost
    return batch.unit_cost * batch.quantity + batch.carry_cost


def _public(
    item: PurchaseReturn, product: Product, batch: InventoryBatch, processed_by: User
) -> PurchaseReturnPublic:
    return PurchaseReturnPublic(
        uid=item.uid,
        product=PurchaseReturnProductRef(uid=product.uid, name=product.name, unit=product.unit),
        batch_uid=batch.uid,
        batch_purchased_at=batch.purchased_at,
        supplier_name=batch.supplier_name,
        quantity=item.quantity,
        refund_amount=item.refund_amount,
        reason=item.reason,
        processed_by_name=processed_by.name,
        returned_at=item.returned_at,
    )


async def return_to_supplier(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: PurchaseReturnRequest
) -> PurchaseReturnPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)

    found = await get_batch_by_uid(db, shop_id=shop.id, uid=payload.batch_uid)
    if found is None:
        raise AppError(_BATCH_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="batch_uid")

    product = await lock_product_by_id(db, product_id=found.product_id)
    batch = await lock_batch(db, batch_id=found.id)

    if payload.quantity > batch.remaining_quantity:
        raise AppError(
            _TOO_MANY,
            params={"remaining": batch.remaining_quantity, "unit": product.unit},
            status_code=status.HTTP_409_CONFLICT,
            field="quantity",
        )

    # Cumulative, so rounding each partial return separately can never refund
    # more in total than the lot cost.
    prior_quantity, prior_refund = await returned_so_far(db, batch_id=batch.id)
    limit = max(
        landed_cost(refundable_lot_cost(batch), batch.quantity, prior_quantity + payload.quantity)
        - prior_refund,
        Decimal("0"),
    )
    refund = payload.refund_amount if payload.refund_amount is not None else limit
    if refund > limit:
        raise AppError(
            _REFUND_TOO_LARGE,
            params={"limit": limit},
            status_code=status.HTTP_409_CONFLICT,
            field="refund_amount",
        )

    item = PurchaseReturn(
        shop_id=shop.id,
        inventory_batch_id=batch.id,
        product_id=product.id,
        processed_by_user_id=user_id,
        quantity=payload.quantity,
        refund_amount=refund,
        reason=payload.reason,
    )
    db.add(item)
    await db.flush()

    batch.remaining_quantity = batch.remaining_quantity - payload.quantity
    product.stock_quantity = product.stock_quantity - payload.quantity
    record_movement(
        db,
        batch=batch,
        movement_type=InventoryMovementType.PURCHASE_RETURN,
        quantity_change=-payload.quantity,
        note=payload.reason,
        user_id=user_id,
        reference_type=_REFERENCE,
        reference_id=item.id,
    )
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="purchase.returned",
        entity_type="PurchaseReturn",
        entity_id=item.id,
        after={
            "product": product.name,
            "quantity": payload.quantity,
            "unit": product.unit,
            "refund": refund,
            "supplier": batch.supplier_name,
            "reason": payload.reason,
        },
    )
    await db.commit()
    await db.refresh(item)

    processed_by = await db.get(User, user_id)
    if processed_by is None:  # pragma: no cover - defensive
        raise AppError(_BATCH_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    logger.info(
        "purchase_returned",
        shop_uid=str(shop.uid),
        batch_uid=str(batch.uid),
        quantity=str(payload.quantity),
        refund_amount=str(refund),
    )
    return _public(item, product, batch, processed_by)


async def list_returns(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    product_uid: UUID | None,
    page: int,
    limit: int,
) -> tuple[PurchaseReturnsListResponse, int]:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)

    product_id = None
    if product_uid is not None:
        found = await get_product_by_uid(db, shop_id=shop.id, uid=product_uid)
        if found is None:
            raise AppError(
                _PRODUCT_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="product_uid"
            )
        product_id = found[0].id

    rows, total, refunded = await list_returns_repo(
        db, shop_id=shop.id, product_id=product_id, page=page, limit=limit
    )
    return (
        PurchaseReturnsListResponse(
            returns=[_public(item, product, batch, user) for item, product, batch, user in rows],
            total_refunded=refunded.quantize(_CENT),
        ),
        total,
    )
