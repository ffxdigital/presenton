"""Sugestão de Kit de Marca a partir do HTML e do CSS de um site.

Funções puras (sem rede): ``parse_page`` lê o HTML; ``suggest_colors``,
``suggest_fonts``, ``suggest_name`` e ``logo_candidates`` decidem a partir do
que foi lido. A busca fica em ``services/brand_import_service.py``.

O resultado é sugestão: o cliente revisa e salva na tela /marca.
"""

from __future__ import annotations

import colorsys
import re
from collections import Counter
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Optional
from urllib.parse import parse_qs, urljoin, urlsplit

from templates.pptx_font_utils import get_static_font_catalog, normalize_font_family_name
from utils.brand_kit import MAX_NAME_LENGTH

MAX_STYLESHEETS = 3

_HEX = r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b"
_HEX_RE = re.compile(_HEX)
_RGB_RE = re.compile(r"rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)")
_COLOR_RE = re.compile(rf"{_HEX}|rgba?\([^)]*\)")
_RULE_RE = re.compile(r"([^{}]+)\{([^{}]*)\}")
_DECL_RE = re.compile(r"(--[\w-]+|[a-zA-Z-]+)\s*:\s*([^;]+)")
_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)
_BRAND_VAR_RE = re.compile(r"--[\w-]*(primary|brand|accent|main|theme|principal)[\w-]*", re.I)

GENERIC_FONTS = {
    "inherit", "initial", "unset", "serif", "sans-serif", "monospace", "cursive", "fantasy",
    "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "-apple-system",
    "blinkmacsystemfont", "segoe ui", "roboto fallback", "helvetica", "helvetica neue", "arial",
    "sans", "emoji", "apple color emoji", "segoe ui emoji", "segoe ui symbol", "noto color emoji",
}
HEADING_SELECTOR_RE = re.compile(r"(^|[\s,>+~])h[1-3]\b|heading|title|display|headline", re.I)
BODY_SELECTOR_RE = re.compile(r"(^|[\s,])(html|body|p|:root)\b")


_HEADING_TAGS = ("h1", "h2", "h3")
_TEXT_TAGS = _HEADING_TAGS + ("p", "li")
_SKIP_TEXT_TAGS = ("script", "style", "noscript", "nav", "footer", "template")
SUMMARY_MAX_CHARS = 3000
_MIN_PARAGRAPH_CHARS = 40


@dataclass
class PageData:
    title: str = ""
    meta: dict[str, str] = field(default_factory=dict)
    stylesheets: list[str] = field(default_factory=list)
    font_links: list[str] = field(default_factory=list)
    styles: list[str] = field(default_factory=list)
    inline_styles: list[str] = field(default_factory=list)
    icons: list[tuple[str, str, str]] = field(default_factory=list)  # (rel, href, type/sizes)
    images: list[tuple[str, str, bool]] = field(default_factory=list)  # (src, texto, no topo)
    headings: list[str] = field(default_factory=list)  # h1 a h3, na ordem da página
    paragraphs: list[str] = field(default_factory=list)  # p e li com texto corrido


class _PageParser(HTMLParser):
    def __init__(self, base_url: str):
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.data = PageData()
        self._in_title = False
        self._in_style = False
        self._top = 0  # dentro de header/nav
        self._skip = 0  # dentro de script/noscript/nav/footer: texto que não descreve a empresa
        self._text_tag: Optional[str] = None
        self._text_buf: list[str] = []

    def handle_starttag(self, tag, attrs):
        attr = {key.lower(): (value or "") for key, value in attrs}
        if tag == "base" and attr.get("href"):
            self.base_url = urljoin(self.base_url, attr["href"])
        elif tag == "title":
            self._in_title = True
        elif tag == "style":
            self._in_style = True
        elif tag == "meta":
            key = (attr.get("property") or attr.get("name") or "").lower()
            if key and attr.get("content"):
                self.data.meta.setdefault(key, attr["content"].strip())
        elif tag == "link" and attr.get("href"):
            rel = attr.get("rel", "").lower()
            href = urljoin(self.base_url, attr["href"])
            if "stylesheet" in rel:
                if "fonts.googleapis.com" in href:
                    self.data.font_links.append(href)
                else:
                    self.data.stylesheets.append(href)
            elif "icon" in rel:
                self.data.icons.append((rel, href, f"{attr.get('type', '')} {attr.get('sizes', '')}".strip()))
        elif tag in ("header", "nav"):
            self._top += 1
        elif tag == "img":
            src = attr.get("src") or attr.get("data-src") or ""
            if src and not src.startswith("data:"):
                text = " ".join(attr.get(key, "") for key in ("alt", "class", "id", "src")).lower()
                self.data.images.append((urljoin(self.base_url, src), text, self._top > 0))
        if tag in _SKIP_TEXT_TAGS:
            self._skip += 1
        elif tag in _TEXT_TAGS and not self._skip and self._text_tag is None:
            self._text_tag = tag
            self._text_buf = []
        if attr.get("style"):
            self.data.inline_styles.append(attr["style"])

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "style":
            self._in_style = False
        elif tag in ("header", "nav") and self._top:
            self._top -= 1
        if tag in _SKIP_TEXT_TAGS and self._skip:
            self._skip -= 1
        if tag == self._text_tag:
            text = " ".join("".join(self._text_buf).split())
            self._text_tag = None
            if text:
                bucket = self.data.headings if tag in _HEADING_TAGS else self.data.paragraphs
                bucket.append(text)

    def handle_data(self, data):
        if self._in_title:
            self.data.title += data
        elif self._in_style:
            self.data.styles.append(data)
        elif self._text_tag is not None and not self._skip:
            self._text_buf.append(data)


def parse_page(html: str, base_url: str) -> PageData:
    parser = _PageParser(base_url)
    try:
        parser.feed(html)
        parser.close()
    except Exception:  # HTML quebrado: fica com o que já foi lido
        pass
    data = parser.data
    data.title = " ".join(data.title.split())
    data.stylesheets = data.stylesheets[:MAX_STYLESHEETS]
    return data


def summarize_page(page: PageData, name: Optional[str] = None) -> Optional[str]:
    """Texto curto do que a página diz da empresa, para a IA escrever sobre ela."""
    lines: list[str] = []
    seen: set[str] = set()

    def add(text: str) -> None:
        key = text.casefold()
        if text and key not in seen:
            seen.add(key)
            lines.append(text)

    if name:
        add(f"Empresa: {name}")
    for key in ("og:description", "description", "twitter:description"):
        if page.meta.get(key):
            add(" ".join(page.meta[key].split()))
            break
    for heading in page.headings:
        add(heading)
    for paragraph in page.paragraphs:
        if len(paragraph) >= _MIN_PARAGRAPH_CHARS:
            add(paragraph)

    summary = "\n".join(lines)
    if len(summary) > SUMMARY_MAX_CHARS:
        summary = summary[:SUMMARY_MAX_CHARS].rsplit(" ", 1)[0]
    return summary or None


# --- cores --------------------------------------------------------------------


def to_hex(value: str) -> Optional[str]:
    value = value.strip()
    match = _HEX_RE.fullmatch(value)
    if match:
        digits = value[1:]
        if len(digits) == 3:
            digits = "".join(ch * 2 for ch in digits)
        return f"#{digits.upper()}"
    match = _RGB_RE.fullmatch(value)
    if match:
        r, g, b, alpha = match.groups()
        if alpha is not None:
            a = float(alpha[:-1]) / 100 if alpha.endswith("%") else float(alpha)
            if a < 0.9:
                return None
        channels = [int(r), int(g), int(b)]
        if any(c > 255 for c in channels):
            return None
        return "#" + "".join(f"{c:02X}" for c in channels)
    return None


def _hls(hex_color: str) -> tuple[float, float, float]:
    r, g, b = (int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5))
    return colorsys.rgb_to_hls(r, g, b)


def is_brand_like(hex_color: str) -> bool:
    """Cor com cara de marca: saturada e nem quase branca nem quase preta."""
    _hue, lightness, saturation = _hls(hex_color)
    return saturation >= 0.3 and 0.18 <= lightness <= 0.82


def _rules(css: str) -> list[tuple[str, list[tuple[str, str]]]]:
    css = _COMMENT_RE.sub("", css)
    return [
        (selector.strip(), [(prop.strip().lower(), value.strip()) for prop, value in _DECL_RE.findall(body)])
        for selector, body in _RULE_RE.findall(css)
    ]


def suggest_colors(page: PageData, css_texts: list[str]) -> dict[str, str]:
    """``primary`` (mais pontuada entre as cores de marca), ``background`` e ``text``."""
    scores: Counter[str] = Counter()
    background: Optional[str] = None
    text: Optional[str] = None
    for key in ("theme-color", "msapplication-tilecolor"):
        color = to_hex(page.meta.get(key, ""))
        if color:
            scores[color] += 40
    all_css = [*page.styles, *css_texts]
    for css in all_css:
        for selector, declarations in _rules(css):
            is_body = bool(re.fullmatch(r"(html\s*,\s*)?body|html|:root", selector.strip(), re.I))
            for prop, value in declarations:
                for raw in _COLOR_RE.findall(value):
                    color = to_hex(raw)
                    if not color:
                        continue
                    weight = 1
                    if _BRAND_VAR_RE.fullmatch(prop):
                        weight = 15
                    elif prop in ("background", "background-color") and re.search(r"\b(btn|button|cta)\b", selector, re.I):
                        weight = 6
                    scores[color] += weight
                    if is_body and prop in ("background", "background-color") and background is None:
                        background = color
                    if is_body and prop == "color" and text is None:
                        text = color
    for style in page.inline_styles:
        for raw in _COLOR_RE.findall(style):
            color = to_hex(raw)
            if color:
                scores[color] += 1
    result: dict[str, str] = {}
    for color, _score in scores.most_common():
        if is_brand_like(color):
            result["primary"] = color
            break
    if background:
        result["background"] = background
    if text:
        result["text"] = text
    return result


# --- fontes -------------------------------------------------------------------


def _first_family(value: str) -> Optional[str]:
    for part in value.split(","):
        name = part.strip().strip("'\"").strip()
        if not name or name.startswith("var(") or name.lower() in GENERIC_FONTS:
            continue
        return name
    return None


_FONT_SIZE_RE = re.compile(r"(?:^|\s)[\d.]+(?:px|r?em|pt|%|vw|vh)(?:\s*/\s*[\w.%]+)?\s+(.+)$")


def _shorthand_families(value: str) -> str:
    """Famílias do atalho ``font`` (depois do tamanho e da altura da linha)."""
    match = _FONT_SIZE_RE.search(value)
    return match.group(1) if match else ""


def _google_families(url: str) -> list[str]:
    query = parse_qs(urlsplit(url).query)
    families: list[str] = []
    for value in query.get("family", []):
        for family in value.split("|"):
            name = family.split(":", 1)[0].replace("+", " ").strip()
            if name:
                families.append(name)
    return families


def match_catalog_font(name: str) -> Optional[dict[str, str]]:
    entry = get_static_font_catalog().get(normalize_font_family_name(name).casefold())
    if not entry:
        return None
    return {"name": entry[0], "url": entry[1]}


def suggest_fonts(page: PageData, css_texts: list[str]) -> dict:
    """``heading``/``body`` do catálogo do app, e as fontes do site fora dele."""
    heading: Counter[str] = Counter()
    body: Counter[str] = Counter()
    seen: Counter[str] = Counter()
    for url in page.font_links:
        for family in _google_families(url):
            seen[family] += 2
    for css in [*page.styles, *css_texts]:
        for selector, declarations in _rules(css):
            if selector.lstrip().startswith("@"):
                continue
            for prop, value in declarations:
                if prop not in ("font-family", "font"):
                    continue
                family = _first_family(value if prop == "font-family" else _shorthand_families(value))
                if not family:
                    continue
                seen[family] += 1
                if HEADING_SELECTOR_RE.search(selector):
                    heading[family] += 1
                elif BODY_SELECTOR_RE.search(selector):
                    body[family] += 1

    def pick(*counters: Counter[str]) -> Optional[dict[str, str]]:
        for counter in counters:
            for family, _count in counter.most_common():
                match = match_catalog_font(family)
                if match:
                    return match
        return None

    body_font = pick(body, seen)
    heading_font = pick(heading)
    if heading_font and body_font and heading_font["name"] == body_font["name"]:
        heading_font = None
    unmatched = sorted(
        {family for family in seen if not match_catalog_font(family)},
        key=lambda family: -seen[family],
    )[:5]
    return {"heading": heading_font, "body": body_font, "unmatched": unmatched}


# --- nome e logo --------------------------------------------------------------

_TITLE_SPLIT_RE = re.compile(r"\s+[|\-–—:·•]\s+")


def suggest_name(page: PageData, url: str) -> Optional[str]:
    for key in ("og:site_name", "application-name"):
        value = " ".join(page.meta.get(key, "").split())
        if value:
            return value[:MAX_NAME_LENGTH]
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    label = host.split(".")[0] if host else ""
    segments = [segment.strip() for segment in _TITLE_SPLIT_RE.split(page.title) if segment.strip()]
    if segments:
        simplified = label.replace("-", "")
        for segment in segments:
            if simplified and simplified in re.sub(r"[^a-z0-9]", "", segment.lower()):
                return segment[:MAX_NAME_LENGTH]
        if len(segments) == 1:
            return segments[0][:MAX_NAME_LENGTH]
    return label.replace("-", " ").title()[:MAX_NAME_LENGTH] or None


def logo_candidates(page: PageData, limit: int = 3) -> list[str]:
    """Endereços prováveis do logo, do mais ao menos provável."""
    scored: list[tuple[int, int, str]] = []
    order = 0
    for src, text, at_top in page.images:
        order += 1
        if "logo" in text:
            scored.append((20 + (8 if at_top else 0), -order, src))
        elif at_top and order <= 3:
            scored.append((4, -order, src))
    for rel, href, details in page.icons:
        order += 1
        path = urlsplit(href).path.lower()
        if path.endswith(".ico"):
            continue
        if "svg" in details or path.endswith(".svg"):
            scored.append((10, -order, href))
        elif "apple-touch-icon" in rel:
            scored.append((8, -order, href))
        else:
            sizes = [int(n) for n in re.findall(r"(\d+)x\d+", details)]
            if sizes and max(sizes) >= 96:
                scored.append((6, -order, href))
    result: list[str] = []
    for _score, _order, url in sorted(scored, reverse=True):
        if url not in result:
            result.append(url)
    return result[:limit]
