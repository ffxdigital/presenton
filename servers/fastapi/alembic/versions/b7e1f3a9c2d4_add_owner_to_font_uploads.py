"""add owner_id to font_uploads

Fontes enviadas passam a ter dono. As que já existem vão para o administrador
principal, como os demais dados legados (``_backfill_legacy_ownership``).

Revision ID: b7e1f3a9c2d4
Revises: a1b2c3d4e5f6
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "b7e1f3a9c2d4"
down_revision: str | None = "a1b2c3d4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLE = "font_uploads"


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = inspector.get_table_names()
    if TABLE not in tables:
        return

    columns = {column["name"] for column in inspector.get_columns(TABLE)}
    if "owner_id" not in columns:
        with op.batch_alter_table(TABLE) as batch:
            batch.add_column(sa.Column("owner_id", sa.Uuid(), nullable=True))
            batch.create_index(f"ix_{TABLE}_owner_id", ["owner_id"])
            batch.create_foreign_key(
                f"fk_{TABLE}_owner_id_user",
                "user",
                ["owner_id"],
                ["id"],
                ondelete="CASCADE",
            )

    if "user" not in tables:
        return
    user_table = sa.table(
        "user",
        sa.column("id", sa.Uuid()),
        sa.column("is_superuser", sa.Boolean()),
        sa.column("admin_slot", sa.String(length=32)),
    )
    admin_id = bind.execute(
        sa.select(user_table.c.id)
        .where(user_table.c.is_superuser.is_(True))
        .order_by((user_table.c.admin_slot == "primary").desc())
        .limit(1)
    ).scalar_one_or_none()
    if admin_id is None:
        # Sem admin ainda: o bootstrap atribui quando criar o primeiro.
        return
    font_table = sa.table(TABLE, sa.column("owner_id", sa.Uuid()))
    bind.execute(
        sa.update(font_table)
        .where(font_table.c.owner_id.is_(None))
        .values(owner_id=admin_id)
    )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if TABLE not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns(TABLE)}
    if "owner_id" not in columns:
        return
    with op.batch_alter_table(TABLE) as batch:
        batch.drop_constraint(f"fk_{TABLE}_owner_id_user", type_="foreignkey")
        batch.drop_index(f"ix_{TABLE}_owner_id")
        batch.drop_column("owner_id")
