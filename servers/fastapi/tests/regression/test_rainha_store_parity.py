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
