"""Cliente mínimo da API do Stripe (httpx) e verificação de assinatura do webhook.

Sem o SDK oficial para não adicionar dependência: só são usados checkout e
portal, e a assinatura do webhook é um HMAC-SHA256 simples.
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Any, Optional

import httpx

from utils.get_env import get_stripe_secret_key

STRIPE_API = "https://api.stripe.com/v1"
SIGNATURE_TOLERANCE_SECONDS = 300


class StripeError(Exception):
    status_code: Optional[int] = None


def verify_webhook_signature(
    payload: bytes,
    header: Optional[str],
    secret: str,
    *,
    tolerance: int = SIGNATURE_TOLERANCE_SECONDS,
    now: Optional[float] = None,
) -> bool:
    """Valida o cabeçalho `Stripe-Signature` (`t=...,v1=...`)."""
    if not header or not secret:
        return False
    timestamp: Optional[str] = None
    signatures: list[str] = []
    for part in header.split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            timestamp = value
        elif key == "v1":
            signatures.append(value)
    if not timestamp or not signatures:
        return False
    try:
        age = abs((now if now is not None else time.time()) - int(timestamp))
    except ValueError:
        return False
    if age > tolerance:
        return False
    expected = hmac.new(
        secret.encode(), f"{timestamp}.".encode() + payload, hashlib.sha256
    ).hexdigest()
    return any(hmac.compare_digest(expected, candidate) for candidate in signatures)


def _flatten(data: dict[str, Any], prefix: str = "") -> list[tuple[str, str]]:
    """Converte dicts aninhados no formato `a[b][0][c]=v` que o Stripe espera."""
    pairs: list[tuple[str, str]] = []
    for key, value in data.items():
        name = f"{prefix}[{key}]" if prefix else str(key)
        if isinstance(value, dict):
            pairs.extend(_flatten(value, name))
        elif isinstance(value, list):
            for index, item in enumerate(value):
                if isinstance(item, dict):
                    pairs.extend(_flatten(item, f"{name}[{index}]"))
                else:
                    pairs.append((f"{name}[{index}]", str(item)))
        elif isinstance(value, bool):
            pairs.append((name, "true" if value else "false"))
        elif value is not None:
            pairs.append((name, str(value)))
    return pairs


async def _request(
    method: str,
    path: str,
    data: Optional[dict[str, Any]] = None,
    params: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    secret = get_stripe_secret_key()
    if not secret:
        raise StripeError("Stripe não configurado (STRIPE_SECRET_KEY ausente)")
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.request(
            method,
            f"{STRIPE_API}{path}",
            data=dict(_flatten(data)) if data is not None else None,
            params=dict(_flatten(params)) if params else None,
            headers={"Authorization": f"Bearer {secret}"},
        )
    body = response.json()
    if response.status_code >= 400:
        message = (body.get("error") or {}).get("message") or "Erro no Stripe"
        error = StripeError(message)
        error.status_code = response.status_code
        raise error
    return body


async def _post(path: str, data: dict[str, Any]) -> dict[str, Any]:
    return await _request("POST", path, data=data)


async def create_checkout_session(params: dict[str, Any]) -> dict[str, Any]:
    return await _post("/checkout/sessions", params)


async def create_portal_session(
    *, customer_id: str, return_url: str
) -> dict[str, Any]:
    return await _post(
        "/billing_portal/sessions", {"customer": customer_id, "return_url": return_url}
    )


# --- Catálogo (produtos e preços fixos) e configuração do portal -------------


async def get_product(product_id: str) -> Optional[dict[str, Any]]:
    try:
        return await _request("GET", f"/products/{product_id}")
    except StripeError as error:
        if error.status_code == 404:
            return None
        raise


async def create_product(product_id: str, name: str, metadata: dict[str, str]) -> dict[str, Any]:
    return await _post("/products", {"id": product_id, "name": name, "metadata": metadata})


async def find_price_by_lookup_key(lookup_key: str) -> Optional[dict[str, Any]]:
    result = await _request(
        "GET", "/prices", params={"lookup_keys": [lookup_key], "active": True, "limit": 1}
    )
    data = result.get("data") or []
    return data[0] if data else None


async def create_price(
    *, product_id: str, lookup_key: str, nickname: str, unit_amount: int, currency: str, interval: str
) -> dict[str, Any]:
    return await _post(
        "/prices",
        {
            "product": product_id,
            "unit_amount": unit_amount,
            "currency": currency.lower(),
            "recurring": {"interval": interval},
            "lookup_key": lookup_key,
            "transfer_lookup_key": True,
            "nickname": nickname,
        },
    )


async def get_default_portal_configuration() -> Optional[dict[str, Any]]:
    result = await _request(
        "GET", "/billing_portal/configurations", params={"is_default": True, "limit": 1}
    )
    data = result.get("data") or []
    return data[0] if data else None


async def update_portal_configuration(config_id: str, data: dict[str, Any]) -> dict[str, Any]:
    return await _post(f"/billing_portal/configurations/{config_id}", data)


async def create_portal_configuration(data: dict[str, Any]) -> dict[str, Any]:
    return await _post("/billing_portal/configurations", data)
