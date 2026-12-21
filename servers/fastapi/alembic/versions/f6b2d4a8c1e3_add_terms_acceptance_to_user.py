"""add terms acceptance to user

Registro do aceite dos Termos de Uso e da Política de Privacidade no cadastro
público: data (`terms_accepted_at`) e versão do texto (`terms_version`).
Colunas opcionais: contas existentes e as criadas pelo admin seguem nulas.

Revision ID: f6b2d4a8c1e3
Revises: e5a1c3d7b9f2
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "f6b2d4a8c1e3"
down_revision: str | None = "e5a1c3d7b9f2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLE = "user"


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
        if "terms_accepted_at" not in columns:
            batch.add_column(
                sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=True)
            )
        if "terms_version" not in columns:
            batch.add_column(sa.Column("terms_version", sa.String(16), nullable=True))


def downgrade() -> None:
    columns = _columns()
    if columns is None:
        return
    with op.batch_alter_table(TABLE) as batch:
        if "terms_version" in columns:
            batch.drop_column("terms_version")
        if "terms_accepted_at" in columns:
            batch.drop_column("terms_accepted_at")
