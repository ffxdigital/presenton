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
    BrandColors,
    BrandFont,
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
    theme, _warnings = build_brand_theme(BrandColors(**kit.colors), body_font)
    font = (
        {body_font.name: body_font.url} if body_font and body_font.url else None
    )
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
        ),
        font=font,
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


def brand_font_from_theme(theme: Any) -> Optional[dict[str, str]]:
    """Fonte do kit já gravada em ``presentation.theme`` (usada no /prepare)."""
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return None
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
