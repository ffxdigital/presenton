"""Importa uma sugestão de Kit de Marca a partir do endereço de um site.

Busca a página e até três folhas de estilo com ``utils.safe_fetch`` (proteção
contra SSRF), extrai nome, cores e fontes com ``utils.brand_import`` e tenta
os candidatos a logo, validando a imagem como no envio manual. Nada é salvo:
a tela /marca aplica a sugestão no formulário e o cliente decide.
"""

from __future__ import annotations

import asyncio
import base64
import re
from io import BytesIO
from typing import Any, Optional

import httpx

from utils.brand_import import (
    summarize_page,
    _COLOR_RE,
    logo_candidates,
    parse_page,
    closest_catalog_font,
    complete_colors,
    footer_suggestion,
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

    found = suggest_colors(page, css_texts)
    fonts = suggest_fonts(page, css_texts)
    colors = complete_colors(found) if found.get("primary") else {}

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

    name = suggest_name(page, page_result.url)
    footer = footer_suggestion(page, page_result.url)
    return {
        "source_url": page_result.url,
        "name": name,
        "site_summary": summarize_page(page, name),
        "colors": colors,
        "graph": colors.pop("graph", []) if colors else [],
        "accents": list(found.get("accents") or []),
        "heading_font": fonts["heading"],
        "body_font": fonts["body"],
        "unmatched_fonts": fonts["unmatched"],
        "font_substitutions": fonts["substitutions"],
        "logo": logo,
        "footer_text": footer["footer"],
        "closing_contact": footer["contact"],
        "stylesheets_read": len(css_texts),
    }


# --- apresentação (PPTX) -------------------------------------------------------

MAX_PPTX_BYTES = 40 * 1024 * 1024
_MAX_XML_BYTES = 4 * 1024 * 1024
_A_NS = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_REL_NS = "{http://schemas.openxmlformats.org/package/2006/relationships}"
_IMAGE_TYPES = ("png", "jpg", "jpeg", "svg")


class PptxImportError(ValueError):
    """Arquivo que não é uma apresentação PPTX legível."""


def _xml(archive: Any, name: str) -> Any:
    from lxml import etree

    try:
        info = archive.getinfo(name)
    except KeyError:
        return None
    if info.file_size > _MAX_XML_BYTES:
        return None
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)
    try:
        return etree.fromstring(archive.read(name), parser)
    except etree.XMLSyntaxError:
        return None


def _scheme_color(scheme: Any, slot: str) -> Optional[str]:
    node = scheme.find(f"{_A_NS}{slot}") if scheme is not None else None
    if node is None or not len(node):
        return None
    child = node[0]
    raw = child.get("val") if child.tag == f"{_A_NS}srgbClr" else child.get("lastClr")
    return to_hex(f"#{raw}") if raw and len(raw) == 6 else None


def _theme_part(archive: Any) -> Any:
    """Tema usado pelo slide mestre (o primeiro, se não achar a relação)."""
    names = sorted(n for n in archive.namelist() if n.startswith("ppt/theme/theme") and n.endswith(".xml"))
    rels = _xml(archive, "ppt/slideMasters/_rels/slideMaster1.xml.rels")
    if rels is not None:
        for rel in rels.findall(f"{_REL_NS}Relationship"):
            if str(rel.get("Type", "")).endswith("/theme"):
                target = "ppt/theme/" + str(rel.get("Target", "")).rsplit("/", 1)[-1]
                if target in names:
                    return _xml(archive, target)
    return _xml(archive, names[0]) if names else None


def _master_logo(archive: Any) -> Optional[dict[str, str]]:
    """Primeira imagem utilizável do slide mestre ou dos layouts (logo da empresa)."""
    # Mestre, layouts e, por último, a capa (slide 1): o logo às vezes só está nela.
    sources = (
        ["ppt/slideMasters/_rels/slideMaster1.xml.rels"]
        + sorted(n for n in archive.namelist() if n.startswith("ppt/slideLayouts/_rels/") and n.endswith(".rels"))[:6]
        + ["ppt/slides/_rels/slide1.xml.rels"]
    )
    seen: set[str] = set()
    for source in sources:
        rels = _xml(archive, source)
        if rels is None:
            continue
        for rel in rels.findall(f"{_REL_NS}Relationship"):
            if not str(rel.get("Type", "")).endswith("/image"):
                continue
            target = "ppt/media/" + str(rel.get("Target", "")).rsplit("/", 1)[-1]
            if target in seen or target.rsplit(".", 1)[-1].lower() not in _IMAGE_TYPES:
                continue
            seen.add(target)
            try:
                info = archive.getinfo(target)
            except KeyError:
                continue
            if info.file_size > max(MAX_RASTER_LOGO_BYTES, MAX_SVG_LOGO_BYTES):
                continue
            valid = validated_logo(archive.read(target))
            if valid:
                kind, content = valid
                return {
                    "format": kind,
                    "data_base64": base64.b64encode(content).decode("ascii"),
                    "variant": logo_variant(content, kind),
                    "source_url": target,
                }
    return None


# Temas padrão do Office: a cor de destaque 1 não diz nada sobre a marca (IA-1C, C1).
OFFICE_DEFAULT_ACCENT1 = frozenset({"#4472C4", "#5B9BD5", "#156082", "#4F81BD", "#0F6FC6"})
_MAX_SLIDES_SCANNED = 40
_SRGB_RE = re.compile(rb'<a:srgbClr\s+val="([0-9A-Fa-f]{6})"')


def slide_colors(archive: Any) -> list[str]:
    """Cores de marca mais usadas nas formas e nos textos dos slides, da mais à menos usada.

    Ignora branco, preto e cinzas (``is_brand_like``); serve de base quando o tema da
    apresentação é o padrão do Office.
    """
    from collections import Counter

    from utils.brand_import import is_brand_like

    counts: Counter[str] = Counter()
    names = sorted(
        (n for n in archive.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)),
        key=lambda n: int(re.findall(r"\d+", n)[-1]),
    )[:_MAX_SLIDES_SCANNED]
    for name in names:
        try:
            if archive.getinfo(name).file_size > _MAX_XML_BYTES:
                continue
            raw = archive.read(name)
        except KeyError:
            continue
        for match in _SRGB_RE.findall(raw):
            color = to_hex("#" + match.decode("ascii"))
            if color and is_brand_like(color):
                counts[color] += 1
    return [color for color, _n in counts.most_common()]


def import_brand_from_pptx(content: bytes, filename: str = "") -> dict[str, Any]:
    """Sugestão de kit a partir do tema de uma apresentação. Não grava nada.

    Lê só o tema (cores e fontes) e o logo do slide mestre; não copia layouts.
    Levanta ``PptxImportError`` se o arquivo não for um PPTX.
    """
    import zipfile

    from utils.brand_import import closest_catalog_font, match_catalog_font

    if len(content) > MAX_PPTX_BYTES:
        raise PptxImportError("O arquivo é grande demais.")
    try:
        archive = zipfile.ZipFile(BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise PptxImportError("O arquivo não é uma apresentação PPTX.") from exc
    with archive:
        if "ppt/presentation.xml" not in archive.namelist():
            raise PptxImportError("O arquivo não é uma apresentação PPTX.")
        theme = _theme_part(archive)
        scheme = theme.find(f".//{_A_NS}clrScheme") if theme is not None else None
        accents = [c for c in (_scheme_color(scheme, f"accent{i}") for i in range(1, 7)) if c]
        found: dict[str, Any] = {}
        if accents and accents[0] in OFFICE_DEFAULT_ACCENT1:
            # Tema padrão do Office: vale o que os slides realmente usam; sem cor de marca ali,
            # a apresentação não opina sobre as cores (o site, se houver, decide).
            used = slide_colors(archive)
            accents = used[:6]
            scheme_is_brand = bool(used)
        else:
            scheme_is_brand = bool(accents)
        if accents:
            found["primary"] = accents[0]
            found["accents"] = accents[1:]
        if not scheme_is_brand:
            found = {}
        for key, slot in (("background", "lt1"), ("text", "dk1")):
            value = _scheme_color(scheme, slot)
            if value and scheme_is_brand:
                found[key] = value
        # dk2/lt2 viram cartão e borda quando existirem
        card_color = _scheme_color(scheme, "lt2")
        if card_color and scheme_is_brand and card_color != found.get("background"):
            found["card"] = card_color
        colors: dict[str, Any] = complete_colors(found) if found.get("primary") else {}

        families: dict[str, Optional[str]] = {}
        font_scheme = theme.find(f".//{_A_NS}fontScheme") if theme is not None else None
        for role, tag in (("heading", "majorFont"), ("body", "minorFont")):
            latin = font_scheme.find(f"{_A_NS}{tag}/{_A_NS}latin") if font_scheme is not None else None
            families[role] = (latin.get("typeface") or "").strip() if latin is not None else None
        substitutions: list[dict[str, str]] = []

        def resolve(family: Optional[str]) -> Optional[dict[str, str]]:
            if not family or family.startswith("+"):
                return None
            exact = match_catalog_font(family)
            if exact:
                return exact
            similar = closest_catalog_font(family)
            if similar:
                substitutions.append({"detected": family, "used": similar["name"]})
            return similar

        heading = resolve(families["heading"])
        body = resolve(families["body"])
        if heading and body and heading["name"] == body["name"]:
            heading = None
        unmatched = sorted(
            {f for f in families.values() if f and not f.startswith("+") and not match_catalog_font(f)}
        )

        core = _xml(archive, "docProps/core.xml")
        title = None
        if core is not None:
            node = core.find("{http://purl.org/dc/elements/1.1/}title")
            title = (node.text or "").strip() if node is not None else None
        stem = filename.rsplit("/", 1)[-1].rsplit(".", 1)[0].strip()
        name = (title or stem or None)
        return {
            "source_url": filename or "apresentação.pptx",
            "name": name[:80] if name else None,
            "colors": colors,
            "graph": colors.pop("graph", []) if colors else [],
            "accents": list(found.get("accents") or []),
            "heading_font": heading,
            "body_font": body,
            "unmatched_fonts": unmatched,
            "font_substitutions": substitutions,
            "logo": _master_logo(archive),
            "stylesheets_read": 0,
        }
