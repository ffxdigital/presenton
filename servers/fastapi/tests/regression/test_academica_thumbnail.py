"""A miniatura da Acadêmica tem nome versionado.

O servidor entrega /app_data/templates/** com cache de um ano; trocar a imagem
mantendo o nome faz quem já abriu a lista continuar vendo a antiga. O nome
`thumbnail-v2.png` força o navegador a baixar a nova.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
TEMPLATE_DIR = ROOT / "templates" / "rainha-academica"


def test_academica_thumbnail_uses_versioned_name_and_file_exists():
    data = json.loads((TEMPLATE_DIR / "template.json").read_text(encoding="utf-8"))
    assert data["thumbnail"] == "static/thumbnail-v2.png"
    assert (TEMPLATE_DIR / data["thumbnail"]).is_file()
    assert not (TEMPLATE_DIR / "static" / "thumbnail.png").exists()
