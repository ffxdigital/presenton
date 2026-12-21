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
from templates.v2.theme import _complete_graph_colors, _surface_variant, contrast_ratio
from utils.brand_kit import MAX_NAME_LENGTH

MAX_STYLESHEETS = 6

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
    footer_images: list[str] = field(default_factory=list)  # imagens dentro de <footer>
    headings: list[str] = field(default_factory=list)  # h1 a h3, na ordem da página
    paragraphs: list[str] = field(default_factory=list)  # p e li com texto corrido
    contacts: list[str] = field(default_factory=list)  # e-mails e telefones de mailto:/tel:


class _PageParser(HTMLParser):
    def __init__(self, base_url: str):
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.data = PageData()
        self._in_title = False
        self._in_style = False
        self._top = 0  # dentro de header/nav
        self._footer = 0  # dentro de footer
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
        elif tag == "footer":
            self._footer += 1
        elif tag == "a" and attr.get("href", "").lower().startswith(("mailto:", "tel:")):
            href = attr["href"].split("?", 1)[0]
            contact = href.split(":", 1)[1].strip()
            if contact and contact not in self.data.contacts:
                self.data.contacts.append(contact)
        elif tag == "img":
            src = attr.get("src") or attr.get("data-src") or ""
            if src and not src.startswith("data:"):
                text = " ".join(attr.get(key, "") for key in ("alt", "class", "id", "src")).lower()
                full = urljoin(self.base_url, src)
                self.data.images.append((full, text, self._top > 0))
                if self._footer:
                    self.data.footer_images.append(full)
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
        elif tag == "footer" and self._footer:
            self._footer -= 1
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
    data.stylesheets = prioritize_stylesheets(data.stylesheets, base_url)[:MAX_STYLESHEETS]
    return data


_SHEET_OWN_NAME_RE = re.compile(r"/(main|style|styles|theme|custom|app|site|global|brand|colors?|variables|tokens)[\w.-]*\.css", re.I)
_SHEET_NOISE_RE = re.compile(r"/(plugins|vendor|node_modules|wp-includes|wp-admin)/|fontawesome|font-awesome|bootstrap-icons|icons?[\w.-]*\.css|woocommerce|cookie|swiper|slick|select2", re.I)


def prioritize_stylesheets(urls: list[str], base_url: str) -> list[str]:
    """Folhas do próprio site e do tema antes das de plugins e de terceiros.

    Em sites WordPress as primeiras folhas costumam ser de plugins; sem esta
    ordem o limite de folhas lidas deixava de fora o CSS que tem a marca.
    """
    host = (urlsplit(base_url).hostname or "").removeprefix("www.")

    def score(url: str) -> int:
        parts = urlsplit(url)
        value = 0
        if host and (parts.hostname or "").removeprefix("www.") == host:
            value += 10
        if "/themes/" in parts.path:
            value += 6
        if _SHEET_OWN_NAME_RE.search(parts.path):
            value += 5
        if _SHEET_NOISE_RE.search(parts.path):
            value -= 12
        return value

    unique = list(dict.fromkeys(urls))
    return sorted(unique, key=lambda url: -score(url))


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


def footer_suggestion(page: PageData, url: str) -> dict[str, Optional[str]]:
    """Rodapé (site) e contato (e-mail e telefone) achados na página."""
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    emails = [c for c in page.contacts if "@" in c][:1]
    phones = [c for c in page.contacts if "@" not in c][:1]
    lines = [*emails, *phones]
    return {
        "footer": host[:120] or None,
        "contact": "\n".join(lines)[:200] or None,
    }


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


_VAR_RE = re.compile(r"var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)")
_BORDER_VAR_RE = re.compile(r"--[\w-]*(border|stroke|divider|hairline|outline)[\w-]*", re.I)
_CARD_VAR_RE = re.compile(r"--[\w-]*(card|surface|panel)[\w-]*", re.I)
MIN_TEXT_CONTRAST = 4.5
MAX_GRAPH = 6


_DARK_SELECTOR_RE = re.compile(r"dark|night", re.I)


def _custom_props(css_texts: list[str]) -> dict[str, str]:
    props: dict[str, str] = {}
    for css in css_texts:
        for selector, declarations in _rules(css):
            if _DARK_SELECTOR_RE.search(selector):  # tema escuro não define a marca
                continue
            for prop, value in declarations:
                if prop.startswith("--"):
                    props[prop] = value
    return props


def _resolve_vars(value: str, props: dict[str, str], depth: int = 0) -> str:
    """Troca ``var(--x)`` pelo valor declarado (ou pelo reserva), até 4 níveis."""
    if depth > 4 or "var(" not in value:
        return value

    def repl(match: "re.Match[str]") -> str:
        resolved = props.get(match.group(1)) or (match.group(2) or "")
        return _resolve_vars(resolved.strip(), props, depth + 1)

    return _VAR_RE.sub(repl, value)


_BG_NAMES = ("bg-page", "bg-1", "page-bg", "background", "bg", "bg-default", "bg-base", "color-bg", "color-background", "paper", "surface-page")
_TEXT_NAMES = ("fg-default", "fg", "text", "text-default", "foreground", "color-text", "text-color", "ink", "color-fg", "fg-1", "text-1")
_CARD_NAMES = ("bg-surface", "surface", "card-bg", "bg-card", "card", "color-surface")
_STROKE_NAMES = ("border-subtle", "border-default", "border", "border-color", "stroke", "divider", "color-border")


def _named_colors(props: dict[str, str]) -> dict[str, str]:
    """Variáveis do próprio site (sem as do Bootstrap) já resolvidas para hex."""
    named: dict[str, str] = {}
    for prop, value in props.items():
        if prop.startswith("--bs-"):
            continue
        color = to_hex(_resolve_vars(value, props).strip())
        if color:
            named[prop[2:].lower()] = color
    return named


def _first_named(named: dict[str, str], names: tuple[str, ...]) -> Optional[str]:
    for name in names:
        if name in named:
            return named[name]
    return None


def _distinct(color: str, others: list[str], minimum: float = 40.0) -> bool:
    channels = [int(color[i : i + 2], 16) for i in (1, 3, 5)]
    for other in others:
        other_channels = [int(other[i : i + 2], 16) for i in (1, 3, 5)]
        if sum((a - b) ** 2 for a, b in zip(channels, other_channels)) ** 0.5 < minimum:
            return False
    return True


def suggest_colors(page: PageData, css_texts: list[str]) -> dict:
    """``primary``, ``background``, ``text`` e, quando o site traz, ``card``,
    ``stroke`` e ``accents`` (outras cores de marca, da mais à menos usada).

    Resolve ``var(--x)`` antes de pontuar, para que ``body{background:var(--paper)}``
    conte como fundo do corpo.
    """
    all_css = [*page.styles, *css_texts]
    props = _custom_props(all_css)
    scores: Counter[str] = Counter()
    background: Optional[str] = None
    text: Optional[str] = None
    card: Optional[str] = None
    stroke: Optional[str] = None
    for key in ("theme-color", "msapplication-tilecolor"):
        color = to_hex(page.meta.get(key, ""))
        if color:
            scores[color] += 40
    for css in all_css:
        for selector, declarations in _rules(css):
            if _DARK_SELECTOR_RE.search(selector):
                continue
            is_body = bool(re.fullmatch(r"(html\s*,\s*)?body|html|:root", selector.strip(), re.I))
            for prop, raw_value in declarations:
                if prop.startswith("--bs-"):  # padrões do Bootstrap, não da marca
                    continue
                value = _resolve_vars(raw_value, props)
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
                    if prop.startswith("--") and not prop.startswith("--bs-"):
                        if _BORDER_VAR_RE.fullmatch(prop) and stroke is None:
                            stroke = color
                        elif _CARD_VAR_RE.fullmatch(prop) and card is None:
                            card = color
    for style in page.inline_styles:
        for raw in _COLOR_RE.findall(style):
            color = to_hex(raw)
            if color:
                scores[color] += 1
    named = _named_colors(props)
    background = _first_named(named, _BG_NAMES) or background
    text = _first_named(named, _TEXT_NAMES) or text
    card = _first_named(named, _CARD_NAMES) or card
    stroke = _first_named(named, _STROKE_NAMES) or stroke
    result: dict = {}
    ranked = [color for color, _score in scores.most_common() if is_brand_like(color)]
    if ranked:
        result["primary"] = ranked[0]
        chosen = [ranked[0]]
        accents: list[str] = []
        for color in ranked[1:]:
            if scores[color] >= 3 and _distinct(color, chosen, 30.0):
                accents.append(color)
                chosen.append(color)
            if len(accents) >= MAX_GRAPH - 1:
                break
        result["accents"] = accents
    if background:
        result["background"] = background
    if text:
        result["text"] = text
    if card:
        result["card"] = card
    if stroke:
        result["stroke"] = stroke
    return result


def _hls_to_hex(hue: float, lightness: float, saturation: float) -> str:
    r, g, b = colorsys.hls_to_rgb(hue % 1.0, max(0.0, min(1.0, lightness)), max(0.0, min(1.0, saturation)))
    return "#" + "".join(f"{round(c * 255):02X}" for c in (r, g, b))


def _readable_text(background: str, wanted: Optional[str], primary: str) -> str:
    """Texto escuro (ou claro, em fundo escuro) com contraste mínimo de 4,5:1."""
    if wanted and contrast_ratio(wanted, background) >= MIN_TEXT_CONTRAST:
        return wanted
    hue, _lightness, saturation = _hls(primary)
    dark_bg = _hls(background)[1] < 0.5
    for step in range(0, 11):
        lightness = (0.92 + step * 0.008) if dark_bg else (0.10 - step * 0.008)
        candidate = _hls_to_hex(hue, lightness, min(saturation, 0.25))
        if contrast_ratio(candidate, background) >= MIN_TEXT_CONTRAST:
            return candidate
    return "#FFFFFF" if dark_bg else "#000000"


def complete_colors(colors: dict, extra_graph: Optional[list[str]] = None) -> dict:
    """Paleta completa a partir do que foi achado: ``primary``, ``background``,
    ``text``, ``card``, ``stroke`` e ``graph`` (4 a 6 cores). Nada fica vazio.

    O que falta sai da cor principal: fundo claro com o matiz dela, texto escuro
    com contraste mínimo de 4,5:1 sobre o fundo, cartão e borda em tons do
    fundo, gráficos com a principal, as secundárias achadas e tons delas.
    """
    primary = to_hex(str(colors.get("primary", ""))) or "#0078D4"
    hue, _lightness, saturation = _hls(primary)
    background = to_hex(str(colors.get("background", ""))) or _hls_to_hex(hue, 0.985, min(saturation, 0.5))
    text = _readable_text(background, to_hex(str(colors.get("text", ""))), primary)
    card = to_hex(str(colors.get("card", "")))
    if not card or card == background:
        card = "#FFFFFF" if _hls(background)[1] >= 0.9 and background != "#FFFFFF" else _surface_variant(background, 0.05)
    stroke = to_hex(str(colors.get("stroke", ""))) or _surface_variant(background, 0.10)
    accents = [c for c in (to_hex(str(a)) for a in [*(colors.get("accents") or []), *(extra_graph or [])]) if c]
    graph = _complete_graph_colors([primary, *accents], primary)[:MAX_GRAPH]
    return {"primary": primary, "background": background, "text": text, "card": card, "stroke": stroke, "graph": graph}


# --- fontes -------------------------------------------------------------------


_IMPORTANT_RE = re.compile(r"\s*!\s*important\s*$", re.I)
_FAMILY_OK_RE = re.compile(r"^[^\W\d_][\w .+&'-]{1,59}$")


def clean_family(raw: str) -> Optional[str]:
    """Nome real de família de fonte, ou None para lixo do CSS."""
    name = _IMPORTANT_RE.sub("", raw.strip()).strip().strip("'\"").strip()
    name = _IMPORTANT_RE.sub("", name).strip()
    if not name or "!" in name or name.startswith("var(") or "(" in name:
        return None
    if name.lower() in GENERIC_FONTS or not _FAMILY_OK_RE.fullmatch(name):
        return None
    return name


def _first_family(value: str) -> Optional[str]:
    for part in _IMPORTANT_RE.sub("", value).split(","):
        name = clean_family(part)
        if name:
            return name
    return None


_ICON_FONT_RE = re.compile(r"awesome|icon|glyph|symbol|dashicons|material|bootstrap|tutor|eicons|genericons|fontello", re.I)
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


# Parecidas, pela classificação e pelas proporções: sem serifa geométrica,
# humanista, grotesca, serifada, slab, monoespaçada, manuscrita, display.
_CLOSEST_BY_NAME = {
    "geometric": "Outfit",
    "humanist": "Open Sans",
    "grotesque": "Inter",
    "serif": "Lora",
    "oldstyle": "EB Garamond",
    "slab": "Roboto Slab",
    "mono": "Roboto Mono",
    "script": "Dancing Script",
    "hand": "Caveat",
    "display": "Oswald",
}
_FAMILY_KIND = {
    # geométricas
    "futura": "geometric", "century gothic": "geometric", "avenir": "geometric", "gotham": "geometric",
    "proxima nova": "geometric", "nunito": "geometric", "quicksand": "geometric", "urbanist": "geometric",
    "lexend": "geometric", "red hat display": "geometric", "figtree": "geometric", "gilroy": "geometric",
    "circular": "geometric", "sora": "geometric", "raleway": "geometric", "josefin sans": "geometric",
    # humanistas
    "calibri": "humanist", "segoe ui": "humanist", "frutiger": "humanist", "myriad pro": "humanist",
    "tahoma": "humanist", "verdana": "humanist", "trebuchet ms": "humanist", "noto sans": "humanist",
    "ubuntu": "humanist", "fira sans": "humanist", "pt sans": "humanist", "cabin": "humanist",
    # grotescas
    "arial": "grotesque", "helvetica": "grotesque", "aptos": "grotesque", "san francisco": "grotesque",
    "sf pro": "grotesque", "akzidenz grotesk": "grotesque", "univers": "grotesque", "ibm plex sans": "grotesque",
    "barlow": "grotesque", "karla": "grotesque", "public sans": "grotesque", "archivo": "grotesque",
    # serifadas
    "georgia": "serif", "times new roman": "serif", "times": "serif", "cambria": "serif", "palatino": "serif",
    "book antiqua": "serif", "constantia": "serif", "baskerville": "serif", "libre baskerville": "serif",
    "garamond": "oldstyle", "minion pro": "oldstyle", "sabon": "oldstyle", "bembo": "oldstyle",
    # slab
    "rockwell": "slab", "courier": "mono", "courier new": "mono", "consolas": "mono", "monaco": "mono",
    "menlo": "mono", "lucida console": "mono", "sf mono": "mono", "andale mono": "mono",
    "brush script mt": "script", "lucida handwriting": "hand", "comic sans ms": "hand", "segoe script": "script",
    "impact": "display", "haettenschweiler": "display", "bahnschrift": "grotesque",
}
_KIND_KEYWORDS = (
    ("mono", ("mono", "code", "console", "courier")),
    ("script", ("script", "brush", "calligraph")),
    ("hand", ("hand", "marker", "pen", "comic")),
    ("slab", ("slab", "egyptian")),
    ("oldstyle", ("garamond", "caslon", "bembo", "sabon", "jenson")),
    ("serif", ("serif", "roman", "baskerville", "didot", "bodoni", "georgia", "book", "text")),
    ("display", ("display", "black", "condensed", "impact", "poster", "headline")),
    ("geometric", ("geometric", "round", "gothic")),
)


def font_kind(name: str) -> str:
    """Classificação aproximada da família (``geometric``, ``serif``, ``mono``...)."""
    key = normalize_font_family_name(name).casefold()
    if key in _FAMILY_KIND:
        return _FAMILY_KIND[key]
    for kind, words in _KIND_KEYWORDS:
        if any(word in key for word in words):
            # "sans serif" não é serifada
            if kind == "serif" and re.search(r"\bsans\b", key):
                continue
            return kind
    return "grotesque"


def closest_catalog_font(name: str) -> Optional[dict[str, str]]:
    """Fonte do catálogo mais parecida com ``name`` (para quando ela não está nele)."""
    return match_catalog_font(_CLOSEST_BY_NAME[font_kind(name)]) or match_catalog_font("Inter")


def suggest_fonts(page: PageData, css_texts: list[str]) -> dict:
    """Fontes do site: ``heading``/``body`` já resolvidas para o catálogo do app.

    Quando a família usada não está no catálogo, entra a mais parecida e a troca
    fica em ``substitutions`` (``detected`` -> ``used``). ``unmatched`` lista as
    famílias reais do site que ficaram de fora do catálogo.
    """
    heading: Counter[str] = Counter()
    body: Counter[str] = Counter()
    seen: Counter[str] = Counter()
    for url in page.font_links:
        for family in _google_families(url):
            clean = clean_family(family)
            if clean:
                seen[clean] += 2
    for css in [*page.styles, *css_texts]:
        for selector, declarations in _rules(css):
            if selector.lstrip().startswith("@"):
                continue
            for prop, value in declarations:
                if prop not in ("font-family", "font"):
                    continue
                family = _first_family(value if prop == "font-family" else _shorthand_families(value))
                if not family or _ICON_FONT_RE.search(family):
                    continue
                seen[family] += 1
                if HEADING_SELECTOR_RE.search(selector):
                    heading[family] += 1
                elif BODY_SELECTOR_RE.search(selector):
                    body[family] += 1

    def top(*counters: Counter[str]) -> Optional[str]:
        for counter in counters:
            for family, _count in counter.most_common():
                return family
        return None

    body_name = top(body, seen)
    heading_name = top(heading)
    substitutions: list[dict[str, str]] = []

    def resolve(family: Optional[str]) -> Optional[dict[str, str]]:
        if not family:
            return None
        exact = match_catalog_font(family)
        if exact:
            return exact
        similar = closest_catalog_font(family)
        if similar:
            substitutions.append({"detected": family, "used": similar["name"]})
        return similar

    body_font = resolve(body_name)
    heading_font = resolve(heading_name)
    if heading_font and body_font and heading_font["name"] == body_font["name"]:
        heading_font = None
    unmatched = sorted(
        {family for family in seen if not match_catalog_font(family)},
        key=lambda family: -seen[family],
    )[:5]
    return {
        "heading": heading_font,
        "body": body_font,
        "unmatched": unmatched,
        "substitutions": substitutions,
    }


# --- nome e logo --------------------------------------------------------------

_TITLE_SPLIT_RE = re.compile(r"\s+[|\-–—:·•]\s+")


def _segment_for_host(value: str, label: str) -> Optional[str]:
    """Trecho de um título composto ("Marca - slogan") que lembra o endereço do site."""
    simplified = label.replace("-", "")
    segments = [segment.strip() for segment in _TITLE_SPLIT_RE.split(value) if segment.strip()]
    if len(segments) < 2 or not simplified:
        return None
    for segment in segments:
        if simplified in re.sub(r"[^a-z0-9]", "", segment.lower()):
            return segment
    return None


def suggest_name(page: PageData, url: str) -> Optional[str]:
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    label = host.split(".")[0] if host else ""
    for key in ("og:site_name", "application-name"):
        value = " ".join(page.meta.get(key, "").split())
        if value:
            return (_segment_for_host(value, label) or value)[:MAX_NAME_LENGTH]
    segments = [segment.strip() for segment in _TITLE_SPLIT_RE.split(page.title) if segment.strip()]
    if segments:
        found = _segment_for_host(page.title, label)
        if found:
            return found[:MAX_NAME_LENGTH]
        if len(segments) == 1:
            return segments[0][:MAX_NAME_LENGTH]
    return label.replace("-", " ").title()[:MAX_NAME_LENGTH] or None


_MONO_LOGO_HINT = re.compile(r"(white|branc|black|preto|negative|mono|dark|light|inverse|reverse)", re.I)
_SMALL_LOGO_HINT = re.compile(r"(-sm\b|[-_]small|mobile|icon|favicon|symbol)", re.I)


def logo_candidates(page: PageData, limit: int = 3) -> list[str]:
    """Endereços prováveis do logo, do mais ao menos provável.

    O logo do cabeçalho vale mais que tudo (IA-1E, item 3): com ele na página, logo de rodapé
    e imagens soltas não entram e favicon/ícones só ficam como reserva, atrás dele (usados se o
    logo do cabeçalho não puder ser baixado). Entre logos do cabeçalho, a versão colorida vence as de nome
    "white", "preto", "mono" etc., e a versão completa vence a reduzida ("-sm").
    """
    footer = set(page.footer_images)
    header_logos = {src for src, text, at_top in page.images if at_top and "logo" in text and src not in footer}
    scored: list[tuple[int, int, str]] = []
    order = 0
    for src, text, at_top in page.images:
        order += 1
        name = urlsplit(src).path.rsplit("/", 1)[-1]
        penalty = (6 if _MONO_LOGO_HINT.search(name) else 0) + (2 if _SMALL_LOGO_HINT.search(name) else 0)
        if header_logos:
            if src in header_logos:
                scored.append((28 - penalty, -order, src))
            continue
        if "logo" in text:
            scored.append((20 + (8 if at_top else 0) - penalty - (4 if src in footer else 0), -order, src))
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
