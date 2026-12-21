"""A miniatura da Acadêmica tem nome versionado.

O servidor entrega /app_data/templates/** com cache de um ano; trocar a imagem
mantendo o nome faz quem já abriu a lista continuar vendo a antiga. O nome
`thumbnail-v3.png` (capa verde, v2 era o gráfico) força o navegador a baixar a nova.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
TEMPLATE_DIR = ROOT / "templates" / "rainha-academica"


def test_academica_thumbnail_uses_versioned_name_and_file_exists():
    data = json.loads((TEMPLATE_DIR / "template.json").read_text(encoding="utf-8"))
    assert data["thumbnail"] == "static/thumbnail-v3.png"
    assert (TEMPLATE_DIR / data["thumbnail"]).is_file()
    assert not (TEMPLATE_DIR / "static" / "thumbnail.png").exists()


def test_academica_first_layout_is_the_green_cover():
    data = json.loads((TEMPLATE_DIR / "template.json").read_text(encoding="utf-8"))
    cover = data["layouts"][0]
    assert cover["id"] == "title_or_section_divider_slide_01"
    background = next(c for c in cover["components"] if c["id"] == "background_canvas")
    assert background["elements"][0]["fill"]["color"] == "#00C971"
    content = next(c for c in cover["components"] if c["id"] == "slide_content")
    names = [e["name"] for e in content["elements"] if e["type"] == "text"]
    assert names == ["title", "heading"]
