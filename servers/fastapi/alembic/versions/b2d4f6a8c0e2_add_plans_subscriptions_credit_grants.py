"""add plans, subscriptions and credit_grants tables

Revision ID: b2d4f6a8c0e2
Revises: a1c2e3f4b5d6
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "b2d4f6a8c0e2"
down_revision: str | None = "a1c2e3f4b5d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    existing = set(sa.inspect(op.get_bind()).get_table_names())

    if "plans" not in existing:
        op.create_table(
            "plans",
            sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
            sa.Column("code", sa.String(length=64), nullable=False),
            sa.Column("name", sa.String(length=128), nullable=False),
            sa.Column("description", sa.String(length=512), nullable=True),
            sa.Column("price_cents", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("currency", sa.String(length=8), nullable=False, server_default="BRL"),
            sa.Column("interval", sa.String(length=16), nullable=False, server_default="month"),
            sa.Column("credits_per_period", sa.Float(), nullable=False, server_default="0"),
            sa.Column("features", sa.JSON(), nullable=False),
            sa.Column("stripe_price_id", sa.String(length=128), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_plans_code", "plans", ["code"], unique=True)

    if "subscriptions" not in existing:
        op.create_table(
            "subscriptions",
            sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
            sa.Column(
                "owner_id",
                sa.Uuid(),
                sa.ForeignKey("user.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "plan_id",
                sa.Uuid(),
                sa.ForeignKey("plans.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column("status", sa.String(length=16), nullable=False, server_default="active"),
            sa.Column("stripe_customer_id", sa.String(length=128), nullable=True),
            sa.Column("stripe_subscription_id", sa.String(length=128), nullable=True),
            sa.Column("current_period_start", sa.DateTime(timezone=True), nullable=False),
            sa.Column("current_period_end", sa.DateTime(timezone=True), nullable=False),
            sa.Column(
                "cancel_at_period_end", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_subscriptions_owner_id", "subscriptions", ["owner_id"])
        op.create_index("ix_subscriptions_status", "subscriptions", ["status"])

    if "credit_grants" not in existing:
        op.create_table(
            "credit_grants",
            sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
            sa.Column(
                "owner_id",
                sa.Uuid(),
                sa.ForeignKey("user.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("source", sa.String(length=24), nullable=False),
            sa.Column("credits", sa.Float(), nullable=False, server_default="0"),
            sa.Column("remaining", sa.Float(), nullable=False, server_default="0"),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("note", sa.String(length=256), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_credit_grants_owner_id", "credit_grants", ["owner_id"])
        op.create_index("ix_credit_grants_expires_at", "credit_grants", ["expires_at"])


def downgrade() -> None:
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    if "credit_grants" in existing:
        op.drop_index("ix_credit_grants_expires_at", table_name="credit_grants")
        op.drop_index("ix_credit_grants_owner_id", table_name="credit_grants")
        op.drop_table("credit_grants")
    if "subscriptions" in existing:
        op.drop_index("ix_subscriptions_status", table_name="subscriptions")
        op.drop_index("ix_subscriptions_owner_id", table_name="subscriptions")
        op.drop_table("subscriptions")
    if "plans" in existing:
        op.drop_index("ix_plans_code", table_name="plans")
        op.drop_table("plans")
