"""add slide_options to brand_kits

Opções de aplicação do Kit de Marca nos slides (canto, tamanho e escopo do
logo, rodapé fixo e slide de encerramento), em JSON. Coluna opcional: kits
existentes seguem com o comportamento padrão.

Revision ID: d9e3f5a7b2c4
Revises: c8d2e4f6a1b3
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "d9e3f5a7b2c4"
down_revision: str | None = "c8d2e4f6a1b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLE = "brand_kits"
COLUMN = "slide_options"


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
