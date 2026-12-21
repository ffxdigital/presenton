"""Paridade visual das capas da Rainha com a loja.

Duas capas perderam o "Espaço Reservado para Imagem" do PPTX na conversão
(Plano de Negócios e Mídia Kit 01): sem o elemento `main_visual`, a capa nunca
recebia foto na geração. As três variantes de Gantt mostravam o slide de
título como miniatura, enquanto a loja mostra o slide do gráfico; a imagem
trocada ganhou nome versionado por causa do cache de um ano.
"""

import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]
TEMPLATES = ROOT / "templates"

COVERS_WITH_PHOTO = ["rainha-plano-negocios", "rainha-midia-kit-01"]
GANTT_TEMPLATES = [
    "rainha-cronograma-gantt",
    "rainha-cronograma-de-projeto-gantt-lilas",
    "rainha-cronograma-de-projeto-gantt-preto-e-branco",
]


def _load(name: str) -> dict:
    return json.loads((TEMPLATES / name / "template.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("name", COVERS_WITH_PHOTO)
def test_cover_has_full_bleed_replaceable_photo_behind_everything(name):
    cover = _load(name)["layouts"][0]
    content = next(c for c in cover["components"] if c["id"] == "slide_content")
    first = content["elements"][0]
    assert first["type"] == "image"
    assert first["name"] == "main_visual"
    assert first["data"] == "/static/images/replaceable_template_image.png"
    assert first["fit"] == "cover"
    assert first["position"] == {"x": 0.0, "y": 0.0}
    assert first["size"] == {"width": 1280.0, "height": 720.0}


@pytest.mark.parametrize("name", GANTT_TEMPLATES)
def test_gantt_thumbnail_is_versioned_chart_slide_image(name):
    data = _load(name)
    assert data["thumbnail"] == "static/thumbnail-v2.png"
    assert (TEMPLATES / name / data["thumbnail"]).is_file()
    assert not (TEMPLATES / name / "static" / "thumbnail.png").exists()


def test_comparativa_and_institucional_01_start_with_their_cover_slide():
    for name in ("rainha-comparativa", "rainha-institucional-01"):
        assert _load(name)["layouts"][0]["id"] == "title_or_section_divider_slide_01", name


def test_comparativa_cover_is_navy_and_teal_with_two_tone_title():
    cover = _load("rainha-comparativa")["layouts"][0]
    background = next(c for c in cover["components"] if c["id"] == "background_canvas")
    fills = {e["fill"]["color"] for e in background["elements"]}
    assert {"#002F51", "#00B0A5"} <= fills
    content = next(c for c in cover["components"] if c["id"] == "slide_content")
    titles = [e for e in content["elements"] if e["type"] == "text"]
    assert [t["name"] for t in titles] == ["title", "heading"]
    assert all({r["font"]["color"] for r in t["runs"]} == {"#00B0A5", "#002F51"} for t in titles)


def test_institucional_01_cover_has_photo_overlay_and_centered_logo():
    cover = _load("rainha-institucional-01")["layouts"][0]
    content = next(c for c in cover["components"] if c["id"] == "slide_content")
    elements = content["elements"]
    assert elements[0]["name"] == "main_visual"
    assert elements[1]["fill"] == {"color": "#FFFFFF", "opacity": 0.7}
    logo = next(e for e in elements if e.get("name") == "logo")
    assert logo["position"] == {"x": 412.8, "y": 301.4}
    assert not any(e["type"] == "text" for e in elements)


def test_gantt_preto_e_branco_cover_has_photo_panel_on_the_right():
    cover = _load("rainha-cronograma-de-projeto-gantt-preto-e-branco")["layouts"][0]
    content = next(c for c in cover["components"] if c["id"] == "slide_content")
    first = content["elements"][0]
    assert first["name"] == "main_visual"
    assert first["position"] == {"x": 691.2, "y": 0.0}
    assert first["size"] == {"width": 588.8, "height": 720.0}


def test_comparativa_thumbnail_is_versioned_cover_image():
    data = _load("rainha-comparativa")
    assert data["thumbnail"] == "static/thumbnail-v2.png"
    assert (TEMPLATES / "rainha-comparativa" / data["thumbnail"]).is_file()
    assert not (TEMPLATES / "rainha-comparativa" / "static" / "thumbnail.png").exists()


def _cover_content(name):
    cover = _load(name)["layouts"][0]
    return next(c for c in cover["components"] if c["id"] == "slide_content")["elements"]


def test_midia_kit_02_cover_band_is_a_pink_to_salmon_gradient():
    strips = [
        e for e in _cover_content("rainha-midia-kit-02")
        if e["type"] == "vector" and e.get("fill") and e["fill"]["color"] not in ("#FF68A0",)
        and e["fill"]["color"].startswith("#FF") and len(e["points"]) >= 3
    ]
    colors = [e["fill"]["color"] for e in strips]
    assert len(set(colors)) >= 12
    assert colors[0] == "#FF6AA0" and colors[-1] == "#FFB7A3"
    assert "#FFB9A3" not in colors[:20]


def test_institucional_02_cover_has_white_mosaic_gaps_over_the_photo():
    elements = _cover_content("rainha-institucional-02")
    assert elements[0]["name"] == "main_visual"
    gaps = [e for e in elements[1:] if e["type"] == "vector" and e["fill"]["color"] == "#FFFFFF"]
    assert len(gaps) == 8
    assert elements[-1].get("name") == "icon"


def test_midia_kit_02_and_institucional_02_thumbnails_are_versioned():
    for name in ("rainha-midia-kit-02", "rainha-institucional-02"):
        data = _load(name)
        assert data["thumbnail"] == "static/thumbnail-v2.png", name
        assert (TEMPLATES / name / data["thumbnail"]).is_file()
        assert not (TEMPLATES / name / "static" / "thumbnail.png").exists()
