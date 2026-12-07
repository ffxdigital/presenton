"""Aplica o Kit de Marca do usuário à geração de apresentações.

Atrás da flag ``PRESENTON_BRAND_KIT=1`` (desligada por padrão). Cores e fonte
entram no tema por código (determinístico); só o tom de voz vai ao prompt.
"""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from api.v1.auth.context import get_current_owner_id
from models.sql.brand_kit import BrandKit
from utils.asset_directory_utils import filesystem_image_path_to_app_data_url
from utils.brand_kit import (
    BrandColors,
    BrandFont,
    brand_theme_payload,
    build_brand_theme,
)

BRAND_VOICE_HEADING = "Diretrizes de marca (tom de voz e regras de redação):"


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

    body_font = BrandFont(**kit.body_font) if kit.body_font else None
    theme, _warnings = build_brand_theme(BrandColors(**kit.colors), body_font)
    font = (
        {body_font.name: body_font.url} if body_font and body_font.url else None
    )
    def logo_url(path: Optional[str]) -> Optional[str]:
        return filesystem_image_path_to_app_data_url(path) if path else None

    return BrandKitApplication(
        theme=brand_theme_payload(
            theme,
            kit.name,
            logo_url(kit.logo_light_path),
            logo_url(kit.logo_dark_path),
        ),
        font=font,
        voice=kit.voice,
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
    return application.theme, fonts


def brand_font_from_theme(theme: Any) -> Optional[dict[str, str]]:
    """Fonte do kit já gravada em ``presentation.theme`` (usada no /prepare)."""
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return None
    font = ((theme.get("data") or {}).get("fonts") or {}).get("textFont") or {}
    name, url = font.get("name"), font.get("url")
    return {name: url} if name and url else None


def merge_brand_voice(
    instructions: Optional[str], application: Optional[BrandKitApplication]
) -> Optional[str]:
    if application is None or not application.voice:
        return instructions
    block = f"{BRAND_VOICE_HEADING}\n{application.voice}"
    base = (instructions or "").strip()
    return f"{base}\n\n{block}" if base else block
