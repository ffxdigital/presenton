"""As miniaturas das capas com foto mostram a foto, não o placeholder cinza.

O template guarda a imagem substituível; só a miniatura usa a foto original.
"""

import json
from pathlib import Path

import pytest
from PIL import Image

TEMPLATES = Path(__file__).resolve().parents[4] / "templates"

# Recorte, em 960x540, dentro do espaço de foto e o mínimo de tons esperado.
# Com o placeholder: 1816 e 212. A foto do Relatório é escurecida, daí o
# limite menor.
PHOTO_AREAS = {
    "rainha-odontologia": ((600, 150, 850, 390), 10_000),
    "rainha-relatorio-redes-sociais": ((150, 0, 750, 160), 400),
}


@pytest.mark.parametrize("name", sorted(PHOTO_AREAS))
def test_thumbnail_shows_a_photo_in_the_photo_area(name):
    folder = TEMPLATES / name
    template = json.loads((folder / "template.json").read_text(encoding="utf-8"))

    box, minimum = PHOTO_AREAS[name]

    with Image.open(folder / template["thumbnail"]) as image:
        area = image.convert("RGB").crop(box)
    colors = area.getcolors(maxcolors=area.width * area.height)

    assert len(colors) > minimum
