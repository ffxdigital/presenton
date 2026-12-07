"""add brand_kits

Revision ID: a1b2c3d4e5f6
Revises: d4f6b8c0e2a4
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "a1b2c3d4e5f6"
down_revision: str | None = "d4f6b8c0e2a4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _has_table(table_name: str) -> bool:
    return table_name in sa.inspect(op.get_bind()).get_table_names()


def upgrade() -> None:
    if _has_table("brand_kits"):
        return
    op.create_table(
        "brand_kits",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("colors", sa.JSON(), nullable=False),
        sa.Column("heading_font", sa.JSON(), nullable=True),
        sa.Column("body_font", sa.JSON(), nullable=True),
        sa.Column("logo_light_path", sa.String(), nullable=True),
        sa.Column("logo_dark_path", sa.String(), nullable=True),
        sa.Column("voice", sa.String(), nullable=True),
        sa.ForeignKeyConstraint(["owner_id"], ["user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_brand_kits_owner_id", "brand_kits", ["owner_id"], unique=True)


def downgrade() -> None:
    if _has_table("brand_kits"):
        op.drop_index("ix_brand_kits_owner_id", table_name="brand_kits")
        op.drop_table("brand_kits")
