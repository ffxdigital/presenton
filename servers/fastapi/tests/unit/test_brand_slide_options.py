"""Fase B do Kit de Marca: canto, tamanho e escopo do logo, rodapé e encerramento."""

import pytest
from pydantic import ValidationError

from api.v1.ppt.endpoints.presentation import (
    _apply_template_content_to_ui,
    _brand_closing_slide,
)
from models.sql.presentation import PresentationModel
from models.sql.slide import SlideModel
from utils.brand_kit import (
    BRAND_FOOTER_COMPONENT_ID,
    BRAND_FOOTER_ELEMENT_NAME,
    BRAND_LOGO_ELEMENT_NAME,
    BrandColors,
    BrandSlideOptions,
    attach_brand_elements,
    brand_closing_slide_ui,
    brand_slide_options,
    brand_theme_payload,
    build_brand_theme,
)

LIGHT, DARK = "/app_data/l.png", "/app_data/d.png"


def _theme(options=None, light=LIGHT, dark=DARK, background="#FFFFFF"):
    theme, _ = build_brand_theme(BrandColors(primary="#112233", background=background))
    return brand_theme_payload(
        theme, "Acme", light, dark, (180, 56), (180, 56), options
    )


def _component(ui, component_id):
    return next(
        (c for c in ui.get("components", []) if c.get("id") == component_id), None
    )


def _logo(ui):
    component = _component(ui, "brand_logo")
    return component and component["elements"][0] | {"position": component["position"]}


# --- opções -------------------------------------------------------------------


def test_defaults_keep_the_previous_behaviour_and_are_not_stored():
    assert BrandSlideOptions().to_storage() is None
    ui = attach_brand_elements({"components": []}, _theme(), 0)
    logo = _logo(ui)
    # Capa: canto superior esquerdo, até 56 px de altura (IA-1G).
    assert logo["position"] == {"x": 32, "y": 32}
    assert logo["size"] == {"width": 180, "height": 56}
    assert _component(ui, BRAND_FOOTER_COMPONENT_ID) is None
    # O encerramento não é mais escolha: existe mesmo com as opções padrão.
    assert brand_closing_slide_ui(_theme()) is not None


@pytest.mark.parametrize(
    "position, expected",
    [
        ("top_left", {"x": 32, "y": 32}),
        ("top_right", {"x": 1280 - 32 - 116, "y": 32}),
        ("bottom_left", {"x": 32, "y": 720 - 32 - 36}),
        ("bottom_right", {"x": 1280 - 32 - 116, "y": 720 - 32 - 36}),
    ],
)
def test_logo_goes_to_the_chosen_corner(position, expected):
    ui = attach_brand_elements({}, _theme({"logo_position": position}), 3)
    assert _logo(ui)["position"] == expected


@pytest.mark.parametrize(
    "size, expected", [("small", (120, 37)), ("medium", (180, 56)), ("large", (180, 56))]
)
def test_logo_size_scales_the_fitted_box(size, expected):
    ui = attach_brand_elements({}, _theme({"logo_size": size}), 0)
    logo = _logo(ui)
    assert (logo["size"]["width"], logo["size"]["height"]) == expected


def test_logo_scope_first_only_marks_the_cover_and_none_skips_inner_slides():
    first = _theme({"logo_scope": "first"})
    assert _logo(attach_brand_elements({}, first, 0)) is not None
    assert _logo(attach_brand_elements({}, first, 1)) is None
    # IA-1B: a capa sempre leva o logo, mesmo em kits antigos com escopo "none".
    none = _theme({"logo_scope": "none"})
    assert _logo(attach_brand_elements({}, none, 0)) is not None
    assert _logo(attach_brand_elements({}, none, 1)) is None


def test_invalid_options_are_refused_on_input_and_ignored_when_read():
    for bad in (
        {"logo_position": "middle"},
        {"logo_size": "huge"},
        {"footer_text": "a\nb"},
        {"footer_text": "x" * 121},
        {"closing_message": "x" * 81},
        {"closing_contact": "a\nb\nc\nd"},
        {"other": 1},
    ):
        with pytest.raises(ValidationError):
            BrandSlideOptions(**bad)
    theme = _theme()
    theme["slide_options"] = {"logo_position": "middle"}
    assert brand_slide_options(theme) == BrandSlideOptions()


# --- rodapé -------------------------------------------------------------------


def test_footer_sits_at_the_bottom_opposite_the_logo_on_every_slide():
    theme = _theme({"footer_text": "acme.com.br · (11) 4000-0000"})
    for index in (0, 5):
        ui = attach_brand_elements({"components": []}, theme, index)
        footer = _component(ui, BRAND_FOOTER_COMPONENT_ID)
        element = footer["elements"][0]
        assert element["name"] == BRAND_FOOTER_ELEMENT_NAME
        assert element["runs"][0]["text"] == "acme.com.br · (11) 4000-0000"
        assert element["decorative"] is True
        assert footer["position"] == {"x": 32, "y": 720 - 32 - 20}
        assert element["alignment"]["horizontal"] == "left"
        # Não invade o logo do canto inferior direito.
        assert footer["position"]["x"] + element["size"]["width"] <= 1280 - 32 - 180

    left = attach_brand_elements(
        {}, _theme({"footer_text": "acme", "logo_position": "bottom_left"}), 0
    )
    footer = _component(left, BRAND_FOOTER_COMPONENT_ID)
    assert footer["position"]["x"] >= 32 + 180
    assert footer["elements"][0]["alignment"]["horizontal"] == "right"

    top = attach_brand_elements({}, _theme({"footer_text": "acme", "logo_position": "top_right"}), 0)
    assert _component(top, BRAND_FOOTER_COMPONENT_ID)["elements"][0]["size"]["width"] == 1280 - 64


def test_footer_is_added_once_and_survives_content_hydration():
    theme = _theme({"footer_text": "acme.com.br"})
    ui = attach_brand_elements({"components": [{"id": "title", "elements": []}]}, theme, 0)
    again = attach_brand_elements(ui, theme, 0)
    assert [c["id"] for c in again["components"]] == ["title", "brand_logo", BRAND_FOOTER_COMPONENT_ID]
    hydrated = _apply_template_content_to_ui(again, {"brand_footer": {"x": "mudou"}})
    footer = _component(hydrated, BRAND_FOOTER_COMPONENT_ID)
    assert footer["elements"][0]["runs"][0]["text"] == "acme.com.br"


# --- slide de encerramento ----------------------------------------------------


def test_closing_slide_ui_has_brand_background_logo_message_and_contact():
    ui = brand_closing_slide_ui(
        _theme(
            {
                "closing_slide": True,
                "closing_message": "Vamos conversar?",
                "closing_contact": " contato@acme.com.br \n\n acme.com.br ",
            }
        )
    )
    assert ui["components"] == []
    background, logo, message, contact = ui["elements"]
    assert background["fill"]["color"] == "#112233"
    # Fundo escuro: usa o logo para fundo escuro, centralizado e ampliado.
    assert logo["name"] == BRAND_LOGO_ELEMENT_NAME and logo["data"] == DARK
    assert logo["position"]["x"] * 2 + logo["size"]["width"] == 1280
    assert message["runs"][0]["text"] == "Vamos conversar?"
    assert message["decorative"] is False
    assert contact["runs"][0]["text"] == "contato@acme.com.br\nacme.com.br"
    assert message["font"]["color"] == contact["font"]["color"] == "#FFFFFF"


def test_closing_slide_without_logo_or_contact_uses_default_message():
    ui = brand_closing_slide_ui(_theme({"closing_slide": True}, light=None, dark=None))
    assert [e["type"] for e in ui["elements"]] == ["vector", "text"]
    assert ui["elements"][1]["runs"][0]["text"] == "Obrigado!"


def test_closing_slide_model_is_a_blank_layout_slide_after_the_last_one():
    presentation = PresentationModel(content="x", n_slides=2, language="pt", theme=_theme({"closing_slide": True}))
    slides = [
        SlideModel(presentation=presentation.id, layout_group="momentum", layout="a", index=i, content={})
        for i in range(2)
    ]
    closing = _brand_closing_slide(presentation, slides)
    assert closing.layout == "__blank_slide__"
    assert closing.layout_group == "momentum"
    assert closing.index == 2
    assert closing.content == {}
    assert closing.ui["elements"][-1]["runs"][0]["text"] == "Obrigado!"

    presentation.theme = _theme()
    assert _brand_closing_slide(presentation, slides) is not None
    assert _brand_closing_slide(PresentationModel(content="x", n_slides=0, language="pt"), []) is None


# --- fontes do kit no texto dos slides ------------------------------------------

from utils.brand_kit import BrandFont, apply_brand_fonts, brand_slide_fonts  # noqa: E402
from services.brand_kit_service import (  # noqa: E402
    brand_font_from_theme,
    brand_font_map_from_fonts,
)

HEADING = BrandFont(name="Montserrat", url="/vendor/fonts/sans_serif/montserrat/Montserrat[wght].ttf")
BODY = BrandFont(name="Lora", url="/vendor/fonts/serif/lora/Lora[wght].ttf")


def _font_theme(heading=None, body=None, options=None):
    theme, _ = build_brand_theme(BrandColors(primary="#112233"))
    return brand_theme_payload(
        theme, "Acme", None, None, None, None, options, heading_font=heading, body_font=body
    )


def _text(size, family="Lato Heavy", name="t"):
    font = {"size": size, "family": family, "bold": True, "color": "#111111"}
    return {"type": "text", "name": name, "font": dict(font), "runs": [{"text": "x", "font": dict(font)}]}


def _families(element):
    return {element["font"]["family"], *(run["font"]["family"] for run in element["runs"])}


def test_large_text_gets_heading_font_and_small_text_gets_body_font_in_nested_trees():
    ui = {
        "components": [
            {
                "id": "hero",
                "elements": [
                    _text(89, name="main_title"),
                    {"type": "group", "elements": [_text(14, name="card_body"), _text(32, name="metric")]},
                ],
            }
        ]
    }
    result = apply_brand_fonts(ui, _font_theme(HEADING, BODY))
    title, group = result["components"][0]["elements"]
    body, metric = group["elements"]
    assert _families(title) == {"Montserrat"}
    assert _families(metric) == {"Montserrat"}
    assert _families(body) == {"Lora"}
    # Peso, tamanho e cor do template continuam.
    assert title["font"]["size"] == 89 and title["font"]["bold"] is True
    assert title["runs"][0]["font"]["color"] == "#111111"
    # O ui original não é alterado.
    assert _families(ui["components"][0]["elements"][0]) == {"Lato Heavy"}


def test_body_font_alone_also_covers_titles_and_no_font_keeps_the_template():
    only_body = apply_brand_fonts({"elements": [_text(89), _text(14)]}, _font_theme(body=BODY))
    assert [_families(e) for e in only_body["elements"]] == [{"Lora"}, {"Lora"}]
    only_heading = apply_brand_fonts({"elements": [_text(89), _text(14)]}, _font_theme(heading=HEADING))
    assert [_families(e) for e in only_heading["elements"]] == [{"Montserrat"}, {"Lato Heavy"}]
    untouched = {"elements": [_text(89)]}
    assert apply_brand_fonts(untouched, _font_theme()) == untouched
    # Tema de template (não do kit) nunca troca fontes.
    assert brand_slide_fonts({"source": "template", "slide_fonts": {"body": BODY.model_dump()}}) == {}


def test_attach_brand_elements_applies_fonts_that_survive_content_hydration():
    theme = _font_theme(HEADING, BODY, {"footer_text": "acme.com.br", "closing_slide": True})
    headline = {**_text(89, name="headline"), "decorative": False}
    ui = attach_brand_elements({"components": [{"id": "hero", "elements": [headline]}]}, theme, 0)
    hydrated = _apply_template_content_to_ui(ui, {"hero": {"headline": "Novo título"}})
    headline = hydrated["components"][0]["elements"][0]
    assert headline["runs"][0]["text"] == "Novo título"
    assert _families(headline) == {"Montserrat"}
    footer = _component(hydrated, BRAND_FOOTER_COMPONENT_ID)["elements"][0]
    assert footer["font"]["family"] == "Lora"
    closing = brand_closing_slide_ui(theme)
    assert closing["elements"][-1]["font"]["family"] == "Montserrat"  # mensagem


def test_font_maps_carry_heading_and_body_for_export_and_old_themes_still_work():
    assert brand_font_map_from_fonts(HEADING, BODY) == {HEADING.name: HEADING.url, BODY.name: BODY.url}
    assert brand_font_map_from_fonts(BrandFont(name="Arial"), None) is None
    assert brand_font_from_theme(_font_theme(HEADING, BODY)) == {HEADING.name: HEADING.url, BODY.name: BODY.url}
    old = {"source": "brand_kit", "data": {"fonts": {"textFont": BODY.model_dump()}}}
    assert brand_font_from_theme(old) == {BODY.name: BODY.url}
