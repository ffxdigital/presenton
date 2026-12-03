"""Verificação do Cloudflare Turnstile (opcional: só vale com TURNSTILE_SECRET_KEY)."""

from __future__ import annotations

import logging
import os
from typing import Optional

import httpx

logger = logging.getLogger(__name__)
VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def is_enabled() -> bool:
    return bool(os.getenv("TURNSTILE_SECRET_KEY", "").strip())


async def verify(token: Optional[str], remote_ip: Optional[str]) -> bool:
    """Sem chave configurada, libera. Com chave, exige token válido (falha fechada)."""
    secret = os.getenv("TURNSTILE_SECRET_KEY", "").strip()
    if not secret:
        return True
    if not token:
        return False
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                VERIFY_URL,
                data={"secret": secret, "response": token, "remoteip": remote_ip or ""},
            )
        return bool(response.json().get("success"))
    except Exception:
        logger.warning("Falha ao validar o Turnstile", exc_info=True)
        return False
