"""Registro de consumo por usuário (Fase 1: só mede, não bloqueia nem cobra).

O cliente `llmai` é instrumentado no próprio método `generate` da instância
(`install_metering`), em vez de ser embrulhado num proxy: o resto do código lê
`client.__dict__` e checa tipos do cliente, e isso continua funcionando.

Nada aqui pode quebrar uma geração: qualquer falha de medição é só registrada
em log.
"""

from __future__ import annotations

import asyncio
import contextvars
from contextlib import contextmanager
import functools
import logging
import uuid
from dataclasses import dataclass, field
from typing import Any, Iterator, Optional

from api.v1.auth.context import get_current_owner_id
from services.billing.rates import (
    credits_for_images,
    credits_for_llm,
    is_smart_mode_billing,
)
from utils.get_env import is_billing_enabled

logger = logging.getLogger(__name__)

_main_loop: Optional[asyncio.AbstractEventLoop] = None
_pending_tasks: set[asyncio.Task] = set()
# Gravações pedidas por threads de trabalho.
_pending_futures: set = set()


@dataclass
class GenerationAttempt:
    """Uma etapa da geração em andamento; ver `services.billing.refunds`."""

    generation_id: str
    refunded: bool = False


current_generation: contextvars.ContextVar[Optional[GenerationAttempt]] = (
    contextvars.ContextVar("current_generation", default=None)
)


_free: contextvars.ContextVar[bool] = contextvars.ContextVar("usage_free", default=False)


@contextmanager
def free_of_charge() -> Iterator[None]:
    """O consumo feito dentro do bloco é registrado (custo), sem descontar créditos."""
    token = _free.set(True)
    try:
        yield
    finally:
        _free.reset(token)


async def flush_usage() -> None:
    """Espera os consumos já agendados chegarem ao banco."""
    pending = [*_pending_tasks, *map(asyncio.wrap_future, list(_pending_futures))]
    if pending:
        await asyncio.wait(pending, timeout=10)


def bind_event_loop(loop: Optional[asyncio.AbstractEventLoop] = None) -> None:
    """Guarda o loop principal para gravar consumo vindo de threads de trabalho."""
    global _main_loop
    _main_loop = loop or asyncio.get_running_loop()


@dataclass(frozen=True)
class UsageRecord:
    kind: str
    owner_id: Optional[uuid.UUID]
    provider: Optional[str]
    model: Optional[str]
    input_tokens: int = 0
    output_tokens: int = 0
    images: int = 0
    estimated: bool = False
    smart: bool = False
    attempt: Optional[GenerationAttempt] = field(
        default_factory=current_generation.get, compare=False
    )
    free: bool = field(default_factory=_free.get)

    @property
    def credits(self) -> float:
        if self.free:
            return 0.0
        if self.kind == "image":
            return credits_for_images(self.images)
        return credits_for_llm(self.input_tokens, self.output_tokens, self.smart)


async def _persist(record: UsageRecord) -> None:
    from models.sql.usage_event import UsageEvent
    from services.database import async_session_maker

    attempt = record.attempt
    # Chegou depois da devolução: fica no histórico, sem descontar.
    refunded = bool(attempt and attempt.refunded)
    try:
        async with async_session_maker() as session:
            session.add(
                UsageEvent(
                    owner_id=record.owner_id,
                    kind=record.kind,
                    provider=record.provider,
                    model=record.model,
                    input_tokens=record.input_tokens,
                    output_tokens=record.output_tokens,
                    images=record.images,
                    estimated=record.estimated,
                    credits=record.credits,
                    generation_id=attempt.generation_id if attempt else None,
                    generation_outcome="refunded" if refunded else None,
                )
            )
            crossing = None
            balance_after = 0.0
            if not refunded and record.owner_id is not None and record.credits > 0:
                from services.billing import notifications, wallet

                balance_before = await wallet.get_balance(session, record.owner_id)
                balance_after = await wallet.debit_credits(
                    session, record.owner_id, record.credits
                )
                subscription = await wallet.get_active_subscription(
                    session, record.owner_id
                )
                plan = (
                    await session.get(wallet.Plan, subscription.plan_id)
                    if subscription
                    else None
                )
                crossing = notifications.detect_crossing(
                    balance_before,
                    balance_after,
                    notifications.low_threshold(plan.credits_per_period if plan else None),
                )
            await session.commit()
        if crossing is not None:
            await notifications.notify_balance_crossing(
                record.owner_id, crossing, balance_after
            )
    except Exception:
        logger.warning("Falha ao gravar consumo (usage_event)", exc_info=True)


def record_usage(record: UsageRecord) -> None:
    """Agenda a gravação do consumo sem bloquear quem chamou (thread ou loop)."""
    if not is_billing_enabled():
        return
    try:
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        target = (
            _main_loop
            if _main_loop is not None and _main_loop.is_running()
            else running
        )
        if target is None:
            logger.warning("Consumo não registrado: nenhum loop de eventos disponível")
            return
        coroutine = _persist(record)
        if running is target:
            task = target.create_task(coroutine)
            _pending_tasks.add(task)
            task.add_done_callback(_pending_tasks.discard)
        else:
            future = asyncio.run_coroutine_threadsafe(coroutine, target)
            _pending_futures.add(future)
            future.add_done_callback(_pending_futures.discard)
    except Exception:
        logger.warning("Falha ao agendar o registro de consumo", exc_info=True)


def _estimate_input_tokens(messages: Any) -> int:
    # Import tardio: llm_utils importa configured_llm, que importa este módulo.
    from utils.llm_utils import estimate_message_tokens

    try:
        return estimate_message_tokens(messages or [])
    except Exception:
        return 0


def _estimate_output_tokens(text: str) -> int:
    from utils.llm_utils import estimate_text_tokens

    return estimate_text_tokens(text or "")


def _record_llm(
    *,
    owner_id: Optional[uuid.UUID],
    provider: Optional[str],
    model: Optional[str],
    usage: Any,
    messages: Any,
    output_text: str,
) -> None:
    input_tokens = getattr(usage, "input_tokens", None) if usage is not None else None
    output_tokens = getattr(usage, "output_tokens", None) if usage is not None else None
    total_tokens = getattr(usage, "total_tokens", None) if usage is not None else None

    if input_tokens is not None or output_tokens is not None:
        input_value = int(input_tokens or 0)
        output_value = int(output_tokens or 0)
        if output_value == 0 and total_tokens:
            output_value = max(int(total_tokens) - input_value, 0)
        estimated = False
    else:
        input_value = _estimate_input_tokens(messages)
        output_value = _estimate_output_tokens(output_text)
        estimated = True

    record_usage(
        UsageRecord(
            kind="llm",
            owner_id=owner_id,
            provider=provider,
            model=model,
            input_tokens=input_value,
            output_tokens=output_value,
            estimated=estimated,
            smart=is_smart_mode_billing(),
        )
    )


def _content_text(value: Any) -> str:
    return value if isinstance(value, str) else ("" if value is None else str(value))


def _metered_stream(
    stream: Any,
    *,
    owner_id: Optional[uuid.UUID],
    provider: Optional[str],
    model: Optional[str],
    messages: Any,
) -> Iterator[Any]:
    recorded = False
    streamed_text: list[str] = []
    try:
        for chunk in stream:
            chunk_type = getattr(chunk, "type", None)
            if chunk_type == "content":
                streamed_text.append(_content_text(getattr(chunk, "chunk", "")))
            elif chunk_type == "completion" and not recorded:
                recorded = True
                _record_llm(
                    owner_id=owner_id,
                    provider=provider,
                    model=model,
                    usage=getattr(chunk, "usage", None),
                    messages=messages,
                    output_text=_content_text(getattr(chunk, "content", None))
                    or "".join(streamed_text),
                )
            yield chunk
    finally:
        # Fluxo interrompido antes do chunk final: estima pelo que foi emitido.
        if not recorded and (streamed_text or messages):
            _record_llm(
                owner_id=owner_id,
                provider=provider,
                model=model,
                usage=None,
                messages=messages,
                output_text="".join(streamed_text),
            )


def install_metering(client: Any) -> Any:
    """Instrumenta `client.generate` para registrar o uso de cada chamada."""
    if client is None or getattr(client, "_presenton_metered", False):
        return client
    original = client.generate

    @functools.wraps(original)
    def generate(*args: Any, **kwargs: Any) -> Any:
        owner_id = get_current_owner_id()
        environment = getattr(client, "_presenton_environment", None) or {}
        provider = environment.get("LLM") if hasattr(environment, "get") else None
        model = kwargs.get("model")
        messages = kwargs.get("messages")
        result = original(*args, **kwargs)
        if kwargs.get("stream"):
            return _metered_stream(
                result,
                owner_id=owner_id,
                provider=provider,
                model=model,
                messages=messages,
            )
        try:
            _record_llm(
                owner_id=owner_id,
                provider=provider,
                model=model,
                usage=getattr(result, "usage", None),
                messages=messages,
                output_text=_content_text(getattr(result, "content", None)),
            )
        except Exception:
            logger.warning("Falha ao medir o consumo de texto", exc_info=True)
        return result

    client.generate = generate
    client._presenton_metered = True
    return client


def record_image_usage(*, provider: Optional[str], model: Optional[str] = None) -> None:
    """Registra uma imagem gerada por IA (chamar só para provedores que cobram)."""
    record_usage(
        UsageRecord(
            kind="image",
            owner_id=get_current_owner_id(),
            provider=provider,
            model=model,
            images=1,
        )
    )
