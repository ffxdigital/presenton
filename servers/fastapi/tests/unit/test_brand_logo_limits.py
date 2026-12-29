import pytest

from services.brand_kit_service import brand_identity_prompt_block
from utils.brand_kit import (
    attach_brand_elements,
    brand_closing_slide_ui,
    brand_logo_element,
    fit_logo_box,
)


def theme(width: int, height: int, size: str = "large") -> dict:
    stored = list(fit_logo_box(width, height))
    return {
        "source": "brand_kit",
        "data": {"colors": {"primary": "#0B1F4D", "background": "#FFFFFF"}},
        "brand_slide": {"logo_size": size},
        "logo": {"mode": "element", "light": "/l.png", "size": {"light": stored}},
    }


@pytest.mark.parametrize("width,height", [(2000, 300), (800, 800), (300, 900)])
def test_logo_fica_dentro_dos_limites_sem_distorcer(width, height):
    for cover, max_height in ((True, 56), (False, 36)):
        element = brand_logo_element(theme(width, height), cover=cover)
        box = element["size"]
        assert box["height"] <= max_height
        assert box["width"] <= 320
        assert box["width"] / box["height"] == pytest.approx(width / height, rel=0.1)


def test_capa_usa_canto_superior_esquerdo_e_internos_o_inferior_direito():
    cover = attach_brand_elements({"components": []}, theme(2000, 300), 0)
    content = attach_brand_elements({"components": []}, theme(2000, 300), 1)

    assert cover["components"][0]["position"] == {"x": 32, "y": 32}
    position = content["components"][0]["position"]
    size = content["components"][0]["elements"][0]["size"]
    assert position == {"x": 1280 - 32 - size["width"], "y": 720 - 32 - size["height"]}


def test_encerramento_respeita_o_limite_da_capa():
    ui = brand_closing_slide_ui(theme(800, 800))
    logo = next(item for item in ui["elements"] if item["type"] == "image")

    assert logo["size"] == {"width": 56, "height": 56}


def test_prompt_do_kit_pede_capa_sem_circulos():
    block = brand_identity_prompt_block(theme(2000, 300))

    assert "Never add circles" in block
    assert "top-left corner of the FIRST slide" in block
