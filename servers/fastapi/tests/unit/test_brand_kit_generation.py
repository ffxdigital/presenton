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
    TEMPLATE_PALETTE_KEY,
    apply_brand_theme_and_fonts,
    attach_template_palette,
    brand_font_from_theme,
    brand_kit_enabled,
    brand_prompt_block,
    merge_brand_voice,
    resolve_brand_kit_application,
    template_palette_from_theme,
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
    assert payload["logo"] == {
        "light": None,
        "dark": "/app_data/d.png",
        "mode": "element",
        "size": {"light": None, "dark": None},
    }
    sized = brand_theme_payload(theme, "Acme", "/l.png", None, (180, 52), None)
    assert sized["logo"]["size"] == {"light": [180, 52], "dark": None}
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


GUIDELINES = {
    "company": "Consultoria de energia solar para indústrias.",
    "tagline": "Energia que rende.",
    "audience": "Diretores financeiros de médias empresas.",
    "preferred_terms": ["energia limpa", "economia"],
    "banned_terms": ["sinergia", "disruptivo"],
}


def test_flag_on_resolves_heading_and_body_fonts(flag_on):
    heading = {"name": "Montserrat", "url": "/vendor/fonts/sans_serif/montserrat/Montserrat[wght].ttf"}
    application = _resolve([_kit(heading_font=heading)])
    assert application.font == {
        "Montserrat": heading["url"],
        "Acme Sans": "/app_data/fonts/acme.woff2",
    }
    assert application.theme["slide_fonts"] == {"heading": heading, "body": FONT}
    # Sem fonte nenhuma no kit, o tema não manda trocar as fontes do template.
    assert "slide_fonts" not in _resolve([_kit(body_font=None)]).theme


def test_flag_on_resolves_saved_guidelines(flag_on):
    assert _resolve([_kit(guidelines=GUIDELINES)]).guidelines == GUIDELINES
    assert _resolve([_kit()]).guidelines is None


def test_prompt_block_carries_voice_then_every_guideline():
    application = BrandKitApplication(
        theme={}, font=None, voice="Tom direto.", guidelines=GUIDELINES
    )
    assert brand_prompt_block(application) == "\n".join(
        [
            BRAND_VOICE_HEADING,
            "Tom direto.",
            "Sobre a empresa: Consultoria de energia solar para indústrias.",
            "Slogan oficial (use exatamente assim, só quando fizer sentido): "
            "Energia que rende.",
            "Público-alvo: Diretores financeiros de médias empresas.",
            "Termos preferidos: energia limpa; economia",
            "Termos proibidos (nunca use, nem em títulos): sinergia; disruptivo",
        ]
    )


def test_guidelines_reach_the_prompt_even_without_voice():
    application = BrandKitApplication(
        theme={}, font=None, voice=None, guidelines={"banned_terms": ["sinergia"]}
    )
    merged = merge_brand_voice("Foque.", application)
    assert merged == (
        f"Foque.\n\n{BRAND_VOICE_HEADING}\n"
        "Termos proibidos (nunca use, nem em títulos): sinergia"
    )


def test_empty_guidelines_add_nothing():
    application = BrandKitApplication(theme={}, font=None, voice=None, guidelines={})
    assert brand_prompt_block(application) is None
    assert merge_brand_voice("Foque.", application) == "Foque."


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


# --- Paleta do template dentro do tema do kit ---------------------------------

TEMPLATE_THEME = {
    "source": "template",
    "data": {
        "colors": {
            "primary": "#213EBB",
            "graph_0": "#4F68C4",
            "background": "#F6F7FC",
            "broken": "azul",
            "also_broken": "#12345",
            "not_text": 7,
        }
    },
}
BRAND_THEME = {"source": "brand_kit", "name": "Acme Theme", "data": {"colors": {}}}


def test_template_palette_keeps_only_valid_hex_in_lowercase():
    assert template_palette_from_theme(TEMPLATE_THEME) == {
        "primary": "#213ebb",
        "graph_0": "#4f68c4",
        "background": "#f6f7fc",
    }


@pytest.mark.parametrize(
    "template_theme",
    [None, {}, {"data": None}, {"data": {"colors": []}}, {"data": {"colors": {"a": "x"}}}],
)
def test_template_palette_is_none_without_usable_colors(template_theme):
    assert template_palette_from_theme(template_theme) is None


def test_attach_palette_adds_it_to_the_brand_theme_without_mutating():
    original = {**BRAND_THEME}
    result = attach_template_palette(BRAND_THEME, TEMPLATE_THEME)
    assert result[TEMPLATE_PALETTE_KEY]["primary"] == "#213ebb"
    assert result["source"] == "brand_kit"
    assert BRAND_THEME == original and TEMPLATE_PALETTE_KEY not in BRAND_THEME


def test_attach_palette_leaves_other_themes_and_missing_palettes_alone():
    template_only = {"source": "template", "data": {}}
    assert attach_template_palette(template_only, TEMPLATE_THEME) is template_only
    assert attach_template_palette(None, TEMPLATE_THEME) is None
    assert attach_template_palette(BRAND_THEME, None) is BRAND_THEME
    assert attach_template_palette(BRAND_THEME, {"source": "template"}) is BRAND_THEME


def test_generation_theme_carries_the_template_palette():
    theme, _ = apply_brand_theme_and_fonts(TEMPLATE_THEME, None, APPLICATION)
    assert theme["source"] == "brand_kit"
    assert theme[TEMPLATE_PALETTE_KEY]["primary"] == "#213ebb"
    assert TEMPLATE_PALETTE_KEY not in APPLICATION.theme


class _FakeTemplate:
    id = "tpl-1"
    name = "Momentum"
    description = "Azul"
    theme = {"colors": {"primary": "#213EBB"}}


class _FakeSession:
    def __init__(self, template):
        self.template = template
        self.asked = []

    async def get(self, model, key):
        self.asked.append(key)
        return self.template


def test_prepare_template_theme_reads_the_chosen_template():
    session = _FakeSession(_FakeTemplate())
    result = asyncio.run(
        presentation_endpoint._prepare_template_theme("template:tpl-1", session)
    )
    assert session.asked == [presentation_endpoint._extract_template_id("template:tpl-1")]
    assert result["data"]["colors"]["primary"] == "#213EBB"
    attached = attach_template_palette(BRAND_THEME, result)
    assert attached[TEMPLATE_PALETTE_KEY] == {"primary": "#213ebb"}


def test_prepare_template_theme_is_none_when_the_template_is_gone():
    assert asyncio.run(
        presentation_endpoint._prepare_template_theme("template:x", _FakeSession(None))
    ) is None


# --- IA-1C, D: regras curtas para a IA geradora ---------------------------------


def test_generation_rules_cover_d1_to_d6_with_and_without_kit():
    from services.brand_kit_service import GENERATION_RULES_HEADING, generation_rules_block, merge_generation_rules

    without_kit = generation_rules_block(None)
    for expected in (
        "cover slide and a closing slide",  # D1
        "Table Of Contents",  # D2
        "cover and on the closing slide",  # D3
        "never write a footer",  # D4 (comparação em minúsculas abaixo)
        "Never invent contact details",  # D5
        "Color 1 to Color 6",  # D6
    ):
        assert expected.lower() in without_kit.lower(), expected
    # IA-1D, item 8: o número de slides inclui capa e encerramento, com ou sem kit.
    assert "includes both" in without_kit
    assert "includes both" in generation_rules_block(APPLICATION)
    assert "appends the brand closing slide" not in generation_rules_block(APPLICATION)
    merged = merge_generation_rules("Foque em dados.", None)
    assert merged.startswith("Foque em dados.") and GENERATION_RULES_HEADING in merged
    # Não duplica quando o bloco já está nas instruções.
    assert merge_generation_rules(merged, None) == merged
    assert merge_generation_rules(None, None).startswith(GENERATION_RULES_HEADING)
