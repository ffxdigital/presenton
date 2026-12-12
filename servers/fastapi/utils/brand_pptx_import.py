"""Sugestão de Kit de Marca a partir de uma apresentação PowerPoint (.pptx).

Lê o arquivo em memória, sem gravar nada e sem executar nada dele: só as partes
XML que interessam (apresentação, slide mestre, tema, layouts e slides) e as
imagens candidatas a logo. O resultado é sugestão: o cliente revisa e salva na
tela /marca, como na importação de um site.

O que sai daqui:

- cores: as que a apresentação realmente usa (cores fixas e cores do tema
  referenciadas nos slides), com o tema como desempate; um tema padrão do
  Office não conta como marca;
- fontes: título e corpo do tema (ou, quando o tema é o padrão do Office, as
  fontes aplicadas à mão nos textos), casadas com o catálogo do app;
- logo: a imagem pequena que se repete no slide mestre, nos layouts ou nos
  slides;
- nome: a empresa gravada nas propriedades do arquivo;
- texto dos slides, para a IA sugerir tom de voz e diretrizes
  (``services/brand_pptx_import_service.py``).
"""

from __future__ import annotations

import posixpath
import re
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from io import BytesIO
from typing import Optional

from lxml import etree

from utils.brand_import import is_brand_like, match_catalog_font
from utils.brand_kit import MAX_NAME_LENGTH, MAX_RASTER_LOGO_BYTES, MAX_SVG_LOGO_BYTES

MAX_PPTX_BYTES = 50 * 1024 * 1024
# Teto por parte XML (descompactada): protege contra zip bomb.
MAX_XML_PART_BYTES = 8 * 1024 * 1024
MAX_SLIDES_SCANNED = 80
MAX_LAYOUTS_SCANNED = 60
MAX_TEXT_CHARS = 12_000
MAX_GRAPH_SUGGESTIONS = 6
# Logo ocupa pouco do slide; foto de fundo ou ilustração grande não é logo.
MAX_LOGO_AREA_RATIO = 0.12
MAX_LOGO_WIDTH_RATIO = 0.5

NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
    "asvg": "http://schemas.microsoft.com/office/drawing/2016/SVG/main",
    "ep": "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties",
}
_R_EMBED = f"{{{NS['r']}}}embed"
_R_ID = f"{{{NS['r']}}}id"

# Acentos dos temas padrão do Office e do Google Slides: não são cor de marca.
DEFAULT_THEME_ACCENTS = {
    "#4472C4",  # Office 2013-2022
    "#156082",  # Office 2023+
    "#4F81BD",  # Office 2007-2010
    "#5B9BD5",  # Office 2013 (variante)
    "#4285F4",  # Google Slides "Simple Light"
}
DEFAULT_THEME_FONTS = {
    "calibri",
    "calibri light",
    "aptos",
    "aptos display",
    "aptos narrow",
    "arial",
    "times new roman",
    "cambria",
}
_THEME_SLOTS = ("dk1", "lt1", "dk2", "lt2", *(f"accent{i}" for i in range(1, 7)), "hlink", "folHlink")
_DEFAULT_CLR_MAP = {"bg1": "lt1", "tx1": "dk1", "bg2": "lt2", "tx2": "dk2"}
_HEX6 = re.compile(r"^[0-9A-Fa-f]{6}$")
_LOGO_EXTENSIONS = {".png", ".jpg", ".jpeg", ".svg"}

_PARSER = etree.XMLParser(
    resolve_entities=False, no_network=True, load_dtd=False, huge_tree=False, remove_comments=True
)


class PptxImportError(ValueError):
    """Arquivo que não é um .pptx legível; a mensagem vai para o cliente."""


@dataclass
class PptxBrandData:
    name: Optional[str] = None
    theme_name: Optional[str] = None
    colors: dict = field(default_factory=dict)
    heading_font: Optional[dict[str, str]] = None
    body_font: Optional[dict[str, str]] = None
    unmatched_fonts: list[str] = field(default_factory=list)
    logo_candidates: list[tuple[str, bytes]] = field(default_factory=list)
    text: str = ""
    slides_read: int = 0


# --- leitura segura do pacote -------------------------------------------------


class _Package:
    def __init__(self, content: bytes):
        if len(content) > MAX_PPTX_BYTES:
            raise PptxImportError("o arquivo passa de 50 MB")
        try:
            self.zip = zipfile.ZipFile(BytesIO(content))
        except zipfile.BadZipFile as exc:
            raise PptxImportError("o arquivo não é um .pptx válido") from exc
        self.names = set(self.zip.namelist())
        if "ppt/presentation.xml" not in self.names:
            raise PptxImportError("o arquivo não é uma apresentação do PowerPoint (.pptx)")

    def read(self, name: str, limit: int) -> Optional[bytes]:
        if name not in self.names:
            return None
        info = self.zip.getinfo(name)
        if info.file_size > limit:
            return None
        with self.zip.open(info) as handle:
            data = handle.read(limit + 1)  # não confia só no cabeçalho do zip
        return data if len(data) <= limit else None

    def xml(self, name: str) -> Optional[etree._Element]:
        data = self.read(name, MAX_XML_PART_BYTES)
        if data is None:
            return None
        head = data[:2048].lower()
        if b"<!doctype" in head or b"<!entity" in head:
            return None
        try:
            return etree.fromstring(data, _PARSER)
        except etree.XMLSyntaxError:
            return None

    def rels(self, part: str) -> dict[str, str]:
        """``rId`` -> caminho absoluto no pacote (só alvos internos)."""
        folder, base = posixpath.split(part)
        root = self.xml(posixpath.join(folder, "_rels", f"{base}.rels"))
        result: dict[str, str] = {}
        if root is None:
            return result
        for rel in root.findall("rel:Relationship", NS):
            if rel.get("TargetMode") == "External":
                continue
            target = rel.get("Target") or ""
            rel_id = rel.get("Id")
            if not rel_id or not target:
                continue
            path = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join(folder, target))
            result[rel_id] = path
        return result


# --- cores --------------------------------------------------------------------


def _hex(value: Optional[str]) -> Optional[str]:
    if value and _HEX6.match(value):
        return f"#{value.upper()}"
    return None


def read_theme_colors(theme: Optional[etree._Element]) -> dict[str, str]:
    colors: dict[str, str] = {}
    if theme is None:
        return colors
    scheme = theme.find(".//a:clrScheme", NS)
    if scheme is None:
        return colors
    for slot in _THEME_SLOTS:
        node = scheme.find(f"a:{slot}", NS)
        if node is None:
            continue
        srgb = node.find("a:srgbClr", NS)
        sys_color = node.find("a:sysClr", NS)
        color = _hex(srgb.get("val")) if srgb is not None else None
        if color is None and sys_color is not None:
            color = _hex(sys_color.get("lastClr"))
        if color:
            colors[slot] = color
    return colors


def is_default_theme(theme_colors: dict[str, str]) -> bool:
    return theme_colors.get("accent1") in DEFAULT_THEME_ACCENTS


def _clr_map(master: Optional[etree._Element]) -> dict[str, str]:
    mapping = dict(_DEFAULT_CLR_MAP)
    node = master.find("p:clrMap", NS) if master is not None else None
    if node is not None:
        for key in mapping:
            value = node.get(key)
            if value in _THEME_SLOTS:
                mapping[key] = value
    return mapping


def _resolve_scheme(value: Optional[str], theme_colors: dict[str, str], clr_map: dict[str, str]) -> Optional[str]:
    if not value:
        return None
    slot = clr_map.get(value, value)
    return theme_colors.get(slot)


def count_color_usage(
    roots: list[etree._Element], theme_colors: dict[str, str], clr_map: dict[str, str]
) -> Counter[str]:
    """Quantas vezes cada cor aparece, com as cores do tema já resolvidas."""
    usage: Counter[str] = Counter()
    # Tema padrão do Office: referência ao tema é só o azul de fábrica.
    count_scheme = not is_default_theme(theme_colors)
    style_tag = f"{{{NS['p']}}}style"
    for root in roots:
        for node in root.iter(f"{{{NS['a']}}}srgbClr"):
            color = _hex(node.get("val"))
            if color:
                usage[color] += 1
        if not count_scheme:
            continue
        for node in root.iter(f"{{{NS['a']}}}schemeClr"):
            # ``p:style`` é o estilo de fábrica da forma, quase sempre sobrescrito.
            if next(node.iterancestors(style_tag), None) is not None:
                continue
            color = _resolve_scheme(node.get("val"), theme_colors, clr_map)
            if color:
                usage[color] += 1
    return usage


def _background(master: Optional[etree._Element], theme_colors: dict[str, str], clr_map: dict[str, str]) -> Optional[str]:
    if master is not None:
        bg = master.find("p:cSld/p:bg", NS)
        if bg is not None:
            srgb = bg.find(".//a:solidFill/a:srgbClr", NS)
            if srgb is not None and _hex(srgb.get("val")):
                return _hex(srgb.get("val"))
            scheme = bg.find(".//a:schemeClr", NS)
            if scheme is not None:
                resolved = _resolve_scheme(scheme.get("val"), theme_colors, clr_map)
                if resolved:
                    return resolved
    return theme_colors.get(clr_map["bg1"])


def suggest_pptx_colors(
    theme_colors: dict[str, str],
    usage: Counter[str],
    background: Optional[str],
    text: Optional[str],
) -> dict:
    """``primary``, ``background``, ``text`` e ``graph`` (lista)."""
    default_theme = is_default_theme(theme_colors)
    used_brand = [color for color, _count in usage.most_common() if is_brand_like(color)]
    theme_accents = [] if default_theme else [
        theme_colors[f"accent{i}"]
        for i in range(1, 7)
        if f"accent{i}" in theme_colors and is_brand_like(theme_colors[f"accent{i}"])
    ]
    if not default_theme and theme_colors.get("dk2") and is_brand_like(theme_colors["dk2"]):
        theme_accents.append(theme_colors["dk2"])

    primary: Optional[str] = None
    if used_brand:
        primary = used_brand[0]
    elif theme_accents:
        primary = theme_accents[0]

    graph: list[str] = []
    for color in [primary, *theme_accents, *used_brand]:
        if color and color not in graph:
            graph.append(color)
        if len(graph) >= MAX_GRAPH_SUGGESTIONS:
            break

    result: dict = {}
    if primary:
        result["primary"] = primary
    if background:
        result["background"] = background
    if text:
        result["text"] = text
    if len(graph) > 1:
        result["graph"] = graph
    return result


# --- fontes -------------------------------------------------------------------


def read_theme_fonts(theme: Optional[etree._Element]) -> tuple[Optional[str], Optional[str]]:
    if theme is None:
        return None, None

    def latin(tag: str) -> Optional[str]:
        node = theme.find(f".//a:fontScheme/a:{tag}/a:latin", NS)
        name = (node.get("typeface") or "").strip() if node is not None else ""
        return name or None

    return latin("majorFont"), latin("minorFont")


def count_font_usage(roots: list[etree._Element]) -> Counter[str]:
    usage: Counter[str] = Counter()
    for root in roots:
        for node in root.iter(f"{{{NS['a']}}}latin"):
            name = (node.get("typeface") or "").strip()
            if name and not name.startswith("+"):
                usage[name] += 1
    return usage


def suggest_pptx_fonts(
    major: Optional[str], minor: Optional[str], usage: Counter[str]
) -> dict:
    """``heading``/``body`` do catálogo do app, e as fontes fora dele."""

    def custom(name: Optional[str]) -> Optional[str]:
        return name if name and name.casefold() not in DEFAULT_THEME_FONTS else None

    heading_name = custom(major)
    body_name = custom(minor)
    used = [name for name, _count in usage.most_common() if custom(name)]
    if body_name is None and used:
        body_name = used[0]
    if heading_name is None:
        heading_name = next((name for name in used if name != body_name), None)

    heading = match_catalog_font(heading_name) if heading_name else None
    body = match_catalog_font(body_name) if body_name else None
    if heading and body and heading["name"] == body["name"]:
        heading = None
    unmatched: list[str] = []
    for name in [heading_name, body_name, *used]:
        if name and not match_catalog_font(name) and name not in unmatched:
            unmatched.append(name)
    return {"heading": heading, "body": body, "unmatched": unmatched[:5]}


# --- logo ---------------------------------------------------------------------


def _picture_refs(root: etree._Element, rels: dict[str, str], slide_size: tuple[int, int]) -> list[str]:
    """Imagens pequenas da parte (caminhos no pacote), preferindo o SVG."""
    width, height = slide_size
    found: list[str] = []
    for pic in root.iter(f"{{{NS['p']}}}pic"):
        ext = pic.find("p:spPr/a:xfrm/a:ext", NS)
        if ext is not None and width and height:
            try:
                cx, cy = int(ext.get("cx", "0")), int(ext.get("cy", "0"))
            except ValueError:
                continue
            if cx <= 0 or cy <= 0:
                continue
            if (cx * cy) / (width * height) > MAX_LOGO_AREA_RATIO or cx / width > MAX_LOGO_WIDTH_RATIO:
                continue
        svg = pic.find(".//asvg:svgBlip", NS)
        blip = pic.find(".//a:blip", NS)
        rel_id = (svg.get(_R_EMBED) if svg is not None else None) or (
            blip.get(_R_EMBED) if blip is not None else None
        )
        path = rels.get(rel_id or "")
        if path and posixpath.splitext(path)[1].lower() in _LOGO_EXTENSIONS:
            found.append(path)
    return found


def rank_logo_candidates(
    master_refs: list[str], layout_refs: list[list[str]], slide_refs: list[list[str]]
) -> list[str]:
    """Do mais ao menos provável: mestre pesa mais; repetição conta."""
    scores: Counter[str] = Counter()
    for path in set(master_refs):
        scores[path] += 10
    for refs in layout_refs:
        for path in set(refs):
            scores[path] += 2
    slide_counts: Counter[str] = Counter(path for refs in slide_refs for path in set(refs))
    for path, count in slide_counts.items():
        if count >= 2:
            scores[path] += count
    return [path for path, _score in scores.most_common()]


# --- texto e nome -------------------------------------------------------------


def slide_text(root: etree._Element) -> str:
    paragraphs: list[str] = []
    for paragraph in root.iter(f"{{{NS['a']}}}p"):
        text = "".join(node.text or "" for node in paragraph.iter(f"{{{NS['a']}}}t")).strip()
        if text:
            paragraphs.append(" ".join(text.split()))
    return "\n".join(paragraphs)


def _company(package: _Package) -> Optional[str]:
    root = package.xml("docProps/app.xml")
    if root is None:
        return None
    node = root.find("ep:Company", NS)
    name = " ".join((node.text or "").split()) if node is not None else ""
    return name[:MAX_NAME_LENGTH] or None


# --- ponto de entrada ---------------------------------------------------------


def _ordered_slides(package: _Package, presentation: etree._Element, rels: dict[str, str]) -> list[str]:
    slides: list[str] = []
    for node in presentation.findall("p:sldIdLst/p:sldId", NS):
        path = rels.get(node.get(_R_ID) or "")
        if path:
            slides.append(path)
    return slides[:MAX_SLIDES_SCANNED]


def extract_pptx_brand(content: bytes) -> PptxBrandData:
    """Lê o .pptx e devolve o que encontrou; levanta ``PptxImportError``."""
    package = _Package(content)
    presentation = package.xml("ppt/presentation.xml")
    if presentation is None:
        raise PptxImportError("não foi possível ler a apresentação")
    pres_rels = package.rels("ppt/presentation.xml")

    size = presentation.find("p:sldSz", NS)
    try:
        slide_size = (int(size.get("cx")), int(size.get("cy"))) if size is not None else (12192000, 6858000)
    except (TypeError, ValueError):
        slide_size = (12192000, 6858000)

    master_node = presentation.find("p:sldMasterIdLst/p:sldMasterId", NS)
    master_path = pres_rels.get(master_node.get(_R_ID) or "") if master_node is not None else None
    master = package.xml(master_path) if master_path else None
    master_rels = package.rels(master_path) if master_path else {}

    theme_path = next((path for path in master_rels.values() if "/theme/" in path), None)
    if theme_path is None:
        theme_path = next((name for name in sorted(package.names) if name.startswith("ppt/theme/theme")), None)
    theme = package.xml(theme_path) if theme_path else None

    layout_paths = [path for path in master_rels.values() if "/slideLayouts/" in path][:MAX_LAYOUTS_SCANNED]
    layouts = [(path, package.xml(path)) for path in layout_paths]
    slides = [(path, package.xml(path)) for path in _ordered_slides(package, presentation, pres_rels)]
    layouts = [(path, root) for path, root in layouts if root is not None]
    slides = [(path, root) for path, root in slides if root is not None]

    data = PptxBrandData(slides_read=len(slides))
    data.name = _company(package)
    if theme is not None:
        scheme = theme.find(".//a:clrScheme", NS)
        data.theme_name = (scheme.get("name") if scheme is not None else None) or theme.get("name")

    theme_colors = read_theme_colors(theme)
    clr_map = _clr_map(master)
    content_roots = [root for _path, root in slides] + [root for _path, root in layouts]
    if master is not None:
        content_roots.append(master)
    usage = count_color_usage(content_roots, theme_colors, clr_map)
    background = _background(master, theme_colors, clr_map)
    text_color = theme_colors.get(clr_map["tx1"])
    data.colors = suggest_pptx_colors(theme_colors, usage, background, text_color)

    major, minor = read_theme_fonts(theme)
    fonts = suggest_pptx_fonts(major, minor, count_font_usage(content_roots))
    data.heading_font, data.body_font, data.unmatched_fonts = fonts["heading"], fonts["body"], fonts["unmatched"]

    master_refs = _picture_refs(master, master_rels, slide_size) if master is not None else []
    layout_refs = [_picture_refs(root, package.rels(path), slide_size) for path, root in layouts]
    slide_refs = [_picture_refs(root, package.rels(path), slide_size) for path, root in slides]
    for path in rank_logo_candidates(master_refs, layout_refs, slide_refs)[:5]:
        limit = MAX_SVG_LOGO_BYTES if path.lower().endswith(".svg") else MAX_RASTER_LOGO_BYTES
        image = package.read(path, limit)
        if image:
            data.logo_candidates.append((path, image))

    text_parts: list[str] = []
    total = 0
    for index, (_path, root) in enumerate(slides, start=1):
        chunk = slide_text(root)
        if not chunk:
            continue
        piece = f"[Slide {index}]\n{chunk}"
        text_parts.append(piece[: MAX_TEXT_CHARS - total])
        total += len(piece) + 2
        if total >= MAX_TEXT_CHARS:
            break
    data.text = "\n\n".join(text_parts)
    return data
