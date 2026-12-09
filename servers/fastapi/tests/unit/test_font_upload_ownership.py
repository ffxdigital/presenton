"""Fontes enviadas pertencem a quem as enviou.

Antes, ``font_uploads`` não tinha dono: qualquer conta listava, usava na
importação de PPTX e apagava (pelo nome do arquivo) as fontes de outra conta.
"""

import asyncio
import uuid
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi import HTTPException
from sqlalchemy import create_engine, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import migrations
from api.v1.auth.context import reset_current_owner_id, set_current_owner_id
from models.sql.font_upload import FontUpload
from models.sql.user import User
from services import database as _database_events  # noqa: F401
from templates.pptx_font_utils import normalize_font_family_name
from utils import font_uploads


FIRST_ID = uuid.UUID("00000000-0000-0000-0000-00000000000a")
SECOND_ID = uuid.UUID("00000000-0000-0000-0000-00000000000b")
ADMIN_ID = uuid.UUID("00000000-0000-0000-0000-0000000000ad")


def _user(user_id, username, *, superuser=False, admin_slot=None):
    return User(
        id=user_id,
        username=username,
        hashed_password="unused",
        is_active=True,
        is_superuser=superuser,
        is_verified=True,
        admin_slot=admin_slot,
    )


def _font(owner_id, fonts_dir: Path, family: str, filename: str) -> FontUpload:
    path = fonts_dir / filename
    path.write_bytes(b"font-bytes")
    return FontUpload(
        owner_id=owner_id,
        filename=filename,
        path=str(path),
        normalized_family_name=normalize_font_family_name(family),
        family_name=family,
        weight_class=400,
        size_bytes=10,
    )


@pytest.fixture
def font_db(monkeypatch, tmp_path):
    """Banco em memória com duas contas e um admin principal, uma fonte por conta."""
    fonts_dir = tmp_path / "fonts"
    fonts_dir.mkdir()
    monkeypatch.setattr(font_uploads, "get_fonts_directory", lambda: str(fonts_dir))
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(tmp_path))

    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    session_maker = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(font_uploads, "async_session_maker", session_maker)

    async def setup():
        async with engine.begin() as connection:
            await connection.run_sync(User.__table__.create)
            await connection.run_sync(FontUpload.__table__.create)
        async with session_maker() as session:
            session.add_all(
                [
                    _user(FIRST_ID, "first"),
                    _user(SECOND_ID, "second"),
                    _user(ADMIN_ID, "admin", superuser=True, admin_slot="primary"),
                    _font(FIRST_ID, fonts_dir, "Brandfont", "Brandfont_aaaaaaaa.ttf"),
                    _font(SECOND_ID, fonts_dir, "Otherfont", "Otherfont_bbbbbbbb.ttf"),
                ]
            )
            await session.commit()

    asyncio.run(setup())
    yield session_maker, fonts_dir
    asyncio.run(engine.dispose())


def _as_owner(owner_id, coroutine_factory):
    async def run():
        token = set_current_owner_id(owner_id)
        try:
            return await coroutine_factory()
        finally:
            reset_current_owner_id(token)

    return asyncio.run(run())


def _all_rows(session_maker):
    async def run():
        async with session_maker() as session:
            return (await session.scalars(select(FontUpload))).all()

    return asyncio.run(run())


def test_each_account_lists_only_its_own_fonts(font_db):
    first = _as_owner(FIRST_ID, font_uploads.list_font_uploads)
    second = _as_owner(SECOND_ID, font_uploads.list_font_uploads)

    assert [font.family_name for font in first.fonts] == ["Brandfont"]
    assert [font.family_name for font in second.fonts] == ["Otherfont"]


def test_an_account_cannot_delete_another_accounts_font(font_db):
    session_maker, fonts_dir = font_db

    for identifier in ("Brandfont_aaaaaaaa.ttf",):
        with pytest.raises(HTTPException) as error:
            _as_owner(
                SECOND_ID, lambda: font_uploads.delete_font_upload(identifier)
            )
        assert error.value.status_code == 404

    assert (fonts_dir / "Brandfont_aaaaaaaa.ttf").exists()
    assert {row.filename for row in _all_rows(session_maker)} == {
        "Brandfont_aaaaaaaa.ttf",
        "Otherfont_bbbbbbbb.ttf",
    }

    deleted = _as_owner(
        FIRST_ID, lambda: font_uploads.delete_font_upload("Brandfont_aaaaaaaa.ttf")
    )
    assert deleted.family_name == "Brandfont"
    assert not (fonts_dir / "Brandfont_aaaaaaaa.ttf").exists()


def test_pptx_font_matching_only_uses_the_accounts_own_uploads(font_db):
    names = ["Brandfont", "Otherfont"]
    first = _as_owner(
        FIRST_ID, lambda: font_uploads.get_font_uploads_for_names_by_variant(names)
    )

    assert set(first) == {"Brandfont"}
    assert first["Brandfont"]["regular"].owner_id == FIRST_ID


def test_new_uploads_are_stamped_with_the_current_account(font_db):
    session_maker, fonts_dir = font_db
    new_font = _font(None, fonts_dir, "Newfont", "Newfont_cccccccc.ttf")

    _as_owner(SECOND_ID, lambda: font_uploads._persist_built_font_upload(new_font))

    rows = {row.filename: row.owner_id for row in _all_rows(session_maker)}
    assert rows["Newfont_cccccccc.ttf"] == SECOND_ID


def test_listing_never_adopts_files_of_other_accounts_or_orphans(
    font_db, monkeypatch
):
    session_maker, fonts_dir = font_db
    # Arquivo sem linha no banco (upload antigo ou copiado à mão).
    (fonts_dir / "Orphan.ttf").write_bytes(b"font-bytes")
    monkeypatch.setattr(
        font_uploads,
        "_build_font_upload_from_path",
        lambda path, filename=None: FontUpload(
            filename=filename or Path(path).name,
            path=path,
            normalized_family_name="orphan",
            family_name="Orphan",
            weight_class=400,
            size_bytes=10,
        ),
    )

    listed = _as_owner(SECOND_ID, font_uploads.list_font_uploads)

    assert [font.family_name for font in listed.fonts] == ["Otherfont"]
    rows = {row.filename: row.owner_id for row in _all_rows(session_maker)}
    # Nenhuma duplicata do arquivo da primeira conta e o órfão vai para o admin
    # principal, como os demais dados legados (ver _backfill_legacy_ownership).
    assert rows == {
        "Brandfont_aaaaaaaa.ttf": FIRST_ID,
        "Otherfont_bbbbbbbb.ttf": SECOND_ID,
        "Orphan.ttf": ADMIN_ID,
    }


def _alembic_config(database_url: str) -> Config:
    config = Config()
    config.set_main_option(
        "script_location", str(Path(__file__).resolve().parents[2] / "alembic")
    )
    config.set_main_option("sqlalchemy.url", database_url)
    return config


def test_migration_gives_existing_fonts_to_the_primary_admin(tmp_path):
    database_url = f"sqlite:///{tmp_path / 'fonts.db'}"
    config = _alembic_config(database_url)
    command.upgrade(config, migrations.REVISION_BRAND_KITS)

    engine = create_engine(database_url)
    try:
        with engine.begin() as connection:
            for user_id, username, superuser, slot in (
                (SECOND_ID, "second", True, None),
                (ADMIN_ID, "admin", True, "primary"),
            ):
                connection.execute(
                    text(
                        'INSERT INTO "user" (id, username, hashed_password, is_active,'
                        " is_superuser, is_verified, admin_slot)"
                        " VALUES (:id, :username, 'x', 1, :superuser, 1, :slot)"
                    ),
                    {
                        "id": user_id.hex,
                        "username": username,
                        "superuser": superuser,
                        "slot": slot,
                    },
                )
            connection.execute(
                text(
                    "INSERT INTO font_uploads (id, created_at, filename, path,"
                    " normalized_family_name, size_bytes)"
                    " VALUES (:id, '2026-01-01 00:00:00', 'Legacy.ttf',"
                    " '/app_data/fonts/Legacy.ttf', 'legacy', 10)"
                ),
                {"id": uuid.uuid4().hex},
            )

        command.upgrade(config, "head")

        with engine.connect() as connection:
            version = connection.execute(
                text("SELECT version_num FROM alembic_version")
            ).scalar_one()
            owners = connection.execute(
                text("SELECT owner_id FROM font_uploads")
            ).scalars().all()

        assert version == migrations.REVISION_HEAD
        assert [uuid.UUID(str(owner)) for owner in owners] == [ADMIN_ID]
    finally:
        engine.dispose()
