"""add email column to user

Revision ID: d4f6b8c0e2a4
Revises: c3e5a7b9d1f3
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "d4f6b8c0e2a4"
down_revision: str | None = "c3e5a7b9d1f3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "user" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("user")}
    if "email" in columns:
        return
    with op.batch_alter_table("user") as batch_op:
        batch_op.add_column(sa.Column("email", sa.String(length=255), nullable=True))
        batch_op.create_index("ix_user_email", ["email"], unique=True)


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "user" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("user")}
    if "email" not in columns:
        return
    with op.batch_alter_table("user") as batch_op:
        batch_op.drop_index("ix_user_email")
        batch_op.drop_column("email")
