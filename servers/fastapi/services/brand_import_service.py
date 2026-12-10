"""Importa uma sugestão de Kit de Marca a partir do endereço de um site.

Busca a página e até três folhas de estilo com ``utils.safe_fetch`` (proteção
contra SSRF), extrai nome, cores e fontes com ``utils.brand_import`` e tenta
os candidatos a logo, validando a imagem como no envio manual. Nada é salvo:
a tela /marca aplica a sugestão no formulário e o cliente decide.
"""

from __future__ import annotations

import asyncio
import base64
from io import BytesIO
from typing import Any, Optional

import httpx

from utils.brand_import import (
    _COLOR_RE,
    logo_candidates,
    parse_page,
    suggest_colors,
    suggest_fonts,
    suggest_name,
    to_hex,
)
from utils.brand_kit import (
    MAX_RASTER_LOGO_BYTES,
    MAX_SVG_LOGO_BYTES,
    LogoValidationError,
    detect_logo_format,
    sanitize_svg,
    validate_raster_logo,
)
from utils.safe_fetch import FetchError, Resolver, UnsafeUrlError, safe_fetch

MAX_PAGE_BYTES = 2 * 1024 * 1024
MAX_STYLESHEET_BYTES = 768 * 1024
IMPORT_TIMEOUT_SECONDS = 25.0
_LIGHT_LOGO_LUMINANCE = 0.6


def _luminance(red: float, green: float, blue: float) -> float:
    return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255


def logo_variant(content: bytes, kind: str) -> str:
    """``dark`` para logo claro (vai em fundo escuro); ``light`` no resto."""
    values: list[float] = []
    if kind == "svg":
        text = content.decode("utf-8", errors="ignore")
        for raw in _COLOR_RE.findall(text):
            color = to_hex(raw)
            if color:
                values.append(_luminance(*(int(color[i : i + 2], 16) for i in (1, 3, 5))))
    else:
        from PIL import Image

        with Image.open(BytesIO(content)) as image:
            image = image.convert("RGBA")
            image.thumbnail((64, 64))
            raw = image.tobytes()
            values = [
                _luminance(raw[i], raw[i + 1], raw[i + 2])
                for i in range(0, len(raw), 4)
                if raw[i + 3] > 128
            ]
    if not values:
        return "light"
    return "dark" if sum(values) / len(values) > _LIGHT_LOGO_LUMINANCE else "light"


def validated_logo(content: bytes) -> Optional[tuple[str, bytes]]:
    """``(formato, bytes)`` aceitos pelo envio de logo, ou None."""
    try:
        kind = detect_logo_format(content)
        if kind == "svg":
            if len(content) > MAX_SVG_LOGO_BYTES:
                return None
            return kind, sanitize_svg(content)
        validate_raster_logo(content, kind)
        return kind, content
    except LogoValidationError:
        return None


async def _optional_fetch(url: str, **kwargs: Any):
    try:
        return await safe_fetch(url, **kwargs)
    except (FetchError, UnsafeUrlError):
        return None


async def import_brand_from_url(
    url: str,
    *,
    resolver: Optional[Resolver] = None,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> dict[str, Any]:
    """Sugestão de kit; levanta ``UnsafeUrlError``/``FetchError`` se a página falhar."""
    fetch = {"resolver": resolver, "transport": transport}
    page_result = await safe_fetch(
        url, max_bytes=MAX_PAGE_BYTES, accept=("text/html", "application/xhtml"), **fetch
    )
    page = parse_page(page_result.body.decode("utf-8", errors="replace"), page_result.url)

    sheets = await asyncio.gather(
        *(
            _optional_fetch(sheet, max_bytes=MAX_STYLESHEET_BYTES, accept=("text/css",), timeout=6.0, **fetch)
            for sheet in page.stylesheets
        )
    )
    css_texts = [sheet.body.decode("utf-8", errors="replace") for sheet in sheets if sheet]

    colors = suggest_colors(page, css_texts)
    fonts = suggest_fonts(page, css_texts)

    logo: Optional[dict[str, str]] = None
    for candidate in logo_candidates(page):
        fetched = await _optional_fetch(
            candidate, max_bytes=MAX_RASTER_LOGO_BYTES, accept=("image/",), timeout=6.0, **fetch
        )
        valid = validated_logo(fetched.body) if fetched else None
        if valid:
            kind, content = valid
            logo = {
                "format": kind,
                "data_base64": base64.b64encode(content).decode("ascii"),
                "variant": logo_variant(content, kind),
                "source_url": fetched.url,
            }
            break

    return {
        "source_url": page_result.url,
        "name": suggest_name(page, page_result.url),
        "colors": colors,
        "heading_font": fonts["heading"],
        "body_font": fonts["body"],
        "unmatched_fonts": fonts["unmatched"],
        "logo": logo,
        "stylesheets_read": len(css_texts),
    }
