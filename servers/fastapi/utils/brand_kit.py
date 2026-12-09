"""Validação do Kit de Marca e conversão kit -> tema de apresentação.

Funções puras (sem banco nem rede) para que as regras de contraste, paleta e
sanitização de logo sejam testáveis isoladamente.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from models.theme_data import (
    PresentationThemeColors,
    PresentationThemeData,
    PresentationThemeFonts,
    PresentationThemeTextFont,
)
from templates.v2.theme import (
    _complete_graph_colors,
    _normalize_hex,
    _rgb_distance,
    _surface_variant,
    contrast_ratio,
)

MIN_TEXT_CONTRAST = 4.5
DEFAULT_BACKGROUND = "#FFFFFF"
DEFAULT_FONT_NAME = "Inter"
MAX_VOICE_LENGTH = 2000
MAX_NAME_LENGTH = 80
MAX_GRAPH_COLORS = 10
MAX_COMPANY_LENGTH = 600
MAX_TAGLINE_LENGTH = 160
MAX_AUDIENCE_LENGTH = 600
MAX_TERMS = 30
MAX_TERM_LENGTH = 80
MAX_RASTER_LOGO_BYTES = 2 * 1024 * 1024
MAX_SVG_LOGO_BYTES = 512 * 1024

# O nome da fonte vai para `font-family: "<nome>"` no CSS: nada de aspas,
# barra invertida, ponto e vírgula ou chaves.
_FONT_NAME_PATTERN = re.compile(r"^[\w .\-]{1,100}$")
_FONT_URL_PATTERN = re.compile(r"^(https?://|/)[^\s\"'<>\\]{1,500}$")


class BrandFont(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    url: str = ""

    @field_validator("name")
    @classmethod
    def _valid_name(cls, value: str) -> str:
        value = value.strip()
        if not _FONT_NAME_PATTERN.fullmatch(value):
            raise ValueError("invalid font name")
        return value

    @field_validator("url")
    @classmethod
    def _valid_url(cls, value: str) -> str:
        value = value.strip()
        if value and not _FONT_URL_PATTERN.fullmatch(value):
            raise ValueError("invalid font url")
        return value


class BrandColors(BaseModel):
    model_config = ConfigDict(extra="forbid")

    primary: str
    background: Optional[str] = None
    text: Optional[str] = None
    card: Optional[str] = None
    stroke: Optional[str] = None
    graph: list[str] = Field(default_factory=list, max_length=MAX_GRAPH_COLORS)

    @field_validator("primary", "background", "text", "card", "stroke")
    @classmethod
    def _valid_hex(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        normalized = _normalize_hex(value)
        if normalized is None:
            raise ValueError(f"invalid hex color: {value!r}")
        return normalized

    @field_validator("graph")
    @classmethod
    def _valid_graph(cls, values: list[str]) -> list[str]:
        normalized: list[str] = []
        for value in values:
            color = _normalize_hex(value)
            if color is None:
                raise ValueError(f"invalid hex color: {value!r}")
            normalized.append(color)
        return normalized


class BrandGuidelines(BaseModel):
    """Diretrizes de conteúdo da marca, enviadas à IA junto com o tom de voz.

    Textos vazios viram ``None``; termos são aparados, sem repetição (ignorando
    maiúsculas) e sem quebra de linha, para não desmontar o bloco do prompt.
    """

    model_config = ConfigDict(extra="forbid")

    company: Optional[str] = Field(default=None, max_length=MAX_COMPANY_LENGTH)
    tagline: Optional[str] = Field(default=None, max_length=MAX_TAGLINE_LENGTH)
    audience: Optional[str] = Field(default=None, max_length=MAX_AUDIENCE_LENGTH)
    preferred_terms: list[str] = Field(default_factory=list, max_length=MAX_TERMS)
    banned_terms: list[str] = Field(default_factory=list, max_length=MAX_TERMS)

    @field_validator("company", "tagline", "audience")
    @classmethod
    def _clean_text(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("tagline")
    @classmethod
    def _single_line(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and ("\n" in value or "\r" in value):
            raise ValueError("tagline must be a single line")
        return value

    @field_validator("preferred_terms", "banned_terms")
    @classmethod
    def _clean_terms(cls, values: list[str]) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for value in values:
            term = value.strip()
            if not term:
                continue
            if "\n" in term or "\r" in term:
                raise ValueError("terms must be single line")
            if len(term) > MAX_TERM_LENGTH:
                raise ValueError(f"term longer than {MAX_TERM_LENGTH} characters")
            key = term.casefold()
            if key in seen:
                continue
            seen.add(key)
            cleaned.append(term)
        return cleaned

    def is_empty(self) -> bool:
        return not (
            self.company
            or self.tagline
            or self.audience
            or self.preferred_terms
            or self.banned_terms
        )

    def to_storage(self) -> Optional[dict[str, Any]]:
        """Formato gravado no banco; ``None`` quando não há nada preenchido."""
        return None if self.is_empty() else self.model_dump()


def brand_guidelines_lines(guidelines: Optional[dict[str, Any]]) -> list[str]:
    """Linhas do prompt com as diretrizes gravadas (dados já validados)."""
    if not guidelines:
        return []
    data = BrandGuidelines(**guidelines)
    lines: list[str] = []
    if data.company:
        lines.append(f"Sobre a empresa: {data.company}")
    if data.tagline:
        lines.append(
            f"Slogan oficial (use exatamente assim, só quando fizer sentido): {data.tagline}"
        )
    if data.audience:
        lines.append(f"Público-alvo: {data.audience}")
    if data.preferred_terms:
        lines.append("Termos preferidos: " + "; ".join(data.preferred_terms))
    if data.banned_terms:
        lines.append(
            "Termos proibidos (nunca use, nem em títulos): "
            + "; ".join(data.banned_terms)
        )
    return lines


class BrandKitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(default="", max_length=MAX_NAME_LENGTH)
    enabled: bool = True
    colors: BrandColors
    heading_font: Optional[BrandFont] = None
    body_font: Optional[BrandFont] = None
    voice: Optional[str] = Field(default=None, max_length=MAX_VOICE_LENGTH)
    guidelines: Optional[BrandGuidelines] = None


def _best_text_on(surface: str) -> str:
    return max(("#000000", "#FFFFFF"), key=lambda color: contrast_ratio(color, surface))


def _readable_text(
    wanted: Optional[str], surface: str, label: str, warnings: list[str]
) -> str:
    if wanted is None:
        return _best_text_on(surface)
    if contrast_ratio(wanted, surface) >= MIN_TEXT_CONTRAST:
        return wanted
    fixed = _best_text_on(surface)
    warnings.append(
        f"{label}: contraste de {wanted} sobre {surface} abaixo de "
        f"{MIN_TEXT_CONTRAST}:1; usando {fixed}."
    )
    return fixed


def build_brand_theme(
    colors: BrandColors,
    body_font: Optional[BrandFont] = None,
) -> tuple[PresentationThemeData, list[str]]:
    """Completa a paleta do kit e devolve (tema, avisos de contraste).

    Só ``primary`` é obrigatório. Cores de texto sem contraste mínimo (WCAG AA,
    4.5:1) são trocadas por preto ou branco e geram aviso.
    """
    warnings: list[str] = []
    primary = colors.primary
    background = colors.background or DEFAULT_BACKGROUND

    card = colors.card
    if card is None or _rgb_distance(card, background) < 10:
        card = _surface_variant(background, 0.06)
    stroke = colors.stroke
    if stroke is None or _rgb_distance(stroke, background) < 12:
        stroke = _surface_variant(background, 0.14)

    background_text = _readable_text(
        colors.text, background, "Texto sobre o fundo", warnings
    )
    primary_text = _readable_text(None, primary, "Texto sobre a cor primária", warnings)
    graph = _complete_graph_colors(colors.graph, primary)

    font = body_font or BrandFont(name=DEFAULT_FONT_NAME)
    theme = PresentationThemeData(
        colors=PresentationThemeColors(
            primary=primary,
            background=background,
            card=card,
            stroke=stroke,
            background_text=background_text,
            primary_text=primary_text,
            **{f"graph_{index}": graph[index] for index in range(10)},
        ),
        fonts=PresentationThemeFonts(
            textFont=PresentationThemeTextFont(name=font.name, url=font.url)
        ),
    )
    return theme, warnings


def brand_theme_payload(
    theme: PresentationThemeData,
    kit_name: str,
    logo_light_url: Optional[str] = None,
    logo_dark_url: Optional[str] = None,
    logo_light_size: Optional[tuple[int, int]] = None,
    logo_dark_size: Optional[tuple[int, int]] = None,
) -> dict[str, Any]:
    """Mesmo formato de ``template_theme_for_presentation``, com source=brand_kit.

    ``logo`` só existe quando o kit tem ao menos um logo: ``light`` é o logo para
    fundo claro e ``dark``, para fundo escuro (mesma convenção do upload).
    ``mode: "element"`` diz que cada slide novo carrega o logo como elemento
    próprio (editável), então a interface não desenha a camada fixa sobre ele;
    ``size`` são as dimensões em px já ajustadas à caixa do logo.
    """
    payload: dict[str, Any] = {
        "name": f"{kit_name or 'Marca'} Theme",
        "description": "Theme generated from the brand kit",
        "data": theme.model_dump(),
        "source": "brand_kit",
    }
    if logo_light_url or logo_dark_url:
        payload["logo"] = {
            "light": logo_light_url,
            "dark": logo_dark_url,
            "mode": "element",
            "size": {
                "light": list(logo_light_size) if logo_light_size else None,
                "dark": list(logo_dark_size) if logo_dark_size else None,
            },
        }
    return payload


# --- Logo como elemento do slide ---------------------------------------------

BRAND_LOGO_ELEMENT_NAME = "brand-logo"
SLIDE_WIDTH = 1280
SLIDE_HEIGHT = 720
LOGO_BOX_WIDTH = 180
LOGO_BOX_HEIGHT = 56
LOGO_MARGIN = 32


def fit_logo_box(width: float, height: float) -> tuple[int, int]:
    """Ajusta (width, height) à caixa 180x56 mantendo a proporção; nunca amplia."""
    if width <= 0 or height <= 0:
        return LOGO_BOX_WIDTH, LOGO_BOX_HEIGHT
    scale = min(LOGO_BOX_WIDTH / width, LOGO_BOX_HEIGHT / height, 1.0)
    return max(1, round(width * scale)), max(1, round(height * scale))


def read_logo_size(path: str) -> Optional[tuple[int, int]]:
    """Dimensões do logo gravado em disco, já ajustadas à caixa; None se ilegível."""
    try:
        with open(path, "rb") as handle:
            head = handle.read(MAX_SVG_LOGO_BYTES + 1)
        kind = detect_logo_format(head)
        if kind == "svg":
            root = ET.fromstring(head)
            width = _svg_length(root.get("width"))
            height = _svg_length(root.get("height"))
            if not (width and height):
                box = (root.get("viewBox") or "").replace(",", " ").split()
                if len(box) == 4:
                    width, height = float(box[2]), float(box[3])
            return fit_logo_box(width, height) if width and height else None
        from io import BytesIO

        from PIL import Image

        with Image.open(BytesIO(head)) as image:
            return fit_logo_box(*image.size)
    except Exception:  # arquivo sumiu ou corrompido: cai na caixa padrão
        return None


def _svg_length(value: Optional[str]) -> Optional[float]:
    match = re.match(r"^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$", value or "")
    return float(match.group(1)) if match else None


def pick_logo_variant(
    background: str, light: Optional[str], dark: Optional[str]
) -> Optional[str]:
    """``light`` (logo para fundo claro) ou ``dark``, pela luminância do fundo."""
    hex_color = _normalize_hex(background) or DEFAULT_BACKGROUND
    is_light = contrast_ratio(hex_color, "#000000") > contrast_ratio(hex_color, "#FFFFFF")
    first, second = ("light", "dark") if is_light else ("dark", "light")
    chosen = {"light": light, "dark": dark}
    if chosen[first]:
        return first
    return second if chosen[second] else None


def brand_logo_element(theme: Any) -> Optional[dict[str, Any]]:
    """Elemento ``image`` do logo para o ``ui`` de um slide, ou None.

    Só para tema ``source: brand_kit`` com ``logo.mode == "element"``. Posição
    padrão: canto inferior direito, a 32 px das bordas, como a camada antiga.
    ``decorative: true`` impede que o conteúdo gerado sobrescreva a imagem.
    """
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return None
    logo = theme.get("logo")
    if not isinstance(logo, dict) or logo.get("mode") != "element":
        return None
    colors = (theme.get("data") or {}).get("colors") or {}
    variant = pick_logo_variant(
        str(colors.get("background") or DEFAULT_BACKGROUND),
        logo.get("light"),
        logo.get("dark"),
    )
    if variant is None:
        return None
    size = (logo.get("size") or {}).get(variant)
    try:
        width, height = int(size[0]), int(size[1])
    except (TypeError, ValueError, IndexError):
        width, height = LOGO_BOX_WIDTH, LOGO_BOX_HEIGHT
    return {
        "type": "image",
        "name": BRAND_LOGO_ELEMENT_NAME,
        "position": {
            "x": SLIDE_WIDTH - LOGO_MARGIN - width,
            "y": SLIDE_HEIGHT - LOGO_MARGIN - height,
        },
        "size": {"width": width, "height": height},
        "data": logo[variant],
        "fit": "contain",
        "decorative": True,
        "is_icon": False,
        "border_radius": {"tl": 0, "tr": 0, "bl": 0, "br": 0},
    }


BRAND_LOGO_COMPONENT_ID = "brand_logo"


def brand_logo_component(theme: Any) -> Optional[dict[str, Any]]:
    """O logo embrulhado em um componente (mesmo formato que o painel Imagens insere).

    O editor (Konva) só lê os ``elements`` da raiz quando o slide não tem
    ``components``; os slides de template têm, então um elemento solto na raiz
    some do canvas. Como componente, o logo aparece e se move como os demais.
    """
    element = brand_logo_element(theme)
    if element is None:
        return None
    return {
        "id": BRAND_LOGO_COMPONENT_ID,
        "description": "Logo da marca",
        "position": dict(element["position"]),
        "elements": [{**element, "position": {"x": 0, "y": 0}}],
    }


def _has_brand_logo(ui: dict[str, Any]) -> bool:
    for component in ui.get("components") or []:
        if isinstance(component, dict) and component.get("id") == BRAND_LOGO_COMPONENT_ID:
            return True
    return any(
        isinstance(item, dict) and item.get("name") == BRAND_LOGO_ELEMENT_NAME
        for item in ui.get("elements") or []
    )


def attach_brand_logo(ui: Any, theme: Any) -> Any:
    """Acrescenta o logo como componente do ``ui`` (só na criação do slide).

    Idempotente: se o slide já tem o logo, não duplica. Não chamar ao
    atualizar um slide existente, senão um logo apagado pelo usuário volta.
    """
    if not isinstance(ui, dict):
        return ui
    component = brand_logo_component(theme)
    if component is None or _has_brand_logo(ui):
        return ui
    components = ui.get("components")
    components = list(components) if isinstance(components, list) else []
    return {**ui, "components": [*components, component]}


# --- Logo -------------------------------------------------------------------


class LogoValidationError(ValueError):
    pass


_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_JPEG_MAGIC = b"\xff\xd8\xff"

_SVG_ALLOWED_TAGS = frozenset(
    {
        "svg", "g", "defs", "title", "desc", "path", "rect", "circle", "ellipse",
        "line", "polyline", "polygon", "text", "tspan", "lineargradient",
        "radialgradient", "stop", "clippath", "mask", "use", "symbol",
    }
)
_SVG_NS = "{http://www.w3.org/2000/svg}"
_XLINK_HREF = "{http://www.w3.org/1999/xlink}href"
_UNSAFE_STYLE = re.compile(r"(javascript:|expression\(|@import|url\(\s*[\"']?(?!#))", re.I)


def detect_logo_format(data: bytes) -> str:
    """Devolve 'png', 'jpeg' ou 'svg'; levanta LogoValidationError caso contrário."""
    if data.startswith(_PNG_MAGIC):
        kind = "png"
    elif data.startswith(_JPEG_MAGIC):
        kind = "jpeg"
    elif b"<svg" in data[:4096].lower():
        kind = "svg"
    else:
        raise LogoValidationError("unsupported logo format")
    limit = MAX_SVG_LOGO_BYTES if kind == "svg" else MAX_RASTER_LOGO_BYTES
    if len(data) > limit:
        raise LogoValidationError("logo file too large")
    return kind


def sanitize_svg(data: bytes) -> bytes:
    """Reescreve o SVG mantendo só tags e atributos seguros.

    Rejeita DTD/entidades (XXE e billion laughs), remove ``on*``, referências
    externas e ``url()`` fora do próprio documento. Tags fora da lista
    (script, foreignObject, image, style, animate...) são descartadas com os
    filhos.
    """
    if len(data) > MAX_SVG_LOGO_BYTES:
        raise LogoValidationError("logo file too large")
    lowered = data.lower()
    if b"<!doctype" in lowered or b"<!entity" in lowered:
        raise LogoValidationError("svg with DTD or entities is not allowed")
    try:
        root = ET.fromstring(data)
    except ET.ParseError as exc:
        raise LogoValidationError("invalid svg") from exc
    if _local_name(root.tag) != "svg":
        raise LogoValidationError("not an svg document")

    _clean_children(root)
    _clean_attributes(root)
    ET.register_namespace("", "http://www.w3.org/2000/svg")
    ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")
    return ET.tostring(root, encoding="utf-8")


def _local_name(tag: Any) -> str:
    return tag.rsplit("}", 1)[-1].lower() if isinstance(tag, str) else ""


def _clean_children(element: ET.Element) -> None:
    for child in list(element):
        if _local_name(child.tag) not in _SVG_ALLOWED_TAGS:
            element.remove(child)
            continue
        _clean_attributes(child)
        _clean_children(child)


def _clean_attributes(element: ET.Element) -> None:
    for name in list(element.attrib):
        value = element.attrib[name]
        local = name.rsplit("}", 1)[-1].lower()
        if local.startswith("on"):
            del element.attrib[name]
        elif local == "href" or name == _XLINK_HREF:
            if not value.strip().startswith("#"):
                del element.attrib[name]
        elif _UNSAFE_STYLE.search(value):
            del element.attrib[name]
