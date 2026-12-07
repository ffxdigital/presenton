import asyncio
import uuid
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from api.v1.auth.context import reset_current_owner_id, set_current_owner_id
from api.v1.ppt.endpoints import presentation as presentation_endpoint
from models.create_presentation_from_json import (
    CreatePresentationFromJsonRequest,
    FromJsonSlide,
)
from models.generate_presentation_request import GeneratePresentationRequest
from models.sql.brand_kit import BrandKit
from models.sql.user import User
from services import database as _database_events  # noqa: F401
from services.brand_kit_service import (
    BRAND_VOICE_HEADING,
    BrandKitApplication,
    apply_brand_theme_and_fonts,
    brand_font_from_theme,
    brand_kit_enabled,
    merge_brand_voice,
    resolve_brand_kit_application,
)
from utils.datetime_utils import get_current_utc_datetime

OWNER, OTHER = uuid.uuid4(), uuid.uuid4()
FONT = {"name": "Acme Sans", "url": "/app_data/fonts/acme.woff2"}


def _kit(owner=OWNER, **overrides) -> BrandKit:
    values = dict(
        owner_id=owner,
        created_at=get_current_utc_datetime(),
        updated_at=get_current_utc_datetime(),
        name="Acme",
        enabled=True,
        colors={"primary": "#00AA55"},
        body_font=FONT,
        voice="Tom direto.",
    )
    values.update(overrides)
    return BrandKit(**values)


def _resolve(kits, *, owner=OWNER, use_brand_kit=True):
    async def run():
        engine = create_async_engine(
            "sqlite+aiosqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        async with engine.begin() as conn:
            await conn.run_sync(User.__table__.create)
            await conn.run_sync(BrandKit.__table__.create)
        async with async_sessionmaker(engine, expire_on_commit=False)() as session:
            session.add_all(kits)
            await session.commit()
            token = set_current_owner_id(owner)
            try:
                return await resolve_brand_kit_application(session, use_brand_kit)
            finally:
                reset_current_owner_id(token)

    return asyncio.run(run())


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setenv("PRESENTON_BRAND_KIT", "1")


# --- flag e resolução --------------------------------------------------------


def test_flag_is_off_by_default_and_only_exact_one_enables(monkeypatch):
    monkeypatch.delenv("PRESENTON_BRAND_KIT", raising=False)
    assert brand_kit_enabled() is False
    for value in ("0", "true", "yes", ""):
        monkeypatch.setenv("PRESENTON_BRAND_KIT", value)
        assert brand_kit_enabled() is False
    monkeypatch.setenv("PRESENTON_BRAND_KIT", "1")
    assert brand_kit_enabled() is True


def test_flag_off_ignores_an_existing_enabled_kit(monkeypatch):
    monkeypatch.delenv("PRESENTON_BRAND_KIT", raising=False)
    assert _resolve([_kit()]) is None


def test_flag_on_resolves_theme_font_and_voice(flag_on):
    application = _resolve([_kit()])
    assert application.theme["source"] == "brand_kit"
    assert application.theme["data"]["colors"]["primary"] == "#00AA55"
    assert application.theme["data"]["fonts"]["textFont"]["name"] == "Acme Sans"
    assert application.font == {"Acme Sans": "/app_data/fonts/acme.woff2"}
    assert application.voice == "Tom direto."


def test_theme_carries_logo_urls_only_when_the_kit_has_a_logo(flag_on, tmp_path, monkeypatch):
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(tmp_path))
    assert "logo" not in _resolve([_kit()]).theme

    light = tmp_path / "images" / "users" / "o" / "brand" / "logo-light-aa.png"
    application = _resolve([_kit(logo_light_path=str(light))])
    logo = application.theme["logo"]
    assert logo["light"].endswith("/app_data/images/users/o/brand/logo-light-aa.png")
    assert logo["dark"] is None


def test_theme_payload_logo_shape_and_opt_out(flag_on):
    from utils.brand_kit import BrandColors, brand_theme_payload, build_brand_theme

    theme, _ = build_brand_theme(BrandColors(primary="#112233"))
    assert "logo" not in brand_theme_payload(theme, "Acme")
    payload = brand_theme_payload(theme, "Acme", None, "/app_data/d.png")
    assert payload["logo"] == {"light": None, "dark": "/app_data/d.png"}
    # kit desligado ou use_brand_kit=false não deixa logo para a apresentação
    assert _resolve([_kit(logo_light_path="/x/logo.png", enabled=False)]) is None
    assert _resolve([_kit(logo_light_path="/x/logo.png")], use_brand_kit=False) is None


@pytest.mark.parametrize(
    "kits,owner,use_brand_kit",
    [
        ([], OWNER, True),
        ([_kit(enabled=False)], OWNER, True),
        ([_kit()], OWNER, False),
        ([_kit(owner=OTHER)], OWNER, True),
        ([_kit()], None, True),
    ],
)
def test_no_application_without_kit_enabled_owner_or_opt_in(
    flag_on, kits, owner, use_brand_kit
):
    assert _resolve(kits, owner=owner, use_brand_kit=use_brand_kit) is None


def test_font_without_url_still_sets_theme_font_but_registers_no_font_url(flag_on):
    application = _resolve([_kit(body_font={"name": "Georgia", "url": ""})])
    assert application.theme["data"]["fonts"]["textFont"]["name"] == "Georgia"
    assert application.font is None


# --- funções puras -----------------------------------------------------------

APPLICATION = BrandKitApplication(
    theme={"source": "brand_kit", "data": {}},
    font={"Acme Sans": "/f.woff2"},
    voice="Tom direto.",
)


def test_brand_theme_overrides_template_and_font_merges():
    theme, fonts = apply_brand_theme_and_fonts(
        {"source": "template"}, {"Inter": "/inter.css"}, APPLICATION
    )
    assert theme["source"] == "brand_kit"
    assert fonts == {"Inter": "/inter.css", "Acme Sans": "/f.woff2"}


def test_without_application_theme_and_fonts_pass_through_untouched():
    template_theme, template_fonts = {"source": "template"}, {"Inter": "/i.css"}
    assert apply_brand_theme_and_fonts(template_theme, template_fonts, None) == (
        template_theme,
        template_fonts,
    )
    assert apply_brand_theme_and_fonts(None, None, None) == (None, None)


def test_brand_font_added_even_when_template_has_no_fonts():
    _, fonts = apply_brand_theme_and_fonts(None, None, APPLICATION)
    assert fonts == {"Acme Sans": "/f.woff2"}


def test_voice_is_appended_after_user_instructions_without_replacing_them():
    merged = merge_brand_voice("Foque em dados.", APPLICATION)
    assert merged.startswith("Foque em dados.")
    assert merged.endswith(f"{BRAND_VOICE_HEADING}\nTom direto.")
    assert merge_brand_voice(None, APPLICATION) == (
        f"{BRAND_VOICE_HEADING}\nTom direto."
    )
    assert merge_brand_voice("   ", APPLICATION) == (
        f"{BRAND_VOICE_HEADING}\nTom direto."
    )


def test_voice_is_not_added_without_application_or_voice():
    assert merge_brand_voice("Foque.", None) == "Foque."
    assert merge_brand_voice(None, None) is None
    silent = BrandKitApplication(theme={}, font=None, voice=None)
    assert merge_brand_voice("Foque.", silent) == "Foque."


# --- modelos de requisição ---------------------------------------------------


def test_use_brand_kit_defaults_to_true_in_both_requests():
    assert GeneratePresentationRequest(content="x").use_brand_kit is True
    from_json = CreatePresentationFromJsonRequest(
        slides=[FromJsonSlide(layout="a", content={})]
    )
    assert from_json.use_brand_kit is True


# --- from-json ---------------------------------------------------------------


def _prepare_from_json(application, **request_fields):
    prepared = (
        {"layouts": []},
        object(),
        {"Inter": "/inter.css"},
        {"source": "template", "data": {"colors": {}}},
    )
    data = CreatePresentationFromJsonRequest(
        slides=[FromJsonSlide(layout="a", content={})], **request_fields
    )
    with patch.object(
        presentation_endpoint,
        "_resolve_generation_layout",
        new=AsyncMock(return_value=prepared),
    ), patch.object(
        presentation_endpoint, "validate_from_json_slides"
    ), patch.object(
        presentation_endpoint,
        "resolve_brand_kit_application",
        new=AsyncMock(return_value=application),
    ) as resolver:
        result = asyncio.run(presentation_endpoint._prepare_from_json(data, object()))
    return prepared, result, resolver


def test_from_json_uses_brand_theme_and_fonts_when_resolved():
    prepared, result, resolver = _prepare_from_json(APPLICATION)
    assert result[0] is prepared[0] and result[1] is prepared[1]
    assert result[2] == {"Inter": "/inter.css", "Acme Sans": "/f.woff2"}
    assert result[3]["source"] == "brand_kit"
    assert resolver.await_args.args[1] is True


def test_from_json_is_unchanged_without_application_and_forwards_opt_out():
    prepared, result, resolver = _prepare_from_json(None, use_brand_kit=False)
    assert result == prepared
    assert resolver.await_args.args[1] is False


@pytest.mark.parametrize(
    "theme,expected",
    [
        (None, None),
        ({"source": "template", "data": {}}, None),
        ({"source": "brand_kit", "data": {"fonts": {"textFont": {"name": "A", "url": ""}}}}, None),
        ({"source": "brand_kit", "data": {}}, None),
        (
            {"source": "brand_kit", "data": {"fonts": {"textFont": {"name": "A", "url": "/a.woff2"}}}},
            {"A": "/a.woff2"},
        ),
    ],
)
def test_brand_font_from_theme_only_reads_brand_kit_themes_with_a_url(theme, expected):
    assert brand_font_from_theme(theme) == expected
