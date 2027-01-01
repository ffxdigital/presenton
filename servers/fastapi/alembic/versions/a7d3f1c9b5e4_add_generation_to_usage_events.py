"""add generation tracking to usage events

IA-1I: cada consumo passa a dizer de qual geração veio (`generation_id`, o id
da apresentação) e como ela terminou (`generation_outcome`: nulo em andamento,
`delivered` ou `refunded`), para devolver os créditos de uma geração que falhou.

Revision ID: a7d3f1c9b5e4
Revises: f6b2d4a8c1e3
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "a7d3f1c9b5e4"
down_revision: str | None = "f6b2d4a8c1e3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLE = "usage_events"
INDEX = "ix_usage_events_generation_id"


def _columns() -> set[str] | None:
    inspector = sa.inspect(op.get_bind())
    if TABLE not in inspector.get_table_names():
        return None
    return {column["name"] for column in inspector.get_columns(TABLE)}


def upgrade() -> None:
    columns = _columns()
    if columns is None:
        return
    with op.batch_alter_table(TABLE) as batch:
        if "generation_id" not in columns:
            batch.add_column(sa.Column("generation_id", sa.String(36), nullable=True))
            batch.create_index(INDEX, ["generation_id"])
        if "generation_outcome" not in columns:
            batch.add_column(
                sa.Column("generation_outcome", sa.String(16), nullable=True)
            )


def downgrade() -> None:
    columns = _columns()
    if columns is None:
        return
    with op.batch_alter_table(TABLE) as batch:
        if "generation_outcome" in columns:
            batch.drop_column("generation_outcome")
        if "generation_id" in columns:
            batch.drop_index(INDEX)
            batch.drop_column("generation_id")
