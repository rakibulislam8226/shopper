"""integer quantities

Revision ID: 056fe1d82744
Revises: 83bd0f1d7c18
Create Date: 2026-12-10 17:08:30.548468
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '056fe1d82744'
down_revision: str | None = '83bd0f1d7c18'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# Stock is counted in whole units. Every quantity column moves from
# Numeric(12, 2) to Integer.
COLUMNS = [
    ("inventory_batches", "quantity"),
    ("inventory_batches", "remaining_quantity"),
    ("inventory_movement_logs", "quantity_change"),
    ("inventory_movement_logs", "balance_after"),
    ("products", "stock_quantity"),
    ("purchase_returns", "quantity"),
    ("sale_returns", "quantity"),
    ("sale_transactions", "quantity"),
]


def upgrade() -> None:
    bind = op.get_bind()
    # Never round silently: a fractional quantity would break the
    # stock == sum(batch remaining) invariant. Fix such rows first.
    for table, column in COLUMNS:
        fractional = bind.execute(
            sa.text(f"SELECT count(*) FROM {table} WHERE {column} <> trunc({column})")
        ).scalar()
        if fractional:
            raise RuntimeError(
                f"{table}.{column} has {fractional} fractional value(s); "
                "convert them to whole units before upgrading."
            )

    op.alter_column("products", "stock_quantity", server_default=None)
    for table, column in COLUMNS:
        op.alter_column(
            table,
            column,
            existing_type=sa.NUMERIC(precision=12, scale=2),
            type_=sa.Integer(),
            existing_nullable=False,
            postgresql_using=f"{column}::integer",
        )
    op.alter_column("products", "stock_quantity", server_default="0")


def downgrade() -> None:
    op.alter_column("products", "stock_quantity", server_default=None)
    for table, column in COLUMNS:
        op.alter_column(
            table,
            column,
            existing_type=sa.Integer(),
            type_=sa.NUMERIC(precision=12, scale=2),
            existing_nullable=False,
        )
    op.alter_column("products", "stock_quantity", server_default="0")
