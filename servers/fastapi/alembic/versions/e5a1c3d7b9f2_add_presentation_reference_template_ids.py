"""add reference_template_ids to presentations

Templates do próprio usuário usados como referência de design no modo
inteligente (lista de ids de ``template_v2``, em JSON). Coluna opcional:
apresentações existentes seguem sem referência de template.

Revision ID: e5a1c3d7b9f2
Revises: d9e3f5a7b2c4
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "e5a1c3d7b9f2"
down_revision: str | None = "d9e3f5a7b2c4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLE = "presentations"
COLUMN = "reference_template_ids"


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
