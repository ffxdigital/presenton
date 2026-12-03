"""Avisos de saldo: evento de webhook e e-mail quando o saldo cruza um limite.

O aviso sai uma vez por travessia para baixo (de acima do limite para dentro
dele); uma recarga "rearma" o aviso naturalmente.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from typing import Optional

from sqlalchemy import select

from enums.webhook_event import WebhookEvent
from models.sql.webhook_subscription import WebhookSubscription
from services.signup import mailer

logger = logging.getLogger(__name__)

LOW_BALANCE_FRACTION = 0.15
DEFAULT_LOW_THRESHOLD = 10.0


def low_threshold(credits_per_period: Optional[float]) -> float:
    if credits_per_period and credits_per_period > 0:
        return credits_per_period * LOW_BALANCE_FRACTION
    return DEFAULT_LOW_THRESHOLD


def detect_crossing(before: float, after: float, threshold: float) -> Optional[WebhookEvent]:
    """`exhausted` tem prioridade: cruzar o zero também cruza o limite de saldo baixo."""
    if before > 0 >= after:
        return WebhookEvent.CREDITS_EXHAUSTED
    if before > threshold >= after > 0:
        return WebhookEvent.CREDITS_LOW
    return None


_MESSAGES = {
    WebhookEvent.CREDITS_LOW: (
        "Seus créditos estão acabando — Rainha do PPT",
        "Seu saldo está baixo ({balance} créditos). Para não interromper suas "
        "gerações, confira seus créditos em /creditos.",
    ),
    WebhookEvent.CREDITS_EXHAUSTED: (
        "Seus créditos acabaram — Rainha do PPT",
        "Seu saldo chegou a zero. Para continuar gerando apresentações, "
        "escolha um plano em /plano ou compre créditos avulsos em /creditos.",
    ),
}


async def notify_balance_crossing(
    owner_id: uuid.UUID, event: WebhookEvent, balance: float
) -> None:
    """Dispara o webhook do próprio usuário e envia o e-mail. Nunca levanta erro."""
    from models.sql.user import User
    from services.database import async_session_maker
    from services.webhook_service import WebhookService

    try:
        payload = {
            "event": event.value,
            "user_id": str(owner_id),
            "balance": round(balance, 2),
        }
        async with async_session_maker() as session:
            # Filtro explícito: esta rotina pode rodar sem usuário no contexto.
            subscriptions = (
                await session.scalars(
                    select(WebhookSubscription).where(
                        WebhookSubscription.owner_id == owner_id,
                        WebhookSubscription.event == event.value,
                    ),
                    execution_options={"skip_owner_scope": True},
                )
            ).all()
            email = await session.scalar(select(User.email).where(User.id == owner_id))
        tasks = [
            WebhookService.send_request_to_webhook(subscription, payload)
            for subscription in subscriptions
        ]
        if email:
            subject, template = _MESSAGES[event]
            tasks.append(
                mailer.send_email(email, subject, template.format(balance=round(balance, 1)))
            )
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
    except Exception:
        logger.warning("Falha ao avisar sobre o saldo", exc_info=True)
