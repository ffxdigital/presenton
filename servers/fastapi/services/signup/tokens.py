"""Tokens de e-mail (verificação e redefinição de senha): assinados (HMAC) e com
validade, sem tabela."""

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


PASSWORD_RESET_TTL_SECONDS = 60 * 60  # 1 hora
_RESET_PURPOSE = "reset"


def password_fingerprint(hashed_password: str) -> str:
    """Marca da senha atual: trocar a senha invalida os links já enviados."""
    return hmac.new(_secret(), f"pw|{hashed_password}".encode(), hashlib.sha256).hexdigest()[:24]


def create_password_reset_token(
    user_id: uuid.UUID, hashed_password: str, *, now: Optional[float] = None
) -> str:
    expires = int((now if now is not None else time.time()) + PASSWORD_RESET_TTL_SECONDS)
    body = f"{_RESET_PURPOSE}|{user_id}|{password_fingerprint(hashed_password)}|{expires}"
    raw = f"{body}|{_sign(body)}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def read_password_reset_token(
    token: str, *, now: Optional[float] = None
) -> Optional[tuple[uuid.UUID, str]]:
    """Devolve (user_id, marca da senha) se o token for autêntico e válido.

    Quem chama confere a marca contra a senha atual: assim o link serve uma vez só.
    """
    try:
        padded = token + "=" * (-len(token) % 4)
        raw = base64.urlsafe_b64decode(padded.encode()).decode()
        purpose, user_part, fingerprint, expires, signature = raw.split("|")
        if purpose != _RESET_PURPOSE:
            return None
        body = f"{purpose}|{user_part}|{fingerprint}|{expires}"
        if not hmac.compare_digest(_sign(body), signature):
            return None
        if int(expires) < (now if now is not None else time.time()):
            return None
        return uuid.UUID(user_part), fingerprint
    except (ValueError, UnicodeDecodeError):
        return None
