"""Catálogo fixo no Stripe (um produto por nível, um preço por plano) e portal do cliente.

Preços criados na hora no checkout geram um produto novo a cada compra, e o portal
só oferece a troca de plano entre produtos/preços fixos. Aqui cada plano ganha um
preço com `lookup_key = code` (idempotente) e o portal é configurado para trocar
entre eles.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from models.sql.plan import Plan
from services.billing import stripe_client, wallet


def tier_of(plan: Plan) -> str:
    """`starter` e `starter-anual` pertencem ao mesmo produto."""
    return plan.code.removesuffix("-anual")


async def _ensure_product(tier: str, name: str) -> str:
    product_id = f"rainha-{tier}"
    if await stripe_client.get_product(product_id) is None:
        await stripe_client.create_product(product_id, f"Rainha do PPT — {name}", {"tier": tier})
    return product_id


async def ensure_plan_price(session: AsyncSession, plan: Plan) -> str:
    """Garante um preço fixo no Stripe para o plano e grava `stripe_price_id`."""
    existing = await stripe_client.find_price_by_lookup_key(plan.code)
    recurring = (existing or {}).get("recurring") or {}
    if (
        existing
        and existing.get("unit_amount") == plan.price_cents
        and (existing.get("currency") or "").lower() == plan.currency.lower()
        and recurring.get("interval") == plan.interval
    ):
        price_id = existing["id"]
    else:
        name = plan.name.removesuffix(" Anual")
        product_id = await _ensure_product(tier_of(plan), name)
        created = await stripe_client.create_price(
            product_id=product_id,
            lookup_key=plan.code,
            nickname=plan.name,
            unit_amount=plan.price_cents,
            currency=plan.currency,
            interval=plan.interval,
        )
        price_id = created["id"]
    if plan.stripe_price_id != price_id:
        plan.stripe_price_id = price_id
        session.add(plan)
    return price_id


def portal_configuration(plans: list[Plan]) -> dict[str, Any]:
    """Recursos do portal: trocar de plano, cancelar no fim do ciclo, cartão e faturas."""
    by_tier: dict[str, list[str]] = {}
    for plan in plans:
        if plan.stripe_price_id:
            by_tier.setdefault(tier_of(plan), []).append(plan.stripe_price_id)
    products = [
        {"product": f"rainha-{tier}", "prices": prices} for tier, prices in by_tier.items()
    ]
    return {
        "business_profile": {"headline": "Rainha do PPT — gerencie sua assinatura"},
        "features": {
            "subscription_update": {
                "enabled": True,
                "default_allowed_updates": ["price"],
                # Upgrade cobra a diferença na hora; redução só vale no fim do ciclo.
                "proration_behavior": "always_invoice",
                "products": products,
                "schedule_at_period_end": {
                    "conditions": [
                        {"type": "decreasing_item_amount"},
                        {"type": "shortening_interval"},
                    ]
                },
            },
            "subscription_cancel": {"enabled": True, "mode": "at_period_end"},
            "payment_method_update": {"enabled": True},
            "invoice_history": {"enabled": True},
        },
    }


async def sync_stripe_catalog(session: AsyncSession) -> dict[str, Any]:
    """Cria/atualiza os preços dos planos ativos e configura o portal. Faz commit."""
    plans = await wallet.list_active_plans(session)
    prices = {plan.code: await ensure_plan_price(session, plan) for plan in plans}
    await session.commit()

    configuration = portal_configuration(plans)
    current = await stripe_client.get_default_portal_configuration()
    if current:
        config_id = current["id"]
        await stripe_client.update_portal_configuration(config_id, configuration)
    else:
        config_id = (await stripe_client.create_portal_configuration(configuration))["id"]
    return {"prices": prices, "portal_configuration": config_id}
