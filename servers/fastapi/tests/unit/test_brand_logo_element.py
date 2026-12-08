import copy
from io import BytesIO

import pytest
from PIL import Image

from api.v1.ppt.endpoints.presentation import _apply_template_content_to_ui
from utils.brand_kit import (
    BRAND_LOGO_ELEMENT_NAME,
    BrandColors,
    attach_brand_logo,
    brand_logo_element,
    brand_theme_payload,
    build_brand_theme,
    fit_logo_box,
    pick_logo_variant,
    read_logo_size,
)
from utils.process_slides import image_target_sizes_from_template


def _theme(light="/app_data/l.png", dark=None, background="#FFFFFF", sizes=None):
    colors = BrandColors(primary="#112233", background=background)
    theme, _ = build_brand_theme(colors)
    payload = brand_theme_payload(
        theme,
        "Acme",
        light,
        dark,
        (sizes or {}).get("light"),
        (sizes or {}).get("dark"),
    )
    return payload


# --- tamanho e escolha da variante ---------------------------------------------


@pytest.mark.parametrize(
    "size,expected",
    [
        ((480, 140), (180, 52)),  # largura limita
        ((100, 100), (56, 56)),  # altura limita
        ((90, 28), (90, 28)),  # pequeno: não amplia
        ((0, 0), (180, 56)),  # inválido: caixa padrão
    ],
)
def test_fit_logo_box_keeps_aspect_and_never_upscales(size, expected):
    assert fit_logo_box(*size) == expected


def test_read_logo_size_png_and_svg_and_missing(tmp_path):
    png = tmp_path / "l.png"
    buffer = BytesIO()
    Image.new("RGBA", (480, 140)).save(buffer, "PNG")
    png.write_bytes(buffer.getvalue())
    assert read_logo_size(str(png)) == (180, 52)

    svg = tmp_path / "l.svg"
    svg.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"/>')
    assert read_logo_size(str(svg)) == (112, 56)
    svg.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="90px" height="28"/>')
    assert read_logo_size(str(svg)) == (90, 28)

    assert read_logo_size(str(tmp_path / "nao-existe.png")) is None
    (tmp_path / "ruim.png").write_bytes(b"nao e imagem")
    assert read_logo_size(str(tmp_path / "ruim.png")) is None


def test_pick_logo_variant_by_background_with_fallback():
    assert pick_logo_variant("#FFFFFF", "l", "d") == "light"
    assert pick_logo_variant("#101010", "l", "d") == "dark"
    assert pick_logo_variant("#101010", "l", None) == "light"
    assert pick_logo_variant("#FFFFFF", None, "d") == "dark"
    assert pick_logo_variant("#FFFFFF", None, None) is None
    assert pick_logo_variant("lixo", "l", "d") == "light"


# --- elemento do slide ---------------------------------------------------------


def test_logo_element_is_a_decorative_bottom_right_image():
    element = brand_logo_element(_theme(sizes={"light": (180, 52)}))
    assert element["type"] == "image"
    assert element["name"] == BRAND_LOGO_ELEMENT_NAME
    assert element["data"] == "/app_data/l.png"
    assert element["decorative"] is True  # o conteúdo gerado nunca o sobrescreve
    assert element["fit"] == "contain"
    assert element["size"] == {"width": 180, "height": 52}
    # a 32 px das bordas direita e inferior de um slide 1280x720
    assert element["position"] == {"x": 1280 - 32 - 180, "y": 720 - 32 - 52}


def test_logo_element_uses_default_box_without_known_size():
    element = brand_logo_element(_theme())
    assert element["size"] == {"width": 180, "height": 56}


def test_logo_element_picks_dark_logo_on_dark_background():
    element = brand_logo_element(_theme(light="/l.png", dark="/d.png", background="#101010"))
    assert element["data"] == "/d.png"


@pytest.mark.parametrize(
    "theme",
    [
        None,
        "x",
        {},
        _theme(light=None, dark=None),  # kit sem logo
        {**_theme(), "source": "template"},  # só tema do kit
        {**_theme(), "logo": {"light": "/l.png", "dark": None}},  # sem mode=element
    ],
)
def test_no_logo_element_without_a_brand_kit_element_logo(theme):
    assert brand_logo_element(theme) is None


def test_attach_adds_a_component_once_and_keeps_the_rest():
    theme = _theme()
    ui = {"components": [{"id": "c"}], "elements": [{"type": "rectangle", "name": "bg"}]}
    once = attach_brand_logo(ui, theme)
    # como componente (o editor ignora elementos da raiz quando há components)
    assert [c["id"] for c in once["components"]] == ["c", "brand_logo"]
    logo = once["components"][-1]
    assert logo["position"] == {"x": 1280 - 32 - 180, "y": 720 - 32 - 56}
    assert logo["elements"][0]["position"] == {"x": 0, "y": 0}
    assert logo["elements"][0]["name"] == BRAND_LOGO_ELEMENT_NAME
    assert once["elements"] == [{"type": "rectangle", "name": "bg"}]
    assert ui["components"] == [{"id": "c"}]  # entrada intacta
    assert attach_brand_logo(once, theme) == once  # idempotente: sem duplicar
    assert attach_brand_logo({}, theme)["components"][0]["id"] == "brand_logo"


def test_attach_is_a_noop_without_logo_or_ui():
    ui = {"components": []}
    assert attach_brand_logo(ui, None) is ui
    assert attach_brand_logo(ui, _theme(light=None)) is ui
    assert attach_brand_logo(None, _theme()) is None


# --- interação com o resto da geração ------------------------------------------


def test_content_hydration_keeps_the_logo_element_untouched():
    theme = _theme()
    ui = attach_brand_logo(
        {
            "components": [
                {
                    "id": "capa",
                    "position": {"x": 0, "y": 0},
                    "elements": [
                        {"type": "text", "name": "title", "data": "x"},
                        {"type": "image", "name": "hero", "decorative": False, "data": ""},
                    ],
                }
            ]
        },
        theme,
    )
    logo_before = copy.deepcopy(ui["components"][-1])
    content = {"capa": {"title": "Olá", "hero": {"image_url": "/app_data/hero.png"}}}
    hydrated = _apply_template_content_to_ui(ui, content)
    assert hydrated["components"][-1] == logo_before
    # e reaplicar o conteúdo muitas vezes (o /stream faz isso) não duplica nem muda
    again = _apply_template_content_to_ui(hydrated, content)
    assert [c["id"] for c in again["components"]] == ["capa", "brand_logo"]
    assert again["components"][-1] == logo_before


def test_logo_element_does_not_become_an_image_slot():
    theme = _theme()
    ui = attach_brand_logo(
        {
            "components": [
                {
                    "id": "capa",
                    "elements": [
                        {"type": "image", "name": "hero", "decorative": False,
                         "size": {"width": 400, "height": 300}, "data": ""}
                    ],
                }
            ]
        },
        theme,
    )
    content = {"capa": {"hero": {"image_prompt": "uma foto", "image_url": "/p.png"}}}
    sizes = image_target_sizes_from_template(ui, content, _apply_template_content_to_ui)
    # só a imagem de conteúdo vira slot; o logo (180x56) fica de fora
    assert sizes == {(("key", "capa"), ("key", "hero")): (400.0, 300.0)}
    without_logo = image_target_sizes_from_template(
        {"components": ui["components"]}, content, _apply_template_content_to_ui
    )
    assert sizes == without_logo
