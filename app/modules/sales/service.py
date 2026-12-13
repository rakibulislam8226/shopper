"""Business logic for sales: checkout (FIFO stock consumption) and returns.

Checkout is all-or-nothing: every line of the cart is validated and written in
one transaction, or none is. Each line consumes stock from its product's
oldest batches first; a line that spans several batches becomes one
``SaleTransaction`` per batch, so cost of goods sold stays exact per lot.

Every stock change follows the inventory module's rule: mutate the batch,
append an ``InventoryMovementLog`` row, and move ``Product.stock_quantity``,
with the product row locked first.

Any active member can sell and see sales — a salesman sees only their own.
Returns (refunds) are owner/manager-only.
"""

from __future__ import annotations

from datetime import datetime
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.db.enums import InventoryMovementType, MembershipRole
from app.modules.audit.service import record_audit
from app.modules.inventory.models import InventoryBatch
from app.modules.inventory.repository import (
    lock_batch,
    lock_open_batches_fifo,
    lock_product,
    lock_product_by_id,
)
from app.modules.inventory.service import allocate_fifo, record_movement
from app.modules.memberships.access import require_shop_member
from app.modules.memberships.models import ShopMembership
from app.modules.memberships.service import require_shop_manager
from app.modules.products.models import Product
from app.modules.products.repository import get_product_by_uid
from app.modules.sales.models import SaleReturn, SaleTransaction
from app.modules.sales.repository import (
    SaleRow,
    SalesFilter,
    lock_sale,
    returned_totals,
    summarize_sales,
)
from app.modules.sales.repository import list_sales as list_sales_repo
from app.modules.sales.schemas import (
    CheckoutRequest,
    CheckoutResponse,
    SaleProductRef,
    SalePublic,
    SaleReturnPublic,
    SaleReturnRequest,
    SalesListResponse,
    SalesSummary,
)
from app.modules.shops.models import Shop
from app.modules.users.models import User

logger = get_logger(__name__)

_SHOP_NOT_FOUND = "Shop not found"
_PRODUCT_NOT_FOUND = "Product not found"
_SALE_NOT_FOUND = "Sale not found"
_PRODUCT_INACTIVE = "{name} is inactive and can't be sold"
_INSUFFICIENT_STOCK = "Not enough {name} in stock: only {available} {unit} available"
_BELOW_FLOOR = "{name} can't be sold below ৳{floor} per {unit}"
_DUPLICATE_PRODUCT = "Each product and batch can appear once per sale — combine the quantities"
_BATCH_UNAVAILABLE = "The chosen batch of {name} is sold out or no longer exists"
_RETURN_TOO_MANY = "Only {remaining} {unit} of this sale can still be returned"
_REFUND_TOO_LARGE = "Refund can't exceed ৳{limit} for this return"
_AMOUNT_TOO_LARGE = "This amount is too large"

_CENT = Decimal("0.01")
_NUMERIC_LIMIT = Decimal("10000000000")
_SALE_REFERENCE = "sale_transaction"
_RETURN_REFERENCE = "sale_return"


def money(value: Decimal) -> Decimal:
    """Round to whole cents, half-up — how a receipt rounds."""
    return value.quantize(_CENT, rounding=ROUND_HALF_UP)


def price_floor(
    batch_min_price: Decimal | None, product_min_price: Decimal | None
) -> Decimal | None:
    """A batch's own floor wins; otherwise the product's; ``None`` means no floor."""
    return batch_min_price if batch_min_price is not None else product_min_price


async def _require_member(
    db: AsyncSession, *, shop_uid: UUID, user_id: int
) -> tuple[Shop, ShopMembership]:
    return await require_shop_member(db, shop_uid=shop_uid, user_id=user_id)


def _sale_public(row: SaleRow) -> SalePublic:
    return SalePublic(
        uid=row.sale.uid,
        product=SaleProductRef(
            uid=row.product.uid, name=row.product.name, sku=row.product.sku, unit=row.product.unit
        ),
        batch_uid=row.batch.uid,
        quantity=row.sale.quantity,
        unit_price=row.sale.unit_price,
        total_amount=row.sale.total_amount,
        returned_quantity=row.returned_quantity,
        refunded_amount=money(row.refunded_amount),
        sold_for=row.sale.sold_for,
        sold_by_name=row.seller.name,
        sold_at=row.sale.sold_at,
    )


async def checkout(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: CheckoutRequest
) -> CheckoutResponse:
    shop, _membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)
    sold_for = (payload.sold_for or "").strip() or None
    if len({(item.product_uid, item.batch_uid) for item in payload.items}) != len(payload.items):
        raise AppError(
            _DUPLICATE_PRODUCT, status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, field="items"
        )

    # Lock products in a fixed order so two overlapping checkouts can't deadlock.
    items = sorted(payload.items, key=lambda item: str(item.product_uid))
    created: list[tuple[SaleTransaction, Product]] = []
    batch_by_sale: dict[int, InventoryBatch] = {}
    lines: list[dict[str, object]] = []

    for item in items:
        product = await lock_product(db, shop_id=shop.id, uid=item.product_uid)
        if product is None:
            raise AppError(_PRODUCT_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="items")
        if not product.is_active:
            raise AppError(
                _PRODUCT_INACTIVE,
                params={"name": product.name},
                status_code=status.HTTP_409_CONFLICT,
                field="items",
            )

        batches = await lock_open_batches_fifo(db, shop_id=shop.id, product_id=product.id)
        if item.batch_uid is not None:
            batches = [b for b in batches if b.uid == item.batch_uid]
            if not batches:
                raise AppError(
                    _BATCH_UNAVAILABLE,
                    params={"name": product.name},
                    status_code=status.HTTP_409_CONFLICT,
                    field="items",
                )
        available = sum(b.remaining_quantity for b in batches)
        if available < item.quantity:
            raise AppError(
                _INSUFFICIENT_STOCK,
                params={"name": product.name, "available": available, "unit": product.unit},
                status_code=status.HTTP_409_CONFLICT,
                field="items",
            )

        by_id = {b.id: b for b in batches}
        allocations = allocate_fifo([(b.id, b.remaining_quantity) for b in batches], item.quantity)
        # Round the line once; batch rows share it, the last taking the
        # remainder — so the customer's total never depends on how the line
        # happened to split across batches.
        line_total = money(item.unit_price * item.quantity)
        if line_total >= _NUMERIC_LIMIT:
            raise AppError(
                _AMOUNT_TOO_LARGE,
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                field="items",
            )
        allocated = Decimal("0")

        for index, (batch_id, take) in enumerate(allocations):
            batch = by_id[batch_id]
            floor = price_floor(batch.min_price, product.min_price)
            if floor is not None and item.unit_price < floor:
                raise AppError(
                    _BELOW_FLOOR,
                    params={"name": product.name, "floor": floor, "unit": product.unit},
                    status_code=status.HTTP_409_CONFLICT,
                    field="items",
                )

            is_last = index == len(allocations) - 1
            # Earlier rows round down, so the remainder for the last is never negative.
            total = (
                line_total - allocated
                if is_last
                else (item.unit_price * take).quantize(Decimal("0.01"), rounding=ROUND_DOWN)
            )
            allocated += total

            sale = SaleTransaction(
                shop_id=shop.id,
                product_id=product.id,
                inventory_batch_id=batch.id,
                sold_by_user_id=user_id,
                quantity=take,
                unit_price=item.unit_price,
                total_amount=total,
                sold_for=sold_for,
            )
            db.add(sale)
            await db.flush()

            batch.remaining_quantity = batch.remaining_quantity - take
            record_movement(
                db,
                batch=batch,
                movement_type=InventoryMovementType.SALE,
                quantity_change=-take,
                note=sold_for,
                user_id=user_id,
                reference_type=_SALE_REFERENCE,
                reference_id=sale.id,
            )
            created.append((sale, product))
            batch_by_sale[sale.id] = batch

        product.stock_quantity = product.stock_quantity - item.quantity
        lines.append(
            {
                "product": product.name,
                "quantity": item.quantity,
                "unit": product.unit,
                "unit_price": item.unit_price,
            }
        )

    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="sale.recorded",
        entity_type="SaleTransaction",
        entity_id=created[0][0].id,
        after={
            "customer": sold_for,
            "items": lines,
            "total": sum((sale.total_amount for sale, _ in created), Decimal("0")),
        },
    )
    await db.commit()

    # The caller was authenticated as this user moments ago.
    seller = await db.get(User, user_id)
    if seller is None:  # pragma: no cover - defensive
        raise AppError(_SHOP_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    rows: list[SalePublic] = []
    for sale, product in created:
        await db.refresh(sale)
        rows.append(
            _sale_public(
                SaleRow(
                    sale=sale,
                    product=product,
                    batch=batch_by_sale[sale.id],
                    seller=seller,
                    returned_quantity=0,
                    refunded_amount=Decimal("0"),
                )
            )
        )

    total_amount = sum((sale.total_amount for sale, _ in created), Decimal("0"))
    logger.info(
        "sale_checkout",
        shop_uid=str(shop.uid),
        lines=len(payload.items),
        rows=len(created),
        total_amount=str(total_amount),
    )
    return CheckoutResponse(sales=rows, total_amount=total_amount)


async def list_sales(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    product_uid: UUID | None,
    start: datetime | None,
    end: datetime | None,
    page: int,
    limit: int,
) -> tuple[SalesListResponse, int]:
    shop, membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)

    product_id = None
    if product_uid is not None:
        found = await get_product_by_uid(db, shop_id=shop.id, uid=product_uid)
        if found is None:
            raise AppError(
                _PRODUCT_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="product_uid"
            )
        product_id = found[0].id

    filters = SalesFilter(
        shop_id=shop.id,
        # A salesman sees only what they sold themselves.
        seller_id=user_id if membership.role == MembershipRole.SALESMAN else None,
        product_id=product_id,
        start=start,
        end=end,
    )
    rows, total = await list_sales_repo(db, filters=filters, page=page, limit=limit)
    count, gross, refunded = await summarize_sales(db, filters=filters)

    return (
        SalesListResponse(
            sales=[_sale_public(row) for row in rows],
            summary=SalesSummary(
                count=count,
                gross_amount=money(gross),
                refunded_amount=money(refunded),
                net_amount=money(gross - refunded),
            ),
            viewer_role=membership.role,
        ),
        total,
    )


async def return_sale(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    sale_uid: UUID,
    user_id: int,
    payload: SaleReturnRequest,
) -> SaleReturnPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)

    sale = await lock_sale(db, shop_id=shop.id, uid=sale_uid)
    if sale is None:
        raise AppError(_SALE_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)

    product = await lock_product_by_id(db, product_id=sale.product_id)
    batch = await lock_batch(db, batch_id=sale.inventory_batch_id)

    returned_qty, refunded = await returned_totals(db, sale_id=sale.id)
    remaining_qty = sale.quantity - returned_qty
    if payload.quantity > remaining_qty:
        raise AppError(
            _RETURN_TOO_MANY,
            params={"remaining": remaining_qty, "unit": product.unit},
            status_code=status.HTTP_409_CONFLICT,
            field="quantity",
        )

    # Never refund more than was paid for these units, nor more than is left
    # of the sale's total after earlier refunds.
    refund_limit = min(money(sale.unit_price * payload.quantity), sale.total_amount - refunded)
    refund = payload.refund_amount if payload.refund_amount is not None else refund_limit
    if refund > refund_limit:
        raise AppError(
            _REFUND_TOO_LARGE,
            params={"limit": refund_limit},
            status_code=status.HTTP_409_CONFLICT,
            field="refund_amount",
        )

    sale_return = SaleReturn(
        shop_id=shop.id,
        sale_transaction_id=sale.id,
        product_id=product.id,
        inventory_batch_id=batch.id,
        processed_by_user_id=user_id,
        quantity=payload.quantity,
        refund_amount=refund,
        reason=payload.reason,
    )
    db.add(sale_return)
    await db.flush()

    # Back onto the lot it came from — never above what that lot received,
    # since it can only hold what was sold out of it.
    batch.remaining_quantity = batch.remaining_quantity + payload.quantity
    product.stock_quantity = product.stock_quantity + payload.quantity
    record_movement(
        db,
        batch=batch,
        movement_type=InventoryMovementType.SALE_RETURN,
        quantity_change=payload.quantity,
        note=payload.reason,
        user_id=user_id,
        reference_type=_RETURN_REFERENCE,
        reference_id=sale_return.id,
    )
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="sale.returned",
        entity_type="SaleTransaction",
        entity_id=sale.id,
        after={
            "product": product.name,
            "quantity": payload.quantity,
            "unit": product.unit,
            "refund": refund,
            "reason": payload.reason,
        },
    )
    await db.commit()
    await db.refresh(sale_return)

    logger.info(
        "sale_returned",
        shop_uid=str(shop.uid),
        sale_uid=str(sale.uid),
        quantity=str(payload.quantity),
        refund_amount=str(refund),
    )
    return SaleReturnPublic(
        uid=sale_return.uid,
        sale_uid=sale.uid,
        quantity=sale_return.quantity,
        refund_amount=sale_return.refund_amount,
        reason=sale_return.reason,
        returned_at=sale_return.returned_at,
    )
