"""Token de verificação de e-mail: assinado (HMAC) e com validade, sem tabela."""

from __future__ import annotations

import base64
import hashlib
import hmac
import time
import uuid
from typing import Optional

TOKEN_TTL_SECONDS = 60 * 60 * 24  # 24 horas


def _secret() -> bytes:
    from api.v1.auth.config import get_or_create_auth_secret

    return get_or_create_auth_secret().encode()


def _sign(body: str) -> str:
    return hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()


def create_verification_token(
    user_id: uuid.UUID, email: str, *, now: Optional[float] = None
) -> str:
    expires = int((now if now is not None else time.time()) + TOKEN_TTL_SECONDS)
    body = f"{user_id}|{email}|{expires}"
    raw = f"{body}|{_sign(body)}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def read_verification_token(
    token: str, *, now: Optional[float] = None
) -> Optional[tuple[uuid.UUID, str]]:
    """Devolve (user_id, email) se o token for autêntico e não tiver expirado."""
    try:
        padded = token + "=" * (-len(token) % 4)
        raw = base64.urlsafe_b64decode(padded.encode()).decode()
        user_part, email, expires, signature = raw.split("|")
        body = f"{user_part}|{email}|{expires}"
        if not hmac.compare_digest(_sign(body), signature):
            return None
        if int(expires) < (now if now is not None else time.time()):
            return None
        return uuid.UUID(user_part), email
    except (ValueError, UnicodeDecodeError):
        return None
