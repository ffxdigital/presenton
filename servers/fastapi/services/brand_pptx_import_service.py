"""Importa uma sugestão de Kit de Marca a partir de um arquivo .pptx.

Cores, fontes, nome e logo saem de ``utils.brand_pptx_import`` (leitura do
pacote, sem rede). O texto dos slides vai para a IA configurada, que sugere tom
de voz e diretrizes; se a IA falhar ou demorar, a importação segue sem essa
parte. Nada é salvo: a tela /marca aplica a sugestão no formulário.
"""

from __future__ import annotations

import asyncio
import base64
import logging
import posixpath
from typing import Any, Optional

from services.brand_import_service import logo_variant, validated_logo
from utils.brand_pptx_import import PptxBrandData, extract_pptx_brand

LOGGER = logging.getLogger(__name__)

AI_TIMEOUT_SECONDS = 30.0
# Pouco texto não diz nada sobre o tom; nem chama a IA.
MIN_TEXT_FOR_AI = 200


def _logo(data: PptxBrandData) -> Optional[dict[str, str]]:
    for path, content in data.logo_candidates:
        valid = validated_logo(content)
        if valid:
            kind, cleaned = valid
            return {
                "format": kind,
                "data_base64": base64.b64encode(cleaned).decode("ascii"),
                "variant": logo_variant(cleaned, kind),
                "source_url": posixpath.basename(path),
            }
    return None


async def _default_ai(slides_text: str) -> dict[str, Any]:
    from services.configured_llm import resolve_configured_llm
    from utils.llm_calls.suggest_brand_guidelines import suggest_brand_guidelines

    resolved = await asyncio.to_thread(resolve_configured_llm)
    return await suggest_brand_guidelines(resolved.client, resolved.model, slides_text)


async def _ai_suggestion(slides_text: str, ai) -> Optional[dict[str, Any]]:
    if len(slides_text.strip()) < MIN_TEXT_FOR_AI:
        return None
    try:
        return await asyncio.wait_for((ai or _default_ai)(slides_text), timeout=AI_TIMEOUT_SECONDS)
    except Exception as exc:  # IA é bônus: a importação de cores, fontes e logo segue
        LOGGER.warning("Brand PPTX import: AI suggestion skipped (%s)", type(exc).__name__)
        return None


async def import_brand_from_pptx(content: bytes, filename: str, *, ai=None) -> dict[str, Any]:
    """Sugestão de kit; levanta ``PptxImportError`` se o arquivo não for legível."""
    data = await asyncio.to_thread(extract_pptx_brand, content)
    logo = await asyncio.to_thread(_logo, data)
    suggestion = await _ai_suggestion(data.text, ai)

    name = data.name or (suggestion or {}).get("name")
    return {
        "source_name": posixpath.basename(filename or "")[:200] or "apresentação.pptx",
        "name": name,
        "theme_name": data.theme_name,
        "colors": data.colors,
        "heading_font": data.heading_font,
        "body_font": data.body_font,
        "unmatched_fonts": data.unmatched_fonts,
        "logo": logo,
        "voice": (suggestion or {}).get("voice"),
        "guidelines": (suggestion or {}).get("guidelines"),
        "ai_used": suggestion is not None,
        "slides_read": data.slides_read,
    }
