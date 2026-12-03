"""add stripe_events table

Revision ID: c3e5a7b9d1f3
Revises: b2d4f6a8c0e2
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "c3e5a7b9d1f3"
down_revision: str | None = "b2d4f6a8c0e2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    if "stripe_events" not in set(sa.inspect(op.get_bind()).get_table_names()):
        op.create_table(
            "stripe_events",
            sa.Column("id", sa.String(length=128), primary_key=True, nullable=False),
            sa.Column("type", sa.String(length=96), nullable=False),
            sa.Column("processed_at", sa.DateTime(timezone=True), nullable=False),
        )


def downgrade() -> None:
    if "stripe_events" in set(sa.inspect(op.get_bind()).get_table_names()):
        op.drop_table("stripe_events")
