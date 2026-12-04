"""Montagem do checkout e processamento (idempotente) dos webhooks do Stripe."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from models.sql.plan import Plan
from models.sql.stripe_event import StripeEvent
from models.sql.subscription import Subscription
from services.billing import wallet

logger = logging.getLogger(__name__)

# (créditos, preço em centavos) — PROVISÓRIO, como os planos.
TOPUP_PACKS: dict[str, tuple[float, int]] = {
    "small": (200.0, 1900),
    "medium": (600.0, 4900),
    "large": (1500.0, 9900),
}
TOPUP_VALIDITY_DAYS = 365

CYCLE_BILLING_REASONS = ("subscription_create", "subscription_cycle")

_STATUS_MAP = {
    "active": "active",
    "trialing": "active",
    "past_due": "past_due",
    "unpaid": "past_due",
    "canceled": "canceled",
    "incomplete_expired": "canceled",
}


def build_subscription_checkout(
    *,
    plan: Plan,
    owner_id: uuid.UUID,
    base_url: str,
    customer_id: Optional[str] = None,
    embedded: bool = False,
) -> dict[str, Any]:
    metadata = {"owner_id": str(owner_id), "plan_code": plan.code}
    item: dict[str, Any] = (
        {"price": plan.stripe_price_id, "quantity": 1}
        if plan.stripe_price_id
        else {
            "quantity": 1,
            "price_data": {
                "currency": plan.currency.lower(),
                "unit_amount": plan.price_cents,
                "recurring": {"interval": plan.interval},
                "product_data": {"name": f"Rainha do PPT — {plan.name}"},
            },
        }
    )
    params: dict[str, Any] = {
        "mode": "subscription",
        "client_reference_id": str(owner_id),
        "line_items": [item],
        "metadata": metadata,
        "subscription_data": {"metadata": metadata},
        "allowed_payment_method_types": ["card"],
        "locale": "pt-BR",
    }
    if embedded:
        # Formulário dentro da página (iframe do Stripe): sem success/cancel_url.
        params["ui_mode"] = "embedded_page"
        params["return_url"] = f"{base_url}/plano?checkout=sucesso"
    else:
        params["success_url"] = f"{base_url}/plano?checkout=sucesso"
        params["cancel_url"] = f"{base_url}/plano?checkout=cancelado"
    if customer_id:
        params["customer"] = customer_id
    return params


def build_topup_checkout(
    *,
    pack: str,
    owner_id: uuid.UUID,
    base_url: str,
    customer_id: Optional[str] = None,
    embedded: bool = False,
) -> dict[str, Any]:
    credits, price_cents = TOPUP_PACKS[pack]
    params: dict[str, Any] = {
        "mode": "payment",
        "client_reference_id": str(owner_id),
        "line_items": [
            {
                "quantity": 1,
                "price_data": {
                    "currency": "brl",
                    "unit_amount": price_cents,
                    "product_data": {"name": f"{int(credits)} créditos avulsos"},
                },
            }
        ],
        "metadata": {
            "kind": "topup",
            "owner_id": str(owner_id),
            "credits": str(credits),
        },
        "allowed_payment_method_types": ["card"],
        "locale": "pt-BR",
    }
    if embedded:
        params["ui_mode"] = "embedded_page"
        params["return_url"] = f"{base_url}/creditos?checkout=sucesso"
    else:
        params["success_url"] = f"{base_url}/creditos?checkout=sucesso"
        params["cancel_url"] = f"{base_url}/creditos?checkout=cancelado"
    if customer_id:
        params["customer"] = customer_id
    return params


def _from_epoch(value: Any) -> Optional[datetime]:
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc)
    except (TypeError, ValueError, OverflowError):
        return None


def _as_uuid(value: Any) -> Optional[uuid.UUID]:
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError):
        return None


async def _find_subscription(
    session: AsyncSession, stripe_subscription_id: Optional[str]
) -> Optional[Subscription]:
    if not stripe_subscription_id:
        return None
    return await session.scalar(
        select(Subscription).where(
            Subscription.stripe_subscription_id == stripe_subscription_id
        )
    )


async def _ensure_subscription(
    session: AsyncSession,
    *,
    owner_id: Optional[uuid.UUID],
    plan_code: Optional[str],
    customer_id: Optional[str],
    stripe_subscription_id: Optional[str],
) -> Optional[Subscription]:
    existing = await _find_subscription(session, stripe_subscription_id)
    if existing is not None:
        if customer_id and not existing.stripe_customer_id:
            existing.stripe_customer_id = customer_id
        return existing
    if owner_id is None or not plan_code:
        return None
    plan = await wallet.get_plan_by_code(session, plan_code)
    if plan is None:
        logger.warning("Plano %s do Stripe não existe localmente", plan_code)
        return None
    now = wallet._now()
    others = await session.scalars(
        select(Subscription).where(
            Subscription.owner_id == owner_id,
            Subscription.status.in_(wallet.LIVE_SUBSCRIPTION_STATUSES),
        )
    )
    for other in others.all():
        other.status = "canceled"
        session.add(other)
    subscription = Subscription(
        owner_id=owner_id,
        plan_id=plan.id,
        status="active",
        stripe_customer_id=customer_id,
        stripe_subscription_id=stripe_subscription_id,
        current_period_start=now,
        current_period_end=now + wallet.period_length(plan.interval),
    )
    session.add(subscription)
    await session.flush()
    return subscription


def _invoice_subscription_id(invoice: dict[str, Any]) -> Optional[str]:
    direct = invoice.get("subscription")
    if isinstance(direct, str):
        return direct
    parent = (invoice.get("parent") or {}).get("subscription_details") or {}
    return parent.get("subscription")


def _invoice_metadata(invoice: dict[str, Any]) -> dict[str, Any]:
    details = invoice.get("subscription_details") or (
        (invoice.get("parent") or {}).get("subscription_details") or {}
    )
    return details.get("metadata") or {}


async def _on_checkout_completed(session: AsyncSession, obj: dict[str, Any]) -> None:
    metadata = obj.get("metadata") or {}
    owner_id = _as_uuid(metadata.get("owner_id") or obj.get("client_reference_id"))
    if obj.get("mode") == "subscription":
        await _ensure_subscription(
            session,
            owner_id=owner_id,
            plan_code=metadata.get("plan_code"),
            customer_id=obj.get("customer"),
            stripe_subscription_id=obj.get("subscription"),
        )
        # Os créditos do ciclo são concedidos em `invoice.paid`.
        return
    if metadata.get("kind") == "topup" and obj.get("payment_status") == "paid":
        try:
            credits = float(metadata.get("credits", 0))
        except ValueError:
            credits = 0
        if owner_id is not None and credits > 0:
            await wallet.grant_credits(
                session,
                owner_id,
                credits,
                source="topup",
                expires_at=wallet._now() + timedelta(days=TOPUP_VALIDITY_DAYS),
                note="Compra avulsa",
            )


def _price_ref(price: Any) -> dict[str, Any]:
    """Normaliza o preço de um item/linha: objeto completo ou só o id (APIs novas)."""
    if isinstance(price, dict):
        return price
    if isinstance(price, str):
        return {"id": price}
    return {}


def _line_price(line: dict[str, Any]) -> dict[str, Any]:
    ref = _price_ref(line.get("price"))
    if ref:
        return ref
    details = (line.get("pricing") or {}).get("price_details") or {}
    return _price_ref(details.get("price"))


async def _plan_for_price(session: AsyncSession, price: dict[str, Any]) -> Optional[Plan]:
    """Plano local do preço fixo do Stripe; None para preços inline ou desconhecidos."""
    price_id = price.get("id")
    if price_id:
        plan = await session.scalar(select(Plan).where(Plan.stripe_price_id == price_id))
        if plan is not None:
            return plan
    lookup_key = price.get("lookup_key")
    if lookup_key:
        return await wallet.get_plan_by_code(session, lookup_key)
    return None


async def _switch_plan(
    session: AsyncSession,
    subscription: Subscription,
    new_plan: Plan,
    *,
    grant_difference: bool,
) -> None:
    """Passa a assinatura para `new_plan`. No upgrade imediato concede a diferença de créditos."""
    if new_plan.id == subscription.plan_id:
        return
    old_plan = await session.get(Plan, subscription.plan_id)
    subscription.plan_id = new_plan.id
    session.add(subscription)
    if grant_difference and old_plan is not None:
        difference = new_plan.credits_per_period - old_plan.credits_per_period
        if difference > 0:
            await wallet.grant_credits(
                session,
                subscription.owner_id,
                difference,
                source="plan_cycle",
                expires_at=subscription.current_period_end,
                note=f"Troca de plano: {old_plan.name} → {new_plan.name}",
            )


async def _on_invoice_paid(session: AsyncSession, invoice: dict[str, Any]) -> None:
    metadata = _invoice_metadata(invoice)
    subscription = await _ensure_subscription(
        session,
        owner_id=_as_uuid(metadata.get("owner_id")),
        plan_code=metadata.get("plan_code"),
        customer_id=invoice.get("customer"),
        stripe_subscription_id=_invoice_subscription_id(invoice),
    )
    if subscription is None:
        return
    # Só criação e renovação concedem o ciclo. Faturas de ajuste (`subscription_update`,
    # frequentes com valor R$ 0,00 ao trocar de plano) e manuais não podem creditar de novo.
    reason = invoice.get("billing_reason")
    if reason is not None and reason not in CYCLE_BILLING_REASONS:
        return
    lines = (invoice.get("lines") or {}).get("data") or []
    if lines:
        billed_plan = await _plan_for_price(session, _line_price(lines[0]))
        if billed_plan is not None:
            # Redução agendada: a renovação já cobra o plano novo, sem diferença de créditos.
            await _switch_plan(session, subscription, billed_plan, grant_difference=False)
    plan = await session.get(Plan, subscription.plan_id)
    if plan is None:
        return
    period = (lines[0].get("period") if lines else None) or {}
    start = _from_epoch(period.get("start")) or wallet._now()
    end = _from_epoch(period.get("end")) or (start + wallet.period_length(plan.interval))
    subscription.status = "active"
    subscription.current_period_start = start
    subscription.current_period_end = end
    session.add(subscription)
    if plan.credits_per_period > 0:
        await wallet.grant_credits(
            session,
            subscription.owner_id,
            plan.credits_per_period,
            source="plan_cycle",
            expires_at=end,
            note=f"Plano {plan.name}",
        )


async def _on_invoice_failed(session: AsyncSession, invoice: dict[str, Any]) -> None:
    subscription = await _find_subscription(session, _invoice_subscription_id(invoice))
    if subscription is not None:
        subscription.status = "past_due"
        session.add(subscription)


async def _on_subscription_updated(
    session: AsyncSession, obj: dict[str, Any]
) -> None:
    subscription = await _find_subscription(session, obj.get("id"))
    if subscription is None:
        return
    subscription.status = _STATUS_MAP.get(obj.get("status", ""), subscription.status)
    # APIs novas do Stripe cancelam com `cancel_at` (fim do ciclo) e deixam a flag falsa.
    subscription.cancel_at_period_end = bool(
        obj.get("cancel_at_period_end") or obj.get("cancel_at")
    )
    items = (obj.get("items") or {}).get("data") or []
    end = _from_epoch(obj.get("current_period_end")) or _from_epoch(
        items[0].get("current_period_end") if items else None
    )
    if end is not None:
        subscription.current_period_end = end
    session.add(subscription)
    if items:
        new_plan = await _plan_for_price(session, _price_ref(items[0].get("price")))
        if new_plan is not None:
            await _switch_plan(session, subscription, new_plan, grant_difference=True)


async def _on_subscription_deleted(
    session: AsyncSession, obj: dict[str, Any]
) -> None:
    subscription = await _find_subscription(session, obj.get("id"))
    if subscription is not None:
        subscription.status = "canceled"
        session.add(subscription)


_HANDLERS = {
    "checkout.session.completed": _on_checkout_completed,
    "invoice.paid": _on_invoice_paid,
    "invoice.payment_failed": _on_invoice_failed,
    "customer.subscription.updated": _on_subscription_updated,
    "customer.subscription.deleted": _on_subscription_deleted,
}


async def process_event(session: AsyncSession, event: dict[str, Any]) -> bool:
    """Processa um evento uma única vez. Devolve False se já havia sido tratado."""
    event_id = event.get("id")
    event_type = event.get("type", "")
    if not event_id:
        return False
    if await session.get(StripeEvent, event_id) is not None:
        return False
    session.add(StripeEvent(id=event_id, type=event_type))
    handler = _HANDLERS.get(event_type)
    if handler is not None:
        await handler(session, (event.get("data") or {}).get("object") or {})
    try:
        await session.commit()
    except IntegrityError:
        # Entrega simultânea do mesmo evento: a outra transação venceu.
        await session.rollback()
        return False
    return True
