"""Quais fontes do PPTX exportado o PowerPoint vai precisar que o usuário tenha instaladas.

O arquivo só carrega a fonte se ela foi embutida (`PRESENTON_EMBED_FONTS=1`, só para fontes do
catálogo). Sem isso, numa máquina sem a fonte o PowerPoint troca por outra e o layout muda.
Este relatório lista cada fonte usada nos slides, se ela está embutida e, para as do
catálogo (todas do Google Fonts), o link para instalar. Fontes de sistema comuns ficam fora.
"""
from __future__ import annotations

import io
import re
import zipfile
from typing import Any
from urllib.parse import quote_plus

from templates.pptx_font_utils import get_static_font_catalog, normalize_font_family_name
from utils.font_embed import used_variants

# Presentes em qualquer Windows ou Mac com o Office; não precisam de aviso.
SYSTEM_FONTS = frozenset(
    name.casefold()
    for name in (
        "Arial", "Calibri", "Calibri Light", "Cambria", "Candara", "Consolas", "Courier New",
        "Georgia", "Helvetica", "Helvetica Neue", "Segoe UI", "Tahoma", "Times New Roman",
        "Trebuchet MS", "Verdana", "Aptos", "Aptos Display", "Arial Black", "Impact",
    )
)
_EMBEDDED = re.compile(r"<p:embeddedFont\b.*?<p:font\b[^>]*\btypeface=\"([^\"]+)\"", re.S)


def _embedded_families(pptx_bytes: bytes) -> set[str]:
    with zipfile.ZipFile(io.BytesIO(pptx_bytes)) as package:
        try:
            xml = package.read("ppt/presentation.xml").decode("utf-8", "replace")
        except KeyError:
            return set()
    return {match.casefold() for match in _EMBEDDED.findall(xml)}


def font_report(pptx_bytes: bytes) -> list[dict[str, Any]]:
    """Uma entrada por fonte usada: {family, embedded, install_url}. Ordenada por nome."""
    used = used_variants(pptx_bytes)
    embedded = _embedded_families(pptx_bytes)
    catalog = get_static_font_catalog()
    report: list[dict[str, Any]] = []
    for typeface in sorted(used, key=str.casefold):
        if typeface.casefold() in SYSTEM_FONTS:
            continue
        entry = catalog.get(normalize_font_family_name(typeface).casefold())
        family = entry[0] if entry else typeface
        report.append(
            {
                "family": family,
                "embedded": typeface.casefold() in embedded or family.casefold() in embedded,
                "install_url": f"https://fonts.google.com/specimen/{quote_plus(family)}" if entry else None,
            }
        )
    return report
