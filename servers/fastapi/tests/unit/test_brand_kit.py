import importlib.util
import uuid
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from models.sql.brand_kit import BrandKit
from models.sql.user import User
from templates.v2.theme import contrast_ratio
from utils.brand_kit import (
    BrandColors,
    BrandFont,
    BrandKitInput,
    LogoValidationError,
    build_brand_theme,
    brand_theme_payload,
    detect_logo_format,
    sanitize_svg,
)

MIGRATION = (
    Path(__file__).resolve().parents[2]
    / "alembic"
    / "versions"
    / "a1b2c3d4e5f6_add_brand_kits.py"
)
GUIDELINES_MIGRATION = MIGRATION.parent / "c8d2e4f6a1b3_add_brand_kit_guidelines.py"
SLIDE_OPTIONS_MIGRATION = MIGRATION.parent / "d9e3f5a7b2c4_add_brand_kit_slide_options.py"


# --- build_brand_theme -------------------------------------------------------


def test_only_primary_is_required_and_theme_is_complete():
    theme, warnings = build_brand_theme(BrandColors(primary="#0a5"))
    colors = theme.colors
    assert colors.primary == "#00AA55"
    assert colors.background == "#FFFFFF"
    graph = [getattr(colors, f"graph_{index}") for index in range(10)]
    assert len(set(graph)) == 10
    assert graph[0] == "#00AA55"
    assert contrast_ratio(colors.background_text, colors.background) >= 4.5
    assert contrast_ratio(colors.primary_text, colors.primary) >= 4.5
    assert colors.card != colors.background
    assert colors.stroke != colors.background
    assert theme.fonts.textFont.name == "Inter"
    assert warnings == []


def test_low_contrast_text_is_repaired_with_warning():
    theme, warnings = build_brand_theme(
        BrandColors(primary="#112233", background="#FFFFFF", text="#EEEEEE")
    )
    assert theme.colors.background_text == "#000000"
    assert len(warnings) == 1 and "#EEEEEE" in warnings[0]


def test_readable_text_is_kept_without_warning():
    theme, warnings = build_brand_theme(
        BrandColors(primary="#112233", background="#FFFFFF", text="#222222")
    )
    assert theme.colors.background_text == "#222222"
    assert warnings == []


def test_dark_background_gets_light_text():
    theme, _ = build_brand_theme(BrandColors(primary="#FF6600", background="#101010"))
    assert theme.colors.background_text == "#FFFFFF"


def test_card_and_stroke_too_close_to_background_are_separated():
    theme, _ = build_brand_theme(
        BrandColors(
            primary="#112233", background="#FFFFFF", card="#FFFFFE", stroke="#FFFFFF"
        )
    )
    assert theme.colors.card != "#FFFFFE"
    assert theme.colors.stroke != "#FFFFFF"


def test_given_graph_colors_come_first():
    theme, _ = build_brand_theme(
        BrandColors(primary="#112233", graph=["#FF0000", "#00FF00"])
    )
    assert theme.colors.graph_0 == "#FF0000"
    assert theme.colors.graph_1 == "#00FF00"


def test_body_font_goes_to_theme_and_payload_marks_brand_source():
    font = BrandFont(name="Acme Sans", url="/app_data/fonts/acme.woff2")
    theme, _ = build_brand_theme(BrandColors(primary="#112233"), font)
    assert theme.fonts.textFont.name == "Acme Sans"
    payload = brand_theme_payload(theme, "Acme")
    assert payload["source"] == "brand_kit"
    assert payload["data"]["fonts"]["textFont"]["url"] == "/app_data/fonts/acme.woff2"


# --- validação de entrada ----------------------------------------------------


@pytest.mark.parametrize("value", ["red", "#12", "#GGGGGG", "", "url(x)"])
def test_invalid_hex_is_rejected(value):
    with pytest.raises(ValidationError):
        BrandColors(primary=value)


def test_invalid_graph_hex_and_too_many_graph_colors_are_rejected():
    with pytest.raises(ValidationError):
        BrandColors(primary="#112233", graph=["nope"])
    with pytest.raises(ValidationError):
        BrandColors(primary="#112233", graph=["#112233"] * 11)


@pytest.mark.parametrize(
    "name", ['A"B', "A;B", "A\\B", "A{B}", "", "x" * 101, "A</style>"]
)
def test_font_name_cannot_break_out_of_css(name):
    with pytest.raises(ValidationError):
        BrandFont(name=name)


@pytest.mark.parametrize(
    "url", ["javascript:alert(1)", "data:font/woff2;base64,AAA", "/a b", '/a"b']
)
def test_font_url_must_be_http_or_absolute_path(url):
    with pytest.raises(ValidationError):
        BrandFont(name="Acme", url=url)


def test_kit_input_limits_and_unknown_fields():
    colors = BrandColors(primary="#112233")
    with pytest.raises(ValidationError):
        BrandKitInput(colors=colors, voice="x" * 2001)
    with pytest.raises(ValidationError):
        BrandKitInput(colors=colors, name="x" * 81)
    with pytest.raises(ValidationError):
        BrandKitInput(colors=colors, owner_id=str(uuid.uuid4()))


# --- logo --------------------------------------------------------------------


def test_logo_format_detection_and_limits():
    assert detect_logo_format(b"\x89PNG\r\n\x1a\n" + b"0" * 10) == "png"
    assert detect_logo_format(b"\xff\xd8\xff\xe0" + b"0" * 10) == "jpeg"
    assert detect_logo_format(b'<svg xmlns="http://www.w3.org/2000/svg"/>') == "svg"
    with pytest.raises(LogoValidationError):
        detect_logo_format(b"GIF89a....")
    with pytest.raises(LogoValidationError):
        detect_logo_format(b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024))
    with pytest.raises(LogoValidationError):
        detect_logo_format(b"<svg>" + b"0" * (512 * 1024))


HOSTILE_SVG = b"""<svg xmlns="http://www.w3.org/2000/svg"
  xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)" width="10" height="10">
  <script>alert(1)</script>
  <foreignObject><div>x</div></foreignObject>
  <image href="http://evil.test/x.png"/>
  <style>@import url(http://evil.test/x.css);</style>
  <g onclick="alert(2)">
    <rect width="5" height="5" fill="#ff0000" style="fill:url(http://evil.test/f)"/>
    <use xlink:href="http://evil.test/x.svg#a"/>
    <use xlink:href="#ok"/>
    <circle r="2" fill="url(#grad)"/>
  </g>
</svg>"""


def test_sanitize_svg_removes_active_content_and_keeps_shapes():
    out = sanitize_svg(HOSTILE_SVG).decode()
    lowered = out.lower()
    for forbidden in (
        "script",
        "foreignobject",
        "onload",
        "onclick",
        "evil.test",
        "<image",
        "<style",
        "@import",
    ):
        assert forbidden not in lowered, forbidden
    assert "<rect" in out and "<circle" in out
    assert 'fill="#ff0000"' in out
    assert "#ok" in out and "url(#grad)" in out


@pytest.mark.parametrize(
    "payload",
    [
        b'<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "x">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>',
        b"<svg><",
        b'<html xmlns="http://www.w3.org/1999/xhtml"/>',
    ],
)
def test_sanitize_svg_rejects_dtd_malformed_and_non_svg(payload):
    with pytest.raises(LogoValidationError):
        sanitize_svg(payload)


# --- modelo e migração -------------------------------------------------------


def test_model_table_enforces_one_kit_per_owner():
    engine = sa.create_engine("sqlite://")
    User.__table__.create(engine)
    BrandKit.__table__.create(engine)
    owner = uuid.uuid4()
    row = lambda: {  # noqa: E731
        "id": uuid.uuid4(),
        "owner_id": owner,
        "created_at": sa.func.now(),
        "updated_at": sa.func.now(),
        "name": "Acme",
        "enabled": True,
        "colors": {"primary": "#112233"},
    }
    with engine.begin() as conn:
        conn.execute(BrandKit.__table__.insert().values(row()))
    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(BrandKit.__table__.insert().values(row()))


def _load_migration(path=MIGRATION):
    spec = importlib.util.spec_from_file_location(f"migration_{path.stem}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_migration_creates_and_drops_table_and_is_idempotent():
    migration = _load_migration()
    assert migration.down_revision == "d4f6b8c0e2a4"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        with Operations.context(MigrationContext.configure(conn)):
            migration.upgrade()
            migration.upgrade()
            columns = {c["name"] for c in sa.inspect(conn).get_columns("brand_kits")}
            assert columns == {
                "id",
                "owner_id",
                "created_at",
                "updated_at",
                "name",
                "enabled",
                "colors",
                "heading_font",
                "body_font",
                "logo_light_path",
                "logo_dark_path",
                "voice",
            }
            migration.downgrade()
            assert "brand_kits" not in sa.inspect(conn).get_table_names()
            migration.downgrade()


def test_migration_matches_model_columns():
    migrations = [
        _load_migration(),
        _load_migration(GUIDELINES_MIGRATION),
        _load_migration(SLIDE_OPTIONS_MIGRATION),
    ]
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        with Operations.context(MigrationContext.configure(conn)):
            for migration in migrations:
                migration.upgrade()
            migrated = {c["name"] for c in sa.inspect(conn).get_columns("brand_kits")}
    assert migrated == {column.name for column in BrandKit.__table__.columns}


@pytest.mark.parametrize(
    "path, column",
    [(GUIDELINES_MIGRATION, "guidelines"), (SLIDE_OPTIONS_MIGRATION, "slide_options")],
)
def test_kit_column_migrations_are_idempotent_and_reversible(path, column):
    create, guidelines = _load_migration(), _load_migration(path)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        # Em banco real a tabela ``user`` sempre existe; o batch do SQLite a
        # reflete por causa da chave estrangeira de ``owner_id``.
        conn.execute(sa.text('CREATE TABLE "user" (id CHAR(32) PRIMARY KEY)'))
        with Operations.context(MigrationContext.configure(conn)):
            guidelines.upgrade()  # sem a tabela: não faz nada
            create.upgrade()
            guidelines.upgrade()
            guidelines.upgrade()
            columns = {c["name"] for c in sa.inspect(conn).get_columns("brand_kits")}
            assert column in columns
            guidelines.downgrade()
            columns = {c["name"] for c in sa.inspect(conn).get_columns("brand_kits")}
            assert column not in columns and "voice" in columns


def test_alembic_keeps_a_single_head_and_brand_kits_is_in_the_chain():
    import re

    versions = MIGRATION.parent
    revisions, downs = {}, set()
    for path in versions.glob("*.py"):
        text = path.read_text()
        revision = re.search(r'^revision[^=]*=\s*"([^"]+)"', text, re.M)
        down = re.search(r'^down_revision[^=]*=\s*"([^"]+)"', text, re.M)
        if revision:
            revisions[revision.group(1)] = path.name
        if down:
            downs.add(down.group(1))
    heads = [rev for rev in revisions if rev not in downs]
    assert len(heads) == 1
    assert "a1b2c3d4e5f6" in revisions
