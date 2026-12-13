"""batch sale price

Revision ID: a7e3c9d41b52
Revises: 056fe1d82744
Create Date: 2026-12-13 10:00:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a7e3c9d41b52'
down_revision: str | None = '056fe1d82744'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('inventory_batches', sa.Column('sale_price', sa.Numeric(precision=12, scale=2), nullable=True))
    op.create_check_constraint(op.f('ck_inventory_batches_sale_price_non_negative'), 'inventory_batches', 'sale_price >= 0')


def downgrade() -> None:
    op.drop_constraint(op.f('ck_inventory_batches_sale_price_non_negative'), 'inventory_batches', type_='check')
    op.drop_column('inventory_batches', 'sale_price')
