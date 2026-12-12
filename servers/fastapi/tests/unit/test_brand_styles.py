import json
from pathlib import Path
import asyncio
import re

import pytest
from fastapi import HTTPException

from api.v1.ppt.endpoints import brand_kit as kit_endpoint
from api.v1.ppt.endpoints import presentation as endpoint
from services import brand_styles
from services.brand_kit_service import brand_identity_prompt_block, merge_brand_voice
from utils.pptx_theme import brand_palette

HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _create(session, **kwargs):
    kwargs.setdefault("content", "Apresentação breve sobre as 4 fases da lua")
    return asyncio.run(endpoint.create_presentation(sql_session=session, **kwargs))


@pytest.fixture
def kit_on(monkeypatch):
    monkeypatch.setenv("PRESENTON_BRAND_KIT", "1")


def test_catalog_has_ten_valid_styles():
    styles = brand_styles.list_brand_styles()
    assert len(styles) == 10 and len({s["id"] for s in styles}) == 10
    for style in styles:
        assert all(HEX.match(color) for color in style["colors"])
        assert style["name"] and style["heading_font"] and style["body_font"]


@pytest.mark.parametrize("style_id", [s["id"] for s in brand_styles.list_brand_styles()])
def test_every_style_becomes_a_complete_brand_application(style_id):
    application = brand_styles.brand_style_application(style_id)
    theme = application.theme
    assert theme["source"] == "brand_kit" and "logo" not in theme
    block = brand_identity_prompt_block(theme)
    primary = theme["data"]["colors"]["primary"].upper()
    assert primary in block and "MANDATORY BRAND IDENTITY" in block
    assert theme["slide_fonts"]["heading"]["name"] in block
    assert "Do not draw a logo" not in block  # sem logo: nenhuma área reservada
    assert brand_palette(theme) is not None  # o tema do PPTX também sai com o estilo
    assert application.voice and application.guidelines is None


def test_style_voice_is_merged_into_instructions_and_unknown_ids_return_none():
    application = brand_styles.brand_style_application("violeta-ousado")
    assert "Estilo visual" in merge_brand_voice("Foco em investidores", application)
    assert brand_styles.brand_style_application("nao-existe") is None
    assert brand_styles.brand_style_application(None) is None
    assert brand_styles.brand_style_application("../x") is None


@pytest.mark.parametrize("style_id", [s["id"] for s in brand_styles.list_brand_styles()])
def test_every_style_font_has_a_local_file(style_id):
    # Sem o arquivo, a fonte cai em substituta na tela e fica de fora do PPTX.
    from pathlib import Path

    public = Path(__file__).resolve().parents[3] / "nextjs" / "public"
    if not (public / "vendor" / "fonts").is_dir():
        pytest.skip("catálogo de fontes ausente")
    for role in ("heading", "body"):
        url = brand_styles.brand_style_application(style_id).theme["slide_fonts"][role]["url"]
        assert url and (public / url.lstrip("/")).is_file(), (style_id, role, url)


def test_local_font_files_are_attached_when_the_catalog_has_them():
    theme = brand_styles.brand_style_application("marinho-verde").theme
    assert theme["slide_fonts"]["heading"]["url"].startswith("/vendor/fonts/")


TEMPLATES_ROOT = Path(__file__).resolve().parents[4] / "templates"


def test_endpoint_lists_styles_only_with_the_flag(monkeypatch):
    monkeypatch.delenv("PRESENTON_BRAND_KIT", raising=False)
    off = asyncio.run(kit_endpoint.get_brand_styles(None))
    assert off.enabled is False and off.styles == []
    monkeypatch.setenv("PRESENTON_BRAND_KIT", "1")
    on = asyncio.run(kit_endpoint.get_brand_styles(None))
    assert on.enabled and on.plan_allowed and len(on.styles) == 10


def _plan_without_kit(monkeypatch):
    """Cobrança ligada e conta sem plano com `brand_kit` (teste gratuito)."""
    from unittest.mock import AsyncMock

    denied = AsyncMock(return_value=False)
    monkeypatch.setattr(kit_endpoint, "owner_can_use_brand_kit", denied)
    monkeypatch.setattr(endpoint, "owner_can_use_brand_kit", denied)
    return denied


def test_styles_list_is_empty_when_the_plan_has_no_brand_kit(kit_on, monkeypatch):
    _plan_without_kit(monkeypatch)
    response = asyncio.run(kit_endpoint.get_brand_styles(None))
    assert response.enabled is True
    assert response.plan_allowed is False
    assert response.styles == []


def test_create_with_a_style_is_refused_when_the_plan_has_no_brand_kit(
    fake_async_session, kit_on, monkeypatch
):
    _plan_without_kit(monkeypatch)
    with pytest.raises(HTTPException) as error:
        _create(fake_async_session, generation_mode="smart", brand_style_id="creme-coral")
    assert error.value.status_code == 403
    assert fake_async_session.added == []


def test_create_without_a_style_still_works_on_a_plan_without_brand_kit(
    fake_async_session, kit_on, monkeypatch
):
    denied = _plan_without_kit(monkeypatch)
    presentation = _create(fake_async_session, generation_mode="smart")
    assert presentation is not None
    denied.assert_not_awaited()  # a checagem só roda quando há estilo


def test_create_applies_the_style_without_touching_the_account_kit(fake_async_session, kit_on, monkeypatch):
    resolver = pytest.importorskip("unittest.mock").AsyncMock()
    monkeypatch.setattr(endpoint, "resolve_brand_kit_application", resolver)
    presentation = _create(fake_async_session, generation_mode="smart", brand_style_id="creme-coral")
    assert presentation.theme["source"] == "brand_kit"
    assert presentation.theme["data"]["colors"]["primary"].upper() == "#E8603A"
    assert "Plus Jakarta Sans" in presentation.theme["slide_fonts"]["heading"]["name"]
    assert "Estilo visual" in presentation.instructions
    resolver.assert_not_awaited()  # o kit da conta nem é lido
    assert fake_async_session.added  # só a apresentação foi salva


def test_create_applies_the_style_in_standard_mode_too(fake_async_session, kit_on):
    presentation = _create(fake_async_session, generation_mode="standard", brand_style_id="creme-coral")
    assert presentation.generation_mode == "standard"
    assert presentation.theme["data"]["colors"]["primary"].upper() == "#E8603A"
    assert "Estilo visual" in presentation.instructions


def test_every_style_names_the_template_it_runs_on_in_standard_mode():
    summaries = {s["id"]: s for s in brand_styles.list_brand_styles()}
    # O seletor do /outline casa por id (UUID do template empacotado), não pelo nome da pasta.
    expected = json.loads((TEMPLATES_ROOT / "rainha-pessoal-02" / "template.json").read_text())["id"]
    assert summaries["creme-coral"]["template_id"] == expected
    assert all(s["template_id"] for s in summaries.values())


def test_create_rejects_style_flag_off_or_unknown(fake_async_session, monkeypatch):
    monkeypatch.setenv("PRESENTON_BRAND_KIT", "1")
    with pytest.raises(HTTPException) as error:
        _create(fake_async_session, generation_mode="smart", brand_style_id="nao-existe")
    assert error.value.status_code == 404
    monkeypatch.delenv("PRESENTON_BRAND_KIT")
    with pytest.raises(HTTPException) as error:
        _create(fake_async_session, generation_mode="smart", brand_style_id="creme-coral")
    assert error.value.status_code == 400
    assert fake_async_session.added == []
