"""Devolução dos créditos de uma geração que falhou (IA-1I).

Uma geração é o que a pessoa faz para ter uma apresentação: o roteiro, o
preparo e os slides, identificados pelo id da apresentação. Cada consumo é
marcado com esse id (`usage_events.generation_id`). Quando uma etapa falha,
tudo o que ainda está em aberto volta para o saldo, uma única vez; quando a
apresentação é entregue, o consumo é dado como entregue e não volta mais.
Cancelamento (conexão encerrada pelo navegador) não devolve nada.
"""

from __future__ import annotations

import json
import logging
import uuid
from contextlib import asynccontextmanager
from typing import AsyncIterator, Optional

from fastapi import HTTPException
from sqlalchemy import select, update

from api.v1.auth.context import get_current_owner_id
from models.sql.credit_grant import CreditGrant
from models.sql.usage_event import UsageEvent
from models.sse_response import SSEResponse
from services.billing import metering, wallet
from utils.get_env import is_billing_enabled

logger = logging.getLogger(__name__)

NO_CHARGE_NOTE = "Não descontamos créditos desta tentativa."
REFUNDED = "refunded"
DELIVERED = "delivered"


def _open_events(owner_id: uuid.UUID, generation_id: str):
    return (
        update(UsageEvent)
        .where(
            UsageEvent.owner_id == owner_id,
            UsageEvent.generation_id == generation_id,
            UsageEvent.generation_outcome.is_(None),
        )
        .execution_options(synchronize_session=False)
    )


async def _refund_expiry(session, owner_id: uuid.UUID):
    """Validade do lote de onde o consumo saiu primeiro: devolver não estica prazo."""
    grant = await session.scalar(
        select(CreditGrant)
        .where(
            CreditGrant.owner_id == owner_id,
            CreditGrant.credits > 0,
            wallet._valid_grant_filter(wallet._now()),
        )
        .order_by(
            CreditGrant.expires_at.is_(None),
            CreditGrant.expires_at,
            CreditGrant.created_at,
        )
    )
    return grant.expires_at if grant else None


async def _return_credits(
    session, owner_id: uuid.UUID, amount: float, generation_id: str
) -> None:
    expires_at = await _refund_expiry(session, owner_id)
    remaining = amount
    # Dívida de consumo acima do saldo é abatida primeiro.
    debts = await session.scalars(
        select(CreditGrant).where(
            CreditGrant.owner_id == owner_id,
            CreditGrant.source == "overdraft",
            CreditGrant.remaining < 0,
        )
    )
    for debt in debts.all():
        paid = min(-debt.remaining, remaining)
        debt.remaining = round(debt.remaining + paid, 4)
        remaining = round(remaining - paid, 4)
        session.add(debt)
    grant = await wallet.grant_credits(
        session,
        owner_id,
        amount,
        source="refund",
        expires_at=expires_at,
        note=f"Geração {generation_id} falhou: créditos devolvidos",
    )
    grant.remaining = remaining


async def refund_generation(attempt: metering.GenerationAttempt) -> bool:
    """Devolve o que a geração consumiu. True só quando o saldo ficou inteiro."""
    owner_id = get_current_owner_id()
    if not is_billing_enabled() or owner_id is None:
        return False
    from services.database import async_session_maker

    try:
        # Primeiro grava o que já foi consumido; só o que chegar depois daqui
        # (chamada ainda em andamento) deixa de ser cobrado.
        await metering.flush_usage()
        attempt.refunded = True
        async with async_session_maker() as session:
            credits = (
                await session.execute(
                    _open_events(owner_id, attempt.generation_id)
                    .values(generation_outcome=REFUNDED)
                    .returning(UsageEvent.credits)
                )
            ).scalars().all()
            total = round(sum(credits), 4)
            if total > 0:
                await _return_credits(session, owner_id, total, attempt.generation_id)
            await session.commit()
    except Exception:
        logger.error(
            "Falha ao devolver créditos: generation_id=%s",
            attempt.generation_id,
            exc_info=True,
        )
        from services.operator_alerts import alert_refund_failure

        alert_refund_failure(attempt.generation_id)
        return False
    return True


async def settle_generation(generation_id: str) -> None:
    """Apresentação entregue: o consumo em aberto não volta mais."""
    owner_id = get_current_owner_id()
    if not is_billing_enabled() or owner_id is None:
        return
    from services.database import async_session_maker

    try:
        await metering.flush_usage()
        async with async_session_maker() as session:
            await session.execute(
                _open_events(owner_id, generation_id).values(
                    generation_outcome=DELIVERED
                )
            )
            await session.commit()
    except Exception:
        logger.warning(
            "Falha ao encerrar a geração: generation_id=%s", generation_id, exc_info=True
        )


@asynccontextmanager
async def billed_generation(generation_id, *, delivers: bool):
    """Envolve uma etapa da geração: falhou, devolve; `delivers` e deu certo, encerra."""
    attempt = metering.GenerationAttempt(str(generation_id))
    token = metering.current_generation.set(attempt)
    try:
        try:
            yield attempt
        except Exception as exc:
            if await refund_generation(attempt) and isinstance(exc, HTTPException):
                if isinstance(exc.detail, str):
                    exc.detail = f"{exc.detail} {NO_CHARGE_NOTE}"
            raise
        if delivers:
            await settle_generation(attempt.generation_id)
    finally:
        metering.current_generation.reset(token)


def _event_payload(chunk: str) -> Optional[dict]:
    _, _, data = chunk.partition("\ndata: ")
    try:
        payload = json.loads(data)
    except ValueError:
        return None
    return payload if isinstance(payload, dict) else None


async def billed_stream(
    stream: AsyncIterator[str], generation_id, *, delivers: bool
) -> AsyncIterator[str]:
    """Mesma regra para os fluxos SSE, onde a falha chega como evento `error`."""
    attempt = metering.GenerationAttempt(str(generation_id))
    metering.current_generation.set(attempt)
    try:
        async for chunk in stream:
            if '"type": "error"' in chunk:
                payload = _event_payload(chunk)
                if payload and payload.get("type") == "error":
                    if await refund_generation(attempt):
                        payload["credits_refunded"] = True
                        chunk = SSEResponse(
                            event="response", data=json.dumps(payload)
                        ).to_string()
            elif delivers and '"type": "complete"' in chunk:
                await settle_generation(attempt.generation_id)
            yield chunk
    finally:
        close = getattr(stream, "aclose", None)
        if close:
            await close()
