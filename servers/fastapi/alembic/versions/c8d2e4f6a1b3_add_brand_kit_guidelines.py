"""add guidelines to brand_kits

Diretrizes de conteúdo do Kit de Marca (empresa, slogan, público-alvo, termos
preferidos e proibidos), em JSON. Coluna opcional: kits existentes ficam sem
diretrizes.

Revision ID: c8d2e4f6a1b3
Revises: b7e1f3a9c2d4
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "c8d2e4f6a1b3"
down_revision: str | None = "b7e1f3a9c2d4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLE = "brand_kits"
COLUMN = "guidelines"


def _columns() -> set[str] | None:
    inspector = sa.inspect(op.get_bind())
    if TABLE not in inspector.get_table_names():
        return None
    return {column["name"] for column in inspector.get_columns(TABLE)}


def upgrade() -> None:
    columns = _columns()
    if columns is None or COLUMN in columns:
        return
    with op.batch_alter_table(TABLE) as batch:
        batch.add_column(sa.Column(COLUMN, sa.JSON(), nullable=True))


def downgrade() -> None:
    columns = _columns()
    if columns is None or COLUMN not in columns:
        return
    with op.batch_alter_table(TABLE) as batch:
        batch.drop_column(COLUMN)
