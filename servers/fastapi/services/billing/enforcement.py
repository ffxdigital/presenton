"""Bloqueio (402) das rotas de geração quando o saldo de créditos acabou."""

from __future__ import annotations

import logging
import re
import uuid
from typing import Optional

from starlette.responses import JSONResponse

from services.billing import wallet
from utils.get_env import is_billing_enabled

logger = logging.getLogger(__name__)

# Rotas que chamam o LLM ou geram imagens. Ficam de fora: leitura, exportação,
# upload, configurações e edições manuais (que não consomem IA).
_BILLABLE_PATTERNS = tuple(
    re.compile(pattern)
    for pattern in (
        r"^/api/v1/ppt/presentation/(generate|generate/async|edit|derive)$",
        r"^/api/v1/ppt/presentation/[^/]+/regenerate$",
        r"^/api/v1/ppt/presentation/stream/[^/]+$",
        r"^/api/v1/ppt/outlines/stream/[^/]+$",
        r"^/api/v1/ppt/review/[0-9a-fA-F-]{36}$",
        r"^/api/v1/ppt/slide/edit(-html)?$",
        r"^/api/v1/ppt/chat/message(/stream)?$",
        r"^/api/v1/ppt/template/(async|layouts/generate|generate-blocks)$",
        r"^/api/v1/ppt/template/async/[^/]+/retry$",
        r"^/api/v2/ppt/presentation/generate/smart(/async)?$",
    )
)


# Recurso exigido por rota (além de ter saldo).
_FEATURE_PATTERNS: tuple[tuple[re.Pattern, str], ...] = (
    (re.compile(r"^/api/v2/ppt/presentation/generate/smart(/async)?$"), "smart_generation"),
    (
        re.compile(r"^/api/v1/ppt/template/(async|layouts/generate|generate-blocks)$"),
        "custom_templates",
    ),
    (re.compile(r"^/api/v1/ppt/template/async/[^/]+/retry$"), "custom_templates"),
)

FEATURE_LABELS = {
    "smart_generation": "Geração inteligente",
    "custom_templates": "Templates personalizados",
    "brand_kit": "Kit de Marca",
}


def required_feature(path: str) -> Optional[str]:
    for pattern, feature in _FEATURE_PATTERNS:
        if pattern.match(path):
            return feature
    return None


def feature_denied_response(feature: str) -> JSONResponse:
    return JSONResponse(
        status_code=403,
        content={
            "detail": f"{FEATURE_LABELS.get(feature, feature)} não está incluída no seu plano",
            "code": "feature_not_in_plan",
            "feature": feature,
            "upgrade_url": "/plano",
        },
    )


async def owner_has_feature(
    session, owner_id: Optional[uuid.UUID], feature: str, *, is_admin: bool
) -> bool:
    """Diz se o dono pode usar o recurso pelo plano.

    Cobrança desligada e admin sempre podem; sem dono, não pode.
    """
    if not is_billing_enabled() or is_admin:
        return True
    if owner_id is None:
        return False
    subscription = await wallet.get_active_subscription(session, owner_id)
    plan = await session.get(wallet.Plan, subscription.plan_id) if subscription else None
    return bool(wallet.effective_features(plan).get(feature))


def is_billable_path(path: str) -> bool:
    return any(pattern.match(path) for pattern in _BILLABLE_PATTERNS)


def payment_required_response(balance: float) -> JSONResponse:
    return JSONResponse(
        status_code=402,
        content={
            "detail": "Créditos insuficientes",
            "code": "insufficient_credits",
            "balance": balance,
            "upgrade_url": "/plano",
        },
    )


async def check_credits(
    *, path: str, user_id: Optional[uuid.UUID], is_admin: bool
) -> Optional[JSONResponse]:
    """Devolve a resposta 402 se o pedido deve ser barrado; senão, None.

    Falha aberta: um erro ao consultar o saldo nunca derruba a geração.
    """
    if (
        not is_billing_enabled()
        or is_admin
        or user_id is None
        or not is_billable_path(path)
    ):
        return None
    from services.database import async_session_maker

    feature = required_feature(path)
    try:
        async with async_session_maker() as session:
            if feature is not None:
                subscription = await wallet.get_active_subscription(session, user_id)
                plan = (
                    await session.get(wallet.Plan, subscription.plan_id)
                    if subscription
                    else None
                )
                if not wallet.effective_features(plan).get(feature):
                    return feature_denied_response(feature)
            balance = await wallet.get_balance(session, user_id)
    except Exception:
        logger.warning("Falha ao consultar o saldo de créditos", exc_info=True)
        return None
    if balance > 0:
        return None
    return payment_required_response(balance)
