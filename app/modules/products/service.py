"""Business logic for product catalogue management.

Read (list/get) is open to any active shop member — a salesman needs to see
the catalogue to sell from it. Write (create/update/activate/image) is
owner/manager-only, via `memberships.service.require_shop_manager`.
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

from fastapi import UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_logger
from app.core.storage import save_upload
from app.db.enums import InventoryMovementType
from app.modules.audit.service import changed_fields, record_audit
from app.modules.inventory.repository import stock_totals
from app.modules.memberships.access import require_shop_member
from app.modules.memberships.models import ShopMembership
from app.modules.memberships.service import require_shop_manager
from app.modules.products.models import Product, ProductCategory
from app.modules.products.repository import (
    get_category_by_name,
    get_product_by_name,
    get_product_by_sku,
    get_product_by_uid,
    lock_product_names,
)
from app.modules.products.repository import get_category_by_uid as _get_category_by_uid
from app.modules.products.repository import list_categories as list_categories_repo
from app.modules.products.repository import list_products as list_products_repo
from app.modules.products.schemas import (
    CategoriesListResponse,
    CreateCategoryRequest,
    CreateProductRequest,
    ProductCategoryPublic,
    ProductPublic,
    ProductsListResponse,
    ProductStock,
    UpdateProductRequest,
)
from app.modules.shops.models import Shop

logger = get_logger(__name__)

_SHOP_NOT_FOUND = "Shop not found"
_PRODUCT_NOT_FOUND = "Product not found"
_CATEGORY_NOT_FOUND = "Category not found"
_CATEGORY_EXISTS = "A category with this name already exists"
_SKU_EXISTS = "A product with this SKU already exists"
_NAME_EXISTS = "A product with this name already exists"


def _audit_state(product: Product, category: ProductCategory | None) -> dict[str, object]:
    return {
        "name": product.name,
        "sku": product.sku,
        "unit": product.unit,
        "description": product.description,
        "min_price": product.min_price,
        "category": category.name if category else None,
        "is_active": product.is_active,
    }


async def _require_member(
    db: AsyncSession, *, shop_uid: UUID, user_id: int
) -> tuple[Shop, ShopMembership]:
    return await require_shop_member(db, shop_uid=shop_uid, user_id=user_id)


async def _get_product_or_404(
    db: AsyncSession, *, shop_id: int, product_uid: UUID
) -> tuple[Product, ProductCategory | None]:
    row = await get_product_by_uid(db, shop_id=shop_id, uid=product_uid)
    if row is None:
        raise AppError(_PRODUCT_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND)
    return row


async def _resolve_category(
    db: AsyncSession, *, shop_id: int, category_uid: UUID | None
) -> ProductCategory | None:
    if category_uid is None:
        return None
    category = await _get_category_by_uid(db, shop_id=shop_id, uid=category_uid)
    if category is None:
        raise AppError(
            _CATEGORY_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="category_uid"
        )
    return category


def _product_stock(product: Product, totals: dict[InventoryMovementType, int]) -> ProductStock:
    return ProductStock(
        purchased=totals.get(InventoryMovementType.PURCHASE, 0),
        sold=-totals.get(InventoryMovementType.SALE, 0),
        customer_returned=totals.get(InventoryMovementType.SALE_RETURN, 0),
        supplier_returned=-totals.get(InventoryMovementType.PURCHASE_RETURN, 0),
        adjusted=totals.get(InventoryMovementType.ADJUSTMENT, 0),
        current=product.stock_quantity,
    )


def _product_public(
    product: Product,
    category: ProductCategory | None,
    totals: dict[InventoryMovementType, int] | None = None,
) -> ProductPublic:
    return ProductPublic(
        uid=product.uid,
        name=product.name,
        sku=product.sku,
        unit=product.unit,
        description=product.description,
        image=product.image,
        category=ProductCategoryPublic.model_validate(category) if category else None,
        stock_quantity=product.stock_quantity,
        stock=_product_stock(product, totals or {}),
        min_price=product.min_price,
        is_active=product.is_active,
        created_at=product.created_at,
    )


async def _with_stock(
    db: AsyncSession, rows: Sequence[tuple[Product, ProductCategory | None]]
) -> list[ProductPublic]:
    totals = await stock_totals(db, product_ids=[product.id for product, _ in rows])
    return [
        _product_public(product, category, totals.get(product.id)) for product, category in rows
    ]


async def list_categories(
    db: AsyncSession, *, shop_uid: UUID, user_id: int
) -> CategoriesListResponse:
    shop, _membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)
    categories = await list_categories_repo(db, shop_id=shop.id)
    return CategoriesListResponse(
        categories=[ProductCategoryPublic.model_validate(c) for c in categories]
    )


async def create_category(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: CreateCategoryRequest
) -> ProductCategoryPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)

    existing = await get_category_by_name(db, shop_id=shop.id, name=payload.name)
    if existing is not None:
        raise AppError(_CATEGORY_EXISTS, status_code=status.HTTP_409_CONFLICT, field="name")

    category = ProductCategory(shop_id=shop.id, name=payload.name)
    db.add(category)
    await db.flush()
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="product.category_created",
        entity_type="ProductCategory",
        entity_id=category.id,
        after={"name": category.name},
    )
    await db.commit()
    await db.refresh(category)

    logger.info("product_category_created", shop_uid=str(shop.uid), name=payload.name)
    return ProductCategoryPublic.model_validate(category)


async def list_products(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    user_id: int,
    q: str | None,
    category_uid: UUID | None,
    is_active: bool | None,
    page: int,
    limit: int,
) -> tuple[ProductsListResponse, int]:
    shop, membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)

    category_id = None
    if category_uid is not None:
        category = await _get_category_by_uid(db, shop_id=shop.id, uid=category_uid)
        if category is None:
            raise AppError(
                _CATEGORY_NOT_FOUND, status_code=status.HTTP_404_NOT_FOUND, field="category_uid"
            )
        category_id = category.id

    rows, total = await list_products_repo(
        db,
        shop_id=shop.id,
        q=q,
        category_id=category_id,
        is_active=is_active,
        page=page,
        limit=limit,
    )
    response = ProductsListResponse(
        products=await _with_stock(db, rows),
        viewer_role=membership.role,
    )
    return response, total


async def get_product(
    db: AsyncSession, *, shop_uid: UUID, product_uid: UUID, user_id: int
) -> ProductPublic:
    shop, _membership = await _require_member(db, shop_uid=shop_uid, user_id=user_id)
    row = await _get_product_or_404(db, shop_id=shop.id, product_uid=product_uid)
    return (await _with_stock(db, [row]))[0]


async def create_product(
    db: AsyncSession, *, shop_uid: UUID, user_id: int, payload: CreateProductRequest
) -> ProductPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)

    await lock_product_names(db, shop_id=shop.id)
    if await get_product_by_name(db, shop_id=shop.id, name=payload.name):
        raise AppError(_NAME_EXISTS, status_code=status.HTTP_409_CONFLICT, field="name")
    if payload.sku and await get_product_by_sku(db, shop_id=shop.id, sku=payload.sku):
        raise AppError(_SKU_EXISTS, status_code=status.HTTP_409_CONFLICT, field="sku")

    category = await _resolve_category(db, shop_id=shop.id, category_uid=payload.category_uid)
    product = Product(
        shop_id=shop.id,
        name=payload.name,
        sku=payload.sku,
        unit=payload.unit,
        description=payload.description,
        min_price=payload.min_price,
        category_id=category.id if category else None,
        created_by_user_id=user_id,
    )
    db.add(product)
    await db.flush()
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="product.created",
        entity_type="Product",
        entity_id=product.id,
        after=_audit_state(product, category),
    )
    await db.commit()
    await db.refresh(product)

    logger.info("product_created", shop_uid=str(shop.uid), product_uid=str(product.uid))
    return _product_public(product, category)


async def update_product(
    db: AsyncSession,
    *,
    shop_uid: UUID,
    product_uid: UUID,
    user_id: int,
    payload: UpdateProductRequest,
) -> ProductPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    product, category = await _get_product_or_404(db, shop_id=shop.id, product_uid=product_uid)
    before = _audit_state(product, category)

    updates = payload.model_dump(exclude_unset=True, exclude={"category_uid"})
    new_name: str | None = updates.get("name")
    name_changed = new_name is not None and new_name.lower() != product.name.lower()
    if name_changed:
        await lock_product_names(db, shop_id=shop.id)
    if name_changed and await get_product_by_name(db, shop_id=shop.id, name=new_name or ""):
        raise AppError(_NAME_EXISTS, status_code=status.HTTP_409_CONFLICT, field="name")
    sku_changed = updates.get("sku") and updates["sku"] != product.sku
    if sku_changed and await get_product_by_sku(db, shop_id=shop.id, sku=updates["sku"]):
        raise AppError(_SKU_EXISTS, status_code=status.HTTP_409_CONFLICT, field="sku")

    for field, value in updates.items():
        setattr(product, field, value)

    if "category_uid" in payload.model_fields_set:
        category = await _resolve_category(db, shop_id=shop.id, category_uid=payload.category_uid)
        product.category_id = category.id if category else None

    old, new = changed_fields(before, _audit_state(product, category))
    if new:
        record_audit(
            db,
            shop_id=shop.id,
            actor_user_id=user_id,
            action="product.updated",
            entity_type="Product",
            entity_id=product.id,
            before={"name": before["name"], **old},
            after={"name": product.name, **new},
        )
    await db.commit()
    await db.refresh(product)

    logger.info(
        "product_updated",
        shop_uid=str(shop.uid),
        product_uid=str(product.uid),
        fields=list(updates),
    )
    return (await _with_stock(db, [(product, category)]))[0]


async def set_product_active(
    db: AsyncSession, *, shop_uid: UUID, product_uid: UUID, user_id: int, active: bool
) -> ProductPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    product, category = await _get_product_or_404(db, shop_id=shop.id, product_uid=product_uid)

    was_active = product.is_active
    product.is_active = active
    if was_active != active:
        record_audit(
            db,
            shop_id=shop.id,
            actor_user_id=user_id,
            action="product.activated" if active else "product.deactivated",
            entity_type="Product",
            entity_id=product.id,
            before={"name": product.name, "is_active": was_active},
            after={"name": product.name, "is_active": active},
        )
    await db.commit()
    await db.refresh(product)

    logger.info(
        "product_active_flag_changed",
        shop_uid=str(shop.uid),
        product_uid=str(product.uid),
        active=active,
    )
    return (await _with_stock(db, [(product, category)]))[0]


async def upload_product_image(
    db: AsyncSession, *, shop_uid: UUID, product_uid: UUID, user_id: int, file: UploadFile
) -> ProductPublic:
    shop, _membership = await require_shop_manager(db, shop_uid=shop_uid, user_id=user_id)
    product, category = await _get_product_or_404(db, shop_id=shop.id, product_uid=product_uid)

    product.image = await save_upload(
        file, subdir=f"shops/{shop.uid}/products/{product.uid}", kind="image"
    )
    record_audit(
        db,
        shop_id=shop.id,
        actor_user_id=user_id,
        action="product.image_updated",
        entity_type="Product",
        entity_id=product.id,
        after={"name": product.name},
    )
    await db.commit()
    await db.refresh(product)

    return (await _with_stock(db, [(product, category)]))[0]
