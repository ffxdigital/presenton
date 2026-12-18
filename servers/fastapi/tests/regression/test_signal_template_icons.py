"""Regressão: ícones do template "signal" quebrados no preview.

Em 2026-12-18, a validação de /templates mostrou 5 ícones SVG da linha do
tempo do "signal" sem carregar. Eles apontavam para o S3 público do Presenton
e o /api/update-svg só lê SVG de /static/icons (responde 400 para URL externa).
Os SVGs agora vivem em servers/fastapi/static/icons/templates/signal.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
TEMPLATE = ROOT / "templates" / "signal" / "template.json"
FASTAPI_ROOT = ROOT / "servers" / "fastapi"


def _icon_urls(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "icon" and isinstance(value, str):
                yield value
            else:
                yield from _icon_urls(value)
    elif isinstance(node, list):
        for item in node:
            yield from _icon_urls(item)


def test_signal_icons_are_local_static_icons():
    urls = list(_icon_urls(json.loads(TEMPLATE.read_text(encoding="utf-8"))))
    assert urls, "o template signal deveria ter ícones"
    external = [u for u in urls if not u.startswith("/static/icons/")]
    assert external == []


def test_signal_icon_files_exist_and_are_plain_svg():
    urls = set(_icon_urls(json.loads(TEMPLATE.read_text(encoding="utf-8"))))
    for url in urls:
        file = FASTAPI_ROOT / url.lstrip("/")
        assert file.is_file(), f"SVG ausente: {url}"
        svg = file.read_text(encoding="utf-8").lower()
        assert "<svg" in svg
        assert "<script" not in svg
