"""Validação do Kit de Marca e conversão kit -> tema de apresentação.

Funções puras (sem banco nem rede) para que as regras de contraste, paleta e
sanitização de logo sejam testáveis isoladamente.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from typing import Any, Literal, Optional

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


LogoPosition = Literal["top_left", "top_right", "bottom_left", "bottom_right"]
LogoSize = Literal["small", "medium", "large"]
LogoScope = Literal["all", "first", "none"]
MAX_FOOTER_LENGTH = 120
MAX_CLOSING_MESSAGE_LENGTH = 80
MAX_CLOSING_CONTACT_LENGTH = 200
MAX_CLOSING_CONTACT_LINES = 3
DEFAULT_CLOSING_MESSAGE = "Obrigado!"


class BrandSlideOptions(BaseModel):
    """Como o kit entra nos slides: logo, rodapé fixo e slide de encerramento.

    Os padrões reproduzem o comportamento anterior (logo médio no canto
    inferior direito de todos os slides, sem rodapé nem encerramento).
    """

    model_config = ConfigDict(extra="forbid")

    logo_position: LogoPosition = "bottom_right"
    logo_size: LogoSize = "medium"
    logo_scope: LogoScope = "all"
    footer_text: Optional[str] = Field(default=None, max_length=MAX_FOOTER_LENGTH)
    closing_slide: bool = False
    closing_message: Optional[str] = Field(
        default=None, max_length=MAX_CLOSING_MESSAGE_LENGTH
    )
    closing_contact: Optional[str] = Field(
        default=None, max_length=MAX_CLOSING_CONTACT_LENGTH
    )

    @field_validator("footer_text", "closing_message", "closing_contact")
    @classmethod
    def _clean_text(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("footer_text", "closing_message")
    @classmethod
    def _single_line(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and ("\n" in value or "\r" in value):
            raise ValueError("must be a single line")
        return value

    @field_validator("closing_contact")
    @classmethod
    def _few_lines(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        lines = [line.strip() for line in value.replace("\r", "").split("\n")]
        lines = [line for line in lines if line]
        if len(lines) > MAX_CLOSING_CONTACT_LINES:
            raise ValueError(f"at most {MAX_CLOSING_CONTACT_LINES} lines")
        return "\n".join(lines) or None

    def to_storage(self) -> Optional[dict[str, Any]]:
        """``None`` quando tudo está no padrão (kits antigos seguem iguais)."""
        data = self.model_dump()
        return None if data == BrandSlideOptions().model_dump() else data


class BrandKitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(default="", max_length=MAX_NAME_LENGTH)
    enabled: bool = True
    colors: BrandColors
    heading_font: Optional[BrandFont] = None
    body_font: Optional[BrandFont] = None
    voice: Optional[str] = Field(default=None, max_length=MAX_VOICE_LENGTH)
    guidelines: Optional[BrandGuidelines] = None
    slide_options: Optional[BrandSlideOptions] = None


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


BRAND_SLIDE_OPTIONS_KEY = "slide_options"
# Fontes que o kit definiu (``heading``/``body``), só as escolhidas pelo
# cliente: ``data.fonts.textFont`` cai em Inter quando não há fonte, e isso não
# pode trocar as fontes do template.
BRAND_SLIDE_FONTS_KEY = "slide_fonts"
# Nome do kit, repetido nos campos ``brand_name`` dos templates (ver
# ``utils/brand_identity.py``).
BRAND_NAME_KEY = "brand_name"
HEADING_MIN_FONT_SIZE = 32


def brand_slide_fonts(theme: Any) -> dict[str, dict[str, str]]:
    """``{"heading": {...}, "body": {...}}`` efetivos; título cai na fonte do corpo."""
    raw = theme.get(BRAND_SLIDE_FONTS_KEY) if isinstance(theme, dict) else None
    if not isinstance(raw, dict) or theme.get("source") != "brand_kit":
        return {}
    fonts: dict[str, dict[str, str]] = {}
    for role in ("heading", "body"):
        font = raw.get(role)
        if isinstance(font, dict) and isinstance(font.get("name"), str) and font["name"]:
            fonts[role] = {"name": font["name"], "url": str(font.get("url") or "")}
    if "heading" not in fonts and "body" in fonts:
        fonts["heading"] = fonts["body"]
    return fonts


def brand_font_map(theme: Any) -> dict[str, str]:
    """``{nome: url}`` das fontes do kit com URL, para ``presentation.fonts``."""
    return {
        font["name"]: font["url"]
        for font in brand_slide_fonts(theme).values()
        if font.get("url")
    }


def _set_text_family(element: dict[str, Any], family: str) -> dict[str, Any]:
    updated = dict(element)
    if isinstance(element.get("font"), dict):
        updated["font"] = {**element["font"], "family": family}
    runs = element.get("runs")
    if isinstance(runs, list):
        updated["runs"] = [
            {**run, "font": {**run.get("font", {}), "family": family}}
            if isinstance(run, dict) and isinstance(run.get("font", {}), dict)
            else run
            for run in runs
        ]
    return updated


def _text_size(element: dict[str, Any]) -> float:
    sizes = []
    font = element.get("font")
    if isinstance(font, dict) and isinstance(font.get("size"), (int, float)):
        sizes.append(font["size"])
    for run in element.get("runs") or []:
        run_font = run.get("font") if isinstance(run, dict) else None
        if isinstance(run_font, dict) and isinstance(run_font.get("size"), (int, float)):
            sizes.append(run_font["size"])
    return max(sizes, default=0)


def _apply_fonts_to_tree(node: Any, fonts: dict[str, dict[str, str]]) -> Any:
    if isinstance(node, list):
        return [_apply_fonts_to_tree(item, fonts) for item in node]
    if not isinstance(node, dict):
        return node
    updated = {
        key: (_apply_fonts_to_tree(value, fonts) if key in ("components", "elements", "children") else value)
        for key, value in node.items()
    }
    if node.get("type") == "text":
        role = "heading" if _text_size(node) >= HEADING_MIN_FONT_SIZE else "body"
        font = fonts.get(role)
        if font:
            updated = _set_text_family(updated, font["name"])
    return updated


def apply_brand_fonts(ui: Any, theme: Any) -> Any:
    """Troca a família dos textos do slide pelas fontes do kit.

    Textos de 32 px ou mais (títulos, destaques, números grandes) recebem a
    fonte de títulos; os demais, a do corpo. Sem fonte no kit, nada muda.
    Peso, tamanho, cor e itálico do template são mantidos.
    """
    if not isinstance(ui, dict):
        return ui
    fonts = brand_slide_fonts(theme)
    if not fonts:
        return ui
    return _apply_fonts_to_tree(ui, fonts)


def brand_slide_options(theme: Any) -> BrandSlideOptions:
    """Opções gravadas no tema do kit; padrão quando ausentes ou inválidas."""
    raw = theme.get(BRAND_SLIDE_OPTIONS_KEY) if isinstance(theme, dict) else None
    if isinstance(raw, dict):
        try:
            return BrandSlideOptions(**raw)
        except ValueError:
            pass
    return BrandSlideOptions()


def brand_theme_payload(
    theme: PresentationThemeData,
    kit_name: str,
    logo_light_url: Optional[str] = None,
    logo_dark_url: Optional[str] = None,
    logo_light_size: Optional[tuple[int, int]] = None,
    logo_dark_size: Optional[tuple[int, int]] = None,
    slide_options: Optional[dict[str, Any]] = None,
    heading_font: Optional[BrandFont] = None,
    body_font: Optional[BrandFont] = None,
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
    if isinstance(kit_name, str) and kit_name.strip():
        payload[BRAND_NAME_KEY] = kit_name.strip()
    if slide_options:
        payload[BRAND_SLIDE_OPTIONS_KEY] = BrandSlideOptions(**slide_options).model_dump()
    slide_fonts = {
        role: font.model_dump()
        for role, font in (("heading", heading_font), ("body", body_font))
        if font is not None
    }
    if slide_fonts:
        payload[BRAND_SLIDE_FONTS_KEY] = slide_fonts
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
# IA-1G: largura até 25% do slide; altura até 8% na capa e no encerramento e 5% nos internos.
LOGO_BOX_WIDTH = 320
LOGO_BOX_HEIGHT = 56
LOGO_CONTENT_HEIGHT = 36
LOGO_MARGIN = 32
# "large" não passa do limite.
LOGO_SIZE_SCALE = {"small": 2 / 3, "medium": 1.0, "large": 1.0}


def fit_logo_box(
    width: float, height: float, max_height: int = LOGO_BOX_HEIGHT
) -> tuple[int, int]:
    """Ajusta (width, height) à caixa 320x``max_height`` mantendo a proporção; nunca amplia."""
    if width <= 0 or height <= 0:
        return LOGO_BOX_WIDTH, max_height
    scale = min(LOGO_BOX_WIDTH / width, max_height / height, 1.0)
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


def pick_closing_logo(
    background: str, light: Optional[str], dark: Optional[str]
) -> tuple[Optional[str], bool]:
    """(variante, precisa de base clara) para o encerramento (IA-1J).

    Fundo escuro ou colorido pede o logo claro; sem ele, o logo escuro vai sobre uma base.
    Só fundo quase branco recebe o logo escuro direto.
    """
    hex_color = _normalize_hex(background) or DEFAULT_BACKGROUND
    if contrast_ratio(hex_color, "#FFFFFF") < 1.5:
        return ("light" if light else "dark" if dark else None), False
    if dark:
        return "dark", False
    return ("light", True) if light else (None, False)


def brand_logo_element(theme: Any, cover: bool = False) -> Optional[dict[str, Any]]:
    """Elemento ``image`` do logo para o ``ui`` de um slide, ou None.

    Só para tema ``source: brand_kit`` com ``logo.mode == "element"``. Na capa fica no
    canto superior esquerdo; nos internos, no canto do kit (padrão: inferior direito).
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
    options = brand_slide_options(theme)
    scale = LOGO_SIZE_SCALE[options.logo_size]
    width, height = fit_logo_box(width, height, LOGO_BOX_HEIGHT if cover else LOGO_CONTENT_HEIGHT)
    width, height = max(1, round(width * scale)), max(1, round(height * scale))
    vertical, horizontal = ("top_left" if cover else options.logo_position).split("_")
    return {
        "type": "image",
        "name": BRAND_LOGO_ELEMENT_NAME,
        "position": {
            "x": LOGO_MARGIN if horizontal == "left" else SLIDE_WIDTH - LOGO_MARGIN - width,
            "y": LOGO_MARGIN if vertical == "top" else SLIDE_HEIGHT - LOGO_MARGIN - height,
        },
        "size": {"width": width, "height": height},
        "data": logo[variant],
        "fit": "contain",
        "decorative": True,
        "is_icon": False,
        "border_radius": {"tl": 0, "tr": 0, "bl": 0, "br": 0},
    }


BRAND_LOGO_COMPONENT_ID = "brand_logo"


def brand_logo_component(theme: Any, cover: bool = False) -> Optional[dict[str, Any]]:
    """O logo embrulhado em um componente (mesmo formato que o painel Imagens insere).

    O editor (Konva) só lê os ``elements`` da raiz quando o slide não tem
    ``components``; os slides de template têm, então um elemento solto na raiz
    some do canvas. Como componente, o logo aparece e se move como os demais.
    """
    element = brand_logo_element(theme, cover)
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


BRAND_FOOTER_COMPONENT_ID = "brand_footer"
BRAND_FOOTER_ELEMENT_NAME = "brand-footer"
FOOTER_HEIGHT = 20
FOOTER_FONT_SIZE = 12
FOOTER_GAP = 16


def _theme_colors(theme: Any) -> dict[str, Any]:
    return ((theme.get("data") or {}).get("colors") or {}) if isinstance(theme, dict) else {}


def _theme_font_name(theme: Any, role: str = "body") -> Optional[str]:
    """Fonte do kit para o papel (``body``/``heading``), ou a do tema."""
    font = brand_slide_fonts(theme).get(role)
    if font:
        return font["name"]
    if not isinstance(theme, dict):
        return None
    text_font = ((theme.get("data") or {}).get("fonts") or {}).get("textFont") or {}
    return text_font.get("name") or None


def _text_element(
    name: str,
    text: str,
    *,
    x: float,
    y: float,
    width: float,
    height: float,
    size: float,
    color: str,
    family: Optional[str],
    align: str,
    bold: bool = False,
    decorative: bool = True,
) -> dict[str, Any]:
    font: dict[str, Any] = {"size": size, "color": color, "bold": bold}
    if family:
        font["family"] = family
    return {
        "type": "text",
        "name": name,
        "position": {"x": x, "y": y},
        "size": {"width": width, "height": height},
        "rotation": 0,
        "font": dict(font),
        "alignment": {"horizontal": align, "vertical": "middle"},
        "runs": [{"text": text, "font": dict(font)}],
        "decorative": decorative,
    }


def brand_footer_component(theme: Any) -> Optional[dict[str, Any]]:
    """Rodapé fixo do kit no pé do slide, do lado oposto ao logo quando ele está embaixo."""
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return None
    options = brand_slide_options(theme)
    if not options.footer_text:
        return None
    colors = _theme_colors(theme)
    color = str(colors.get("background_text") or "#000000")
    logo_box = 0
    logo_left = False
    if options.logo_scope != "none" and options.logo_position.startswith("bottom"):
        logo_box = round(LOGO_BOX_WIDTH * LOGO_SIZE_SCALE[options.logo_size]) + FOOTER_GAP
        logo_left = options.logo_position == "bottom_left"
    width = SLIDE_WIDTH - 2 * LOGO_MARGIN - logo_box
    x = LOGO_MARGIN + (logo_box if logo_left else 0)
    y = SLIDE_HEIGHT - LOGO_MARGIN - FOOTER_HEIGHT
    element = _text_element(
        BRAND_FOOTER_ELEMENT_NAME,
        options.footer_text,
        x=0,
        y=0,
        width=width,
        height=FOOTER_HEIGHT,
        size=FOOTER_FONT_SIZE,
        color=color,
        family=_theme_font_name(theme),
        align="right" if logo_left else "left",
    )
    return {
        "id": BRAND_FOOTER_COMPONENT_ID,
        "description": "Rodapé da marca",
        "position": {"x": x, "y": y},
        "elements": [element],
    }


def _has_component(ui: dict[str, Any], component_id: str) -> bool:
    return any(
        isinstance(component, dict) and component.get("id") == component_id
        for component in ui.get("components") or []
    )


def attach_brand_elements(ui: Any, theme: Any, slide_index: Optional[int] = None) -> Any:
    """Fontes, logo e rodapé do kit num slide recém-criado.

    ``logo_scope``: ``all`` (todos), ``first`` (só o slide de índice 0) ou
    ``none``. O rodapé vale para todos os slides. Idempotente; não chamar ao
    atualizar um slide, senão um elemento apagado pelo usuário volta.
    """
    if not isinstance(ui, dict):
        return ui
    ui = apply_brand_fonts(ui, theme)
    options = brand_slide_options(theme)
    # A capa sempre leva o logo (IA-1B); nos demais vale o escopo salvo no kit.
    wants_logo = slide_index == 0 or options.logo_scope == "all"
    if wants_logo:
        ui = attach_brand_logo(ui, theme, cover=slide_index == 0)
    footer = brand_footer_component(theme)
    if footer is not None and not _has_component(ui, BRAND_FOOTER_COMPONENT_ID):
        components = ui.get("components")
        components = list(components) if isinstance(components, list) else []
        ui = {**ui, "components": [*components, footer]}
    return ui


BRAND_CLOSING_SLIDE_NAME = "brand-closing"


def brand_closing_slide_ui(theme: Any) -> Optional[dict[str, Any]]:
    """``ui`` do slide de encerramento (layout em branco), ou None se desligado.

    Fundo na cor principal do kit, logo centralizado (a variante que contrasta
    com essa cor), mensagem e contato. Textos editáveis no editor.
    """
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return None
    # Encerramento é sempre incluído (IA-1B): ``closing_slide`` só existe por
    # compatibilidade com kits já salvos e não desliga mais o slide.
    options = brand_slide_options(theme)
    colors = _theme_colors(theme)
    primary = str(colors.get("primary") or "#000000")
    from utils.text_contrast import readable_text_on

    text_color = readable_text_on(primary)  # IA-1E, item 4: texto claro quando o branco passa de 4,5:1
    family = _theme_font_name(theme)
    elements: list[dict[str, Any]] = [
        {
            "type": "vector",
            "shape": "polygon",
            "points": [
                {"x": 0, "y": 0},
                {"x": SLIDE_WIDTH, "y": 0},
                {"x": SLIDE_WIDTH, "y": SLIDE_HEIGHT},
                {"x": 0, "y": SLIDE_HEIGHT},
            ],
            "closed": True,
            "fill": {"color": primary},
            "decorative": True,
        }
    ]
    logo = theme.get("logo") if isinstance(theme.get("logo"), dict) else {}
    variant, plate = pick_closing_logo(primary, logo.get("light"), logo.get("dark"))
    top = 250
    if variant is not None:
        size = (logo.get("size") or {}).get(variant)
        try:
            width, height = int(size[0]), int(size[1])
        except (TypeError, ValueError, IndexError):
            width, height = LOGO_BOX_WIDTH, LOGO_BOX_HEIGHT
        width, height = fit_logo_box(width, height)
        if plate:
            left = (SLIDE_WIDTH - width) / 2 - 24
            upper = 200 - height / 2 - 16
            right, lower = left + width + 48, upper + height + 32
            elements.append(
                {
                    "type": "vector",
                    "shape": "polygon",
                    "points": [
                        {"x": left, "y": upper},
                        {"x": right, "y": upper},
                        {"x": right, "y": lower},
                        {"x": left, "y": lower},
                    ],
                    "closed": True,
                    "fill": {"color": "#FFFFFF"},
                    "decorative": True,
                }
            )
        elements.append(
            {
                "type": "image",
                "name": BRAND_LOGO_ELEMENT_NAME,
                "position": {"x": (SLIDE_WIDTH - width) / 2, "y": 200 - height / 2},
                "size": {"width": width, "height": height},
                "data": logo[variant],
                "fit": "contain",
                "decorative": True,
                "is_icon": False,
                "border_radius": {"tl": 0, "tr": 0, "bl": 0, "br": 0},
            }
        )
        top = 300
    text_width = SLIDE_WIDTH - 2 * 120
    elements.append(
        _text_element(
            "closing_message",
            options.closing_message or DEFAULT_CLOSING_MESSAGE,
            x=120,
            y=top,
            width=text_width,
            height=90,
            size=56,
            color=text_color,
            family=_theme_font_name(theme, "heading"),
            align="center",
            bold=True,
            decorative=False,
        )
    )
    if options.closing_contact:
        elements.append(
            _text_element(
                "closing_contact",
                options.closing_contact,
                x=120,
                y=top + 110,
                width=text_width,
                height=110,
                size=22,
                color=text_color,
                family=family,
                align="center",
                decorative=False,
            )
        )
    return {
        "id": BRAND_CLOSING_SLIDE_NAME,
        "description": "Slide de encerramento da marca",
        "background": primary,
        "components": [],
        "elements": elements,
    }


def attach_brand_logo(ui: Any, theme: Any, cover: bool = False) -> Any:
    """Acrescenta o logo como componente do ``ui`` (só na criação do slide).

    Idempotente: se o slide já tem o logo, não duplica. Não chamar ao
    atualizar um slide existente, senão um logo apagado pelo usuário volta.
    """
    if not isinstance(ui, dict):
        return ui
    component = brand_logo_component(theme, cover)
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

    _inline_class_styles(root)
    _clean_children(root)
    _clean_attributes(root)
    ET.register_namespace("", "http://www.w3.org/2000/svg")
    ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")
    return ET.tostring(root, encoding="utf-8")


_CSS_RULE = re.compile(r"([^{}]+)\{([^{}]*)\}")
_CLASS_SELECTOR = re.compile(r"^\.([A-Za-z_][\w-]*)$")


def _inline_class_styles(root: ET.Element) -> None:
    """Copia para o ``style`` de cada elemento as regras ``.classe{...}`` do ``<style>`` do SVG.

    Muitos logos (exportados do Illustrator, por exemplo) pintam com classes (``.cls-1{fill:#d3423d}``).
    Como ``<style>`` é descartado na limpeza, sem esta etapa as formas perderiam a cor e o logo
    ficaria todo preto. Só seletores simples de classe entram; o resto é ignorado.
    """
    rules: dict[str, str] = {}
    for element in root.iter():
        if _local_name(element.tag) != "style" or not element.text:
            continue
        css = re.sub(r"/\*.*?\*/", "", element.text, flags=re.S)
        for selectors, body in _CSS_RULE.findall(css):
            if _UNSAFE_STYLE.search(body):
                continue
            for selector in selectors.split(","):
                match = _CLASS_SELECTOR.match(selector.strip())
                if match:
                    declarations = body.strip().strip(";")
                    if declarations:
                        previous = rules.get(match.group(1))
                        rules[match.group(1)] = f"{previous};{declarations}" if previous else declarations
    if not rules:
        return
    for element in root.iter():
        classes = (element.attrib.get("class") or "").split()
        inherited = ";".join(rules[name] for name in classes if name in rules)
        if inherited:
            own = element.attrib.get("style", "").strip().strip(";")
            element.set("style", f"{inherited};{own}" if own else inherited)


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


MAX_LOGO_SIDE_PX = 4096


def validate_raster_logo(content: bytes, kind: str) -> None:
    """PNG/JPEG íntegro, do formato declarado e com até 4096 px no maior lado."""
    from io import BytesIO

    from PIL import Image

    expected = {"png": "PNG", "jpeg": "JPEG"}[kind]
    try:
        with Image.open(BytesIO(content)) as image:
            if image.format != expected:
                raise LogoValidationError("logo content does not match its format")
            width, height = image.size
            if max(width, height) > MAX_LOGO_SIDE_PX:
                raise LogoValidationError("logo dimensions too large")
            image.verify()
    except LogoValidationError:
        raise
    except Exception as exc:  # PIL levanta vários tipos para arquivo inválido
        raise LogoValidationError("invalid logo image") from exc
