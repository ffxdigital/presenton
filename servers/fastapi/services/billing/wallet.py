"""Carteira de créditos: saldo, concessão, débito e assinatura a um plano.

Limite soft: o pedido é liberado enquanto o saldo for > 0; o débito acontece
depois, com o consumo real, e pode deixar o saldo levemente negativo (lote
`overdraft`). O próximo pedido é bloqueado pelo `enforcement`.

Todas as consultas filtram `owner_id` de forma explícita: estas tabelas não
entram no escopo automático de tenant (o admin opera sobre outros usuários).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.subscription import Subscription
from utils.datetime_utils import get_current_utc_datetime

# Valores PROVISÓRIOS: ajustar depois de calibrar o custo real (Fase 1).
DEFAULT_PLANS: tuple[dict, ...] = (
    {
        "code": "starter",
        "name": "Starter",
        "description": "Para quem apresenta de vez em quando.",
        "price_cents": 4900,
        "credits_per_period": 500.0,
        "features": {"smart_generation": False, "custom_templates": False, "brand_kit": True},
        "sort_order": 1,
    },
    {
        "code": "pro",
        "name": "Pro",
        "description": "Uso frequente, com mais criatividade.",
        "price_cents": 9900,
        "credits_per_period": 1500.0,
        "features": {"smart_generation": True, "custom_templates": False, "brand_kit": True},
        "sort_order": 2,
    },
    {
        "code": "business",
        "name": "Business",
        "description": "Para equipes que geram todos os dias.",
        "price_cents": 24900,
        "credits_per_period": 5000.0,
        "features": {"smart_generation": True, "custom_templates": True, "brand_kit": True},
        "sort_order": 3,
    },
)


# Recursos de quem não tem plano (só créditos de boas-vindas ou avulsos).
# O Kit de Marca é exclusivo dos planos pagos (decisão de 2026-12-09).
NO_PLAN_FEATURES: dict[str, bool] = {
    "smart_generation": False,
    "custom_templates": False,
    "brand_kit": False,
}


def effective_features(plan: Optional[Plan]) -> dict[str, bool]:
    """Recursos liberados; recurso ausente no plano conta como não liberado."""
    if plan is None:
        return dict(NO_PLAN_FEATURES)
    return {key: bool((plan.features or {}).get(key)) for key in NO_PLAN_FEATURES}


def _yearly(plan: dict) -> dict:
    """Variante anual: 12 ciclos pagos como 8,4 (30% de desconto), créditos de uma vez."""
    return {
        **plan,
        "code": f"{plan['code']}-anual",
        "name": f"{plan['name']} Anual",
        "interval": "year",
        "price_cents": round(plan["price_cents"] * 12 * 0.7),
        "credits_per_period": plan["credits_per_period"] * 12,
        "sort_order": plan["sort_order"] + 10,
    }


DEFAULT_PLANS = DEFAULT_PLANS + tuple(_yearly(plan) for plan in DEFAULT_PLANS)


def _now() -> datetime:
    return get_current_utc_datetime()


# `past_due` (cobrança recusada) mantém o plano enquanto o Stripe tenta de novo;
# o corte vem com `customer.subscription.deleted`.
LIVE_SUBSCRIPTION_STATUSES = ("active", "past_due")


def _valid_grant_filter(now: datetime):
    return or_(CreditGrant.expires_at.is_(None), CreditGrant.expires_at > now)


def period_length(interval: str) -> timedelta:
    return timedelta(days=365 if interval == "year" else 30)


async def get_balance(session: AsyncSession, owner_id: uuid.UUID) -> float:
    """Soma dos lotes válidos (os de dívida entram com valor negativo)."""
    rows = await session.scalars(
        select(CreditGrant.remaining).where(
            CreditGrant.owner_id == owner_id, _valid_grant_filter(_now())
        )
    )
    return round(sum(rows.all()), 4)


async def has_credits(session: AsyncSession, owner_id: uuid.UUID) -> bool:
    return await get_balance(session, owner_id) > 0


async def grant_credits(
    session: AsyncSession,
    owner_id: uuid.UUID,
    credits: float,
    *,
    source: str,
    expires_at: Optional[datetime] = None,
    note: Optional[str] = None,
) -> CreditGrant:
    grant = CreditGrant(
        owner_id=owner_id,
        source=source,
        credits=credits,
        remaining=credits,
        expires_at=expires_at,
        note=note,
    )
    session.add(grant)
    await session.flush()
    return grant


async def debit_credits(
    session: AsyncSession, owner_id: uuid.UUID, amount: float
) -> float:
    """Debita `amount`, consumindo primeiro os lotes que vencem antes.

    Se o saldo não cobre, o excedente vira um lote `overdraft` negativo.
    Devolve o saldo restante depois do débito. Não faz commit.
    """
    if amount <= 0:
        return await get_balance(session, owner_id)

    now = _now()
    grants = (
        await session.scalars(
            select(CreditGrant)
            .where(
                CreditGrant.owner_id == owner_id,
                CreditGrant.remaining > 0,
                _valid_grant_filter(now),
            )
            .order_by(
                CreditGrant.expires_at.is_(None),
                CreditGrant.expires_at,
                CreditGrant.created_at,
            )
            .with_for_update()
        )
    ).all()

    pending = amount
    for grant in grants:
        if pending <= 0:
            break
        taken = min(grant.remaining, pending)
        grant.remaining = round(grant.remaining - taken, 4)
        pending = round(pending - taken, 4)
        session.add(grant)

    if pending > 0:
        await grant_credits(
            session,
            owner_id,
            -pending,
            source="overdraft",
            note="Consumo acima do saldo",
        )
    await session.flush()
    return await get_balance(session, owner_id)


async def get_active_subscription(
    session: AsyncSession, owner_id: uuid.UUID
) -> Optional[Subscription]:
    return await session.scalar(
        select(Subscription)
        .where(
            Subscription.owner_id == owner_id,
            Subscription.status.in_(LIVE_SUBSCRIPTION_STATUSES),
        )
        .order_by(Subscription.created_at.desc())
    )


async def get_plan_by_code(session: AsyncSession, code: str) -> Optional[Plan]:
    return await session.scalar(select(Plan).where(Plan.code == code))


async def list_active_plans(session: AsyncSession) -> list[Plan]:
    rows = await session.scalars(
        select(Plan).where(Plan.is_active.is_(True)).order_by(Plan.sort_order)
    )
    return list(rows.all())


async def seed_default_plans(session: AsyncSession) -> int:
    """Cria os planos padrão que ainda não existem. Devolve quantos criou."""
    created = 0
    for spec in DEFAULT_PLANS:
        existing = await get_plan_by_code(session, spec["code"])
        if existing is None:
            session.add(Plan(**spec))
            created += 1
        else:
            # Plano semeado antes de um recurso existir: acrescenta só as chaves
            # que faltam, sem mudar o que o admin já definiu.
            current = dict(existing.features or {})
            missing = {k: v for k, v in spec["features"].items() if k not in current}
            if missing:
                existing.features = {**current, **missing}
                session.add(existing)
    if created:
        await session.flush()
    return created


async def assign_plan(
    session: AsyncSession, owner_id: uuid.UUID, plan: Plan
) -> Subscription:
    """Assina o usuário ao plano (cancela a anterior) e concede o ciclo atual.

    Chamado hoje pelo admin; na Fase 3 o webhook do Stripe usa o mesmo caminho.
    """
    now = _now()
    current = await get_active_subscription(session, owner_id)
    if current is not None:
        current.status = "canceled"
        session.add(current)

    period_end = now + period_length(plan.interval)
    subscription = Subscription(
        owner_id=owner_id,
        plan_id=plan.id,
        status="active",
        current_period_start=now,
        current_period_end=period_end,
    )
    session.add(subscription)
    if plan.credits_per_period > 0:
        await grant_credits(
            session,
            owner_id,
            plan.credits_per_period,
            source="plan_cycle",
            expires_at=period_end,
            note=f"Plano {plan.name}",
        )
    await session.flush()
    return subscription


async def grant_welcome_credits(session: AsyncSession, owner_id: uuid.UUID) -> bool:
    """Concede os créditos de boas-vindas uma única vez. Devolve True se concedeu."""
    from utils.get_env import (
        get_welcome_credits,
        get_welcome_credits_days,
        is_billing_enabled,
    )

    credits = get_welcome_credits()
    if not is_billing_enabled() or credits <= 0:
        return False
    already = await session.scalar(
        select(CreditGrant.id).where(
            CreditGrant.owner_id == owner_id, CreditGrant.source == "welcome"
        )
    )
    if already is not None:
        return False
    await grant_credits(
        session,
        owner_id,
        credits,
        source="welcome",
        expires_at=_now() + timedelta(days=get_welcome_credits_days()),
        note="Boas-vindas",
    )
    return True
