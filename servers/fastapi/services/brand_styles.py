"""Estilos da Rainha: kits de marca prontos para quem não tem identidade visual.

Catálogo estático em `templates/assets/brand_styles.json`, separado do Kit de Marca do
usuário. Um estilo vira uma `BrandKitApplication` só em memória (mesmo caminho do kit:
paleta, fontes, bloco de identidade no prompt e tema do PPTX) e não grava nada no kit
da conta. Vale nos dois modos (no Padrão, junto com o template de origem) e fica atrás de `PRESENTON_BRAND_KIT=1`.
Estilos não têm logo; o nome vai como texto, como já prevê a regra do kit.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Optional

from services.brand_kit_service import BrandKitApplication, brand_font_map_from_fonts
from utils.brand_kit import (
    BrandColors,
    BrandFont,
    brand_theme_payload,
    build_brand_theme,
)

CATALOG_PATH = Path(__file__).resolve().parents[1] / "templates" / "assets" / "brand_styles.json"
_STYLE_ID = re.compile(r"^[a-z0-9-]{1,64}$")


@lru_cache(maxsize=1)
def _catalog() -> dict[str, dict[str, Any]]:
    data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    return {item["id"]: item for item in data.get("estilos", []) if _STYLE_ID.match(item.get("id", ""))}


def _font(spec: dict[str, Any], catalog: dict[str, tuple[str, str]]) -> BrandFont:
    """Fonte do estilo com a URL do arquivo local do catálogo; sem arquivo, só o nome."""
    name = str(spec["family"])
    entry = catalog.get(name.casefold())
    return BrandFont(name=name, url=entry[1] if entry else "")


def _template_id(directory: Optional[str]) -> Optional[str]:
    """Id (UUID) do template empacotado cujo diretório é `origem_template`."""
    from templates.default_templates import resolve_default_template_id

    return resolve_default_template_id(directory) if directory else None


def list_brand_styles() -> list[dict[str, Any]]:
    """Resumo público de cada estilo para o seletor (nome, tom, usos, cores e fontes)."""
    summaries = []
    for item in _catalog().values():
        kit = item["brand_kit"]
        colors = kit["colors"]
        summaries.append({
            "id": item["id"],
            "name": item["nome"],
            "tone": item.get("tom"),
            "use_for": item.get("usar_para", []),
            "colors": [colors["primary"], colors["background"], colors["card"], colors["text"]],
            # Template do modo Padrão que combina com o estilo (roteamento interno).
            "template_id": _template_id(item.get("origem_template")),
            "heading_font": kit["heading_font"]["family"],
            "body_font": kit["body_font"]["family"],
        })
    return summaries


def brand_style_application(style_id: Optional[str]) -> Optional[BrandKitApplication]:
    """Aplicação do estilo (tema, fontes e voz) ou None se o id não existe."""
    if not isinstance(style_id, str):
        return None
    item = _catalog().get(style_id)
    if item is None:
        return None
    from templates.pptx_font_utils import get_static_font_catalog

    kit = item["brand_kit"]
    catalog = get_static_font_catalog()
    heading = _font(kit["heading_font"], catalog)
    body = _font(kit["body_font"], catalog)
    colors = kit["colors"]
    theme, _warnings = build_brand_theme(
        BrandColors(
            primary=colors["primary"], background=colors["background"], text=colors["text"],
            card=colors["card"], stroke=colors["stroke"], graph=list(colors.get("chart", [])),
        ),
        body,
    )
    return BrandKitApplication(
        theme=brand_theme_payload(theme, kit["name"], heading_font=heading, body_font=body),
        font=brand_font_map_from_fonts(heading, body),
        voice=kit.get("voice") or None,
        guidelines=None,
    )
