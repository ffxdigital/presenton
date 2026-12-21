"""Regressão: ícones dos templates "signal" e "landmark" quebrados no preview.

Em 2026-12-18, a validação de /templates mostrou 5 ícones SVG da linha do
tempo do "signal" sem carregar. Eles apontavam para o S3 público do Presenton
e o /api/update-svg só lê SVG de /static/icons (responde 400 para URL externa).
Os SVGs agora vivem em servers/fastapi/static/icons/templates/<template>.
O "landmark" tinha o mesmo defeito latente (10 usos do Freeform_41).
"""

import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]
TEMPLATES = ["signal", "landmark", "pulse"]
FASTAPI_ROOT = ROOT / "servers" / "fastapi"


def _icon_urls(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "icon" and isinstance(value, str):
                yield value
            elif key == "icon" and isinstance(value, dict) and isinstance(value.get("url"), str):
                yield value["url"]
            else:
                yield from _icon_urls(value)
    elif isinstance(node, list):
        for item in node:
            yield from _icon_urls(item)


def _load(name):
    path = ROOT / "templates" / name / "template.json"
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.mark.parametrize("name", TEMPLATES)
def test_template_icons_are_local_static_icons(name):
    urls = list(_icon_urls(_load(name)))
    assert urls, f"o template {name} deveria ter ícones"
    external = [u for u in urls if not u.startswith("/static/icons/")]
    assert external == []


@pytest.mark.parametrize("name", TEMPLATES)
def test_template_icon_files_exist_and_are_plain_svg(name):
    urls = set(_icon_urls(_load(name)))
    for url in urls:
        file = FASTAPI_ROOT / url.lstrip("/")
        assert file.is_file(), f"SVG ausente: {url}"
        svg = file.read_text(encoding="utf-8").lower()
        assert "<svg" in svg
        assert "<script" not in svg
