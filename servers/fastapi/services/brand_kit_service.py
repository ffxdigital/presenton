"""Aplica o Kit de Marca do usuário à geração de apresentações.

Atrás da flag ``PRESENTON_BRAND_KIT=1`` (desligada por padrão). Cores e fonte
entram no tema por código (determinístico); só o tom de voz e as diretrizes de
conteúdo (empresa, slogan, público, termos) vão ao prompt.
"""

from __future__ import annotations

import os
import re
import uuid
from dataclasses import dataclass
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from api.v1.auth.context import get_current_owner_id, get_current_owner_is_admin
from models.sql.brand_kit import BrandKit
from utils.asset_directory_utils import filesystem_image_path_to_app_data_url
from utils.brand_kit import (
    BRAND_NAME_KEY,
    BrandColors,
    BrandFont,
    brand_font_map,
    brand_slide_fonts,
    brand_slide_options,
    brand_guidelines_lines,
    brand_theme_payload,
    build_brand_theme,
    read_logo_size,
)

BRAND_VOICE_HEADING = "Diretrizes de marca (tom de voz e regras de redação):"

# Chave, dentro do tema do kit, com a paleta do template escolhido. O editor e a
# exportação usam as duas paletas para trocar as cores fixas dos layouts pelas
# do kit (ver ``servers/nextjs/lib/brand-recolor.ts``).
TEMPLATE_PALETTE_KEY = "template_colors"
_HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


def template_palette_from_theme(template_theme: Any) -> Optional[dict[str, str]]:
    """Cores do tema do template (``{"primary": "#213ebb", ...}``) ou ``None``."""
    data = template_theme.get("data") if isinstance(template_theme, dict) else None
    colors = data.get("colors") if isinstance(data, dict) else None
    if not isinstance(colors, dict):
        return None
    palette = {
        key: value.lower()
        for key, value in colors.items()
        if isinstance(key, str) and isinstance(value, str) and _HEX_COLOR.match(value)
    }
    return palette or None


def attach_template_palette(
    brand_theme: Optional[dict[str, Any]], template_theme: Any
) -> Optional[dict[str, Any]]:
    """Acrescenta a paleta do template ao tema do kit, sem alterar o original.

    Só atua em tema com ``source == "brand_kit"`` e quando o template tem
    paleta; nos demais casos devolve o tema como veio.
    """
    if not isinstance(brand_theme, dict) or brand_theme.get("source") != "brand_kit":
        return brand_theme
    palette = template_palette_from_theme(template_theme)
    if palette is None:
        return brand_theme
    return {**brand_theme, TEMPLATE_PALETTE_KEY: palette}


def brand_kit_enabled() -> bool:
    return os.getenv("PRESENTON_BRAND_KIT", "").strip() == "1"


async def get_owner_brand_kit(
    sql_session: AsyncSession, owner_id: uuid.UUID
) -> Optional[BrandKit]:
    result = await sql_session.execute(
        select(BrandKit).where(BrandKit.owner_id == owner_id)
    )
    return result.scalars().first()


@dataclass(frozen=True)
class BrandKitApplication:
    theme: dict[str, Any]
    font: Optional[dict[str, str]]
    voice: Optional[str]
    guidelines: Optional[dict[str, Any]] = None


async def owner_can_use_brand_kit(
    sql_session: AsyncSession, owner_id: Optional[uuid.UUID]
) -> bool:
    """O Kit de Marca é recurso dos planos pagos (ver `services/billing/wallet.py`)."""
    from services.billing.enforcement import owner_has_feature

    return await owner_has_feature(
        sql_session, owner_id, "brand_kit", is_admin=get_current_owner_is_admin()
    )


async def resolve_brand_kit_application(
    sql_session: AsyncSession, use_brand_kit: bool = True
) -> Optional[BrandKitApplication]:
    """Devolve o que aplicar, ou None quando a geração deve seguir sem kit."""
    if not use_brand_kit or not brand_kit_enabled():
        return None
    owner_id = get_current_owner_id()
    if owner_id is None:
        return None
    kit = await get_owner_brand_kit(sql_session, owner_id)
    if kit is None or not kit.enabled:
        return None
    # Quem saiu do plano pago guarda o kit, mas a geração deixa de aplicá-lo.
    if not await owner_can_use_brand_kit(sql_session, owner_id):
        return None

    body_font = BrandFont(**kit.body_font) if kit.body_font else None
    heading_font = BrandFont(**kit.heading_font) if kit.heading_font else None
    theme, _warnings = build_brand_theme(BrandColors(**kit.colors), body_font)
    def logo_url(path: Optional[str]) -> Optional[str]:
        return filesystem_image_path_to_app_data_url(path) if path else None

    def logo_size(path: Optional[str]) -> Optional[tuple[int, int]]:
        return read_logo_size(path) if path else None

    return BrandKitApplication(
        theme=brand_theme_payload(
            theme,
            kit.name,
            logo_url(kit.logo_light_path),
            logo_url(kit.logo_dark_path),
            logo_size(kit.logo_light_path),
            logo_size(kit.logo_dark_path),
            kit.slide_options,
            heading_font=heading_font,
            body_font=body_font,
        ),
        font=brand_font_map_from_fonts(heading_font, body_font),
        voice=kit.voice,
        guidelines=kit.guidelines,
    )


def apply_brand_theme_and_fonts(
    template_theme: Optional[dict[str, Any]],
    template_fonts: Optional[dict[str, str]],
    application: Optional[BrandKitApplication],
) -> tuple[Optional[dict[str, Any]], Optional[dict[str, str]]]:
    """O kit vence o tema do template; a fonte dele se soma às do template."""
    if application is None:
        return template_theme, template_fonts
    fonts = template_fonts
    if application.font:
        fonts = {**(template_fonts or {}), **application.font}
    return attach_template_palette(application.theme, template_theme), fonts


def brand_font_map_from_fonts(
    heading_font: Optional[BrandFont], body_font: Optional[BrandFont]
) -> Optional[dict[str, str]]:
    """``{nome: url}`` das fontes do kit com URL (títulos e corpo), ou None."""
    fonts = {
        font.name: font.url for font in (heading_font, body_font) if font and font.url
    }
    return fonts or None


def brand_font_from_theme(theme: Any) -> Optional[dict[str, str]]:
    """Fontes do kit já gravadas em ``presentation.theme`` (usadas no /prepare).

    Lê ``slide_fonts`` (títulos e corpo); temas gravados antes disso só têm a
    fonte do corpo em ``data.fonts.textFont``.
    """
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return None
    fonts = brand_font_map(theme)
    if fonts:
        return fonts
    font = ((theme.get("data") or {}).get("fonts") or {}).get("textFont") or {}
    name, url = font.get("name"), font.get("url")
    return {name: url} if name and url else None


def brand_prompt_block(application: Optional[BrandKitApplication]) -> Optional[str]:
    """Bloco do prompt com o tom de voz e as diretrizes; None se não há nada."""
    if application is None:
        return None
    lines: list[str] = []
    if application.voice:
        lines.append(application.voice)
    lines.extend(brand_guidelines_lines(application.guidelines))
    if not lines:
        return None
    return "\n".join([BRAND_VOICE_HEADING, *lines])


def merge_brand_voice(
    instructions: Optional[str], application: Optional[BrandKitApplication]
) -> Optional[str]:
    block = brand_prompt_block(application)
    if block is None:
        return instructions
    base = (instructions or "").strip()
    return f"{base}\n\n{block}" if base else block


GENERATION_RULES_HEADING = "GENERATION RULES (authoritative)"


def generation_rules_block(application: Optional[BrandKitApplication]) -> str:
    """Regras curtas para a IA geradora (IA-1C, D1 a D6). Valem com ou sem Kit de marca."""
    lines = [
        GENERATION_RULES_HEADING,
        "- Every presentation has a cover slide and a closing slide. Never ask the user about them.",
        "- Table of contents: follow the Include Table Of Contents setting; do not mention or ask about it.",
        "- Logo: when a brand logo is provided it must appear on the cover and on the closing slide; "
        "elsewhere place it as each layout suggests. Everything stays editable.",
        "- Footer: never write a footer, page number or credit line into slides. The app adds a footer "
        "message, identical on every slide, only when the user wrote one.",
        "- Closing slide content is yours to decide for the case: a call to action to send a message when the "
        "situation asks for action; the contacts when they deserve it; a question or a punchy closing line "
        "when it fits. Always editable. Never invent contact details: use only what the user wrote, "
        "attached or the website provided.",
        "- Element colors (charts, tables and other details): use the brand element colors in the order "
        "Color 1 to Color 6 when they are provided.",
    ]
    if application is not None:
        lines.append(
            "- The app appends the brand closing slide at the end; do not generate another closing slide."
        )
    return "\n".join(lines)


def merge_generation_rules(
    instructions: Optional[str], application: Optional[BrandKitApplication]
) -> Optional[str]:
    block = generation_rules_block(application)
    base = (instructions or "").strip()
    if GENERATION_RULES_HEADING in base:
        return instructions
    return f"{base}\n\n{block}" if base else block


BRAND_IDENTITY_HEADING = "MANDATORY BRAND IDENTITY (authoritative)"
_THEME_COLOR_ROLES = (
    ("primary", "Primary (accents, key shapes, headline emphasis)"),
    ("background", "Background (slide canvas)"),
    ("background_text", "Text on the background"),
    ("primary_text", "Text on primary-colored shapes"),
    ("card", "Card / surface"),
    ("stroke", "Strokes and dividers"),
)
_PROMPT_FONT_NAME = re.compile(r"^[\w .\-]{1,100}$")
# Área que o editor reserva ao logo (``BrandLogoOverlay``): caixa de 180x56 px
# (escalada pelo tamanho do kit; 1,5x na capa e no último slide) a 32 px das bordas,
# no canto escolhido no kit.
_LOGO_BOX = (180, 56)
_LOGO_MARGIN = 32
_LOGO_SIZE_SCALE = {"small": 2 / 3, "medium": 1.0, "large": 4 / 3}
_LOGO_HIGHLIGHT_SCALE = 1.5


def _logo_reserved_area(theme: dict[str, Any]) -> Optional[str]:
    """Descrição da área do logo para o prompt, ou None quando o kit desliga o logo."""
    options = brand_slide_options(theme)
    if options.logo_scope == "none":
        return None
    corner = options.logo_position.replace("_", "-")
    scale = _LOGO_SIZE_SCALE[options.logo_size]

    def area(factor: float) -> str:
        width = round(_LOGO_BOX[0] * scale * factor) + _LOGO_MARGIN
        height = round(_LOGO_BOX[1] * scale * factor) + _LOGO_MARGIN
        return f"{width}x{height} px"

    if options.logo_scope == "first":
        return f"{corner} corner of the FIRST slide only (about {area(_LOGO_HIGHLIGHT_SCALE)} from the edges)"
    return (
        f"{corner} corner of every slide (about {area(1.0)} from the edges; "
        f"about {area(_LOGO_HIGHLIGHT_SCALE)} on the first and the last slide)"
    )


def brand_identity_prompt_block(theme: Any) -> str:
    """Bloco de identidade visual obrigatória para o prompt do modo Inteligente.

    Sai de ``presentation.theme`` do kit (``source == "brand_kit"``): paleta por
    papel, fontes de título e corpo, e a área do logo. Só entram valores que
    passam na validação (hex de 6 dígitos, nome de fonte seguro); sem kit,
    devolve ``""``.
    """
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return ""
    data = theme.get("data")
    colors = data.get("colors") if isinstance(data, dict) else None
    if not isinstance(colors, dict):
        colors = {}

    def hex_of(key: str) -> Optional[str]:
        value = colors.get(key)
        return value.upper() if isinstance(value, str) and _HEX_COLOR.match(value) else None

    lines = [
        BRAND_IDENTITY_HEADING,
        (
            "This is the client's brand. It overrides the palette and "
            "typography of any style or template reference. Use only these "
            "colors for brand surfaces, text, shapes and charts; neutral "
            "tints of them are fine, new brand hues are not."
        ),
    ]
    palette = [
        f"- {label}: {hex_of(key)}"
        for key, label in _THEME_COLOR_ROLES
        if hex_of(key)
    ]
    if not palette:
        return ""
    lines.extend(palette)
    series = [hex_of(f"graph_{index}") for index in range(10)]
    series = [color for color in series if color]
    if series:
        lines.append("- Chart and accent series, in this order: " + ", ".join(series))

    fonts = brand_slide_fonts(theme)
    if fonts:
        heading = fonts.get("heading", {}).get("name", "")
        body = fonts.get("body", {}).get("name", "")
        named = [
            (role, name)
            for role, name in (("Headings", heading), ("Body text", body))
            if name and _PROMPT_FONT_NAME.fullmatch(name)
        ]
        if named:
            lines.append(
                "Fonts (brand fonts are always available, even if absent from "
                "the available-fonts list): "
                + "; ".join(f'{role}: font-family "{name}"' for role, name in named)
                + ". Use no other font family."
            )

    brand_name = theme.get(BRAND_NAME_KEY)
    if isinstance(brand_name, str) and brand_name.strip():
        lines.append(f"Brand name: {' '.join(brand_name.split())[:80]}")

    logo = theme.get("logo")
    if isinstance(logo, dict) and (logo.get("light") or logo.get("dark")):
        reserved = _logo_reserved_area(theme)
        if reserved is not None:
            lines.append(
                "Logo: the editor overlays the client's logo automatically in the "
                f"{reserved}. Do not draw a logo or brand mark yourself and keep "
                "that area free of text and key content."
            )
        else:
            lines.append(
                "Logo: the client chose not to show the logo on slides. "
                "Do not draw a logo or brand mark yourself."
            )
    return "\n".join(lines)


_SECTION_ROOT = re.compile(r"^(\s*<section\b)([^>]*)(>)", re.I)
_STYLE_ATTR = re.compile(r"""\bstyle\s*=\s*(["'])(.*?)\1""", re.I | re.S)


def ensure_brand_body_font(html: str, theme: Any) -> str:
    """Garante a fonte do corpo do kit no `<section>` raiz de um slide do modo Inteligente.

    O prompt manda usar a fonte da marca, mas o modelo às vezes não escreve nenhum
    `font-family` e o slide cai na fonte padrão. Sem fonte no raiz, entra
    `font-family:'<corpo>'` no `style` dele; elementos com fonte própria continuam
    valendo. Sem kit ou com nome de fonte inválido, devolve o HTML como veio.
    """
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return html
    fonts = brand_slide_fonts(theme) or {}
    family = ((fonts.get("body") or fonts.get("heading") or {}).get("name") or "").strip()
    root = _SECTION_ROOT.match(html or "")
    if not family or not _PROMPT_FONT_NAME.fullmatch(family) or root is None:
        return html
    attributes = root.group(2)
    style = _STYLE_ATTR.search(attributes)
    if re.search(r"font-family|font-\[", attributes, re.I):
        return html
    declaration = f"font-family:'{family}',sans-serif"
    if style:
        merged = f"{style.group(2).rstrip().rstrip(';')};{declaration}" if style.group(2).strip() else declaration
        attributes = attributes[: style.start()] + f"style={style.group(1)}{merged}{style.group(1)}" + attributes[style.end():]
    else:
        attributes = f'{attributes} style="{declaration}"'
    return f"{root.group(1)}{attributes}{root.group(3)}{html[root.end():]}"
