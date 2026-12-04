"""API de cobrança: planos, saldo e consumo (usuário) e gestão (admin)."""

import uuid
from typing import Optional

import json

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.v1.auth.users import get_current_admin, get_current_user
from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.subscription import Subscription
from models.sql.user import User
from services.billing import stripe_catalog, stripe_client, stripe_flow, wallet
from services.billing.usage_report import summarize_usage
from services.database import get_async_session
from utils.get_env import (
    get_billing_public_url,
    get_stripe_publishable_key,
    get_stripe_webhook_secret,
    is_billing_enabled,
)

API_V1_BILLING_ROUTER = APIRouter(prefix="/api/v1/billing", tags=["Billing"])
API_V1_ADMIN_BILLING_ROUTER = APIRouter(
    prefix="/api/v1/admin/billing", tags=["Billing Admin"]
)


def _serialize_plan(plan: Plan) -> dict:
    return {
        "id": str(plan.id),
        "code": plan.code,
        "name": plan.name,
        "description": plan.description,
        "price_cents": plan.price_cents,
        "currency": plan.currency,
        "interval": plan.interval,
        "credits_per_period": plan.credits_per_period,
        "features": plan.features or {},
        "is_active": plan.is_active,
        "sort_order": plan.sort_order,
    }


@API_V1_BILLING_ROUTER.get("/plans")
async def list_plans(session: AsyncSession = Depends(get_async_session)):
    return [_serialize_plan(plan) for plan in await wallet.list_active_plans(session)]


@API_V1_BILLING_ROUTER.get("/me")
async def get_my_billing(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    if not is_billing_enabled():
        return {"enabled": False}
    if user.is_superuser:
        return {"enabled": True, "unlimited": True}

    subscription = await wallet.get_active_subscription(session, user.id)
    plan = await session.get(Plan, subscription.plan_id) if subscription else None
    balance = await wallet.get_balance(session, user.id)
    return {
        "enabled": True,
        "unlimited": False,
        "balance": balance,
        "plan": _serialize_plan(plan) if plan else None,
        "features": wallet.effective_features(plan),
        "subscription": (
            {
                "status": subscription.status,
                "current_period_end": subscription.current_period_end.isoformat(),
                "cancel_at_period_end": subscription.cancel_at_period_end,
                "managed_by_stripe": bool(subscription.stripe_subscription_id),
            }
            if subscription
            else None
        ),
    }


@API_V1_BILLING_ROUTER.get("/usage")
async def get_my_usage(
    days: int = 30,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Consumo do próprio usuário (a consulta já é filtrada por dono)."""
    return await summarize_usage(session, days=days, owner_id=user.id)


class CheckoutRequest(BaseModel):
    plan_code: str
    embedded: bool = False


class TopupRequest(BaseModel):
    pack: str
    embedded: bool = False


def _base_url(request: Request) -> str:
    configured = get_billing_public_url()
    if configured:
        return configured
    return (request.headers.get("origin") or str(request.base_url)).rstrip("/")


async def _customer_id(session: AsyncSession, owner_id: uuid.UUID) -> Optional[str]:
    return await session.scalar(
        select(Subscription.stripe_customer_id)
        .where(
            Subscription.owner_id == owner_id,
            Subscription.stripe_customer_id.is_not(None),
        )
        .order_by(Subscription.created_at.desc())
    )


def _require_billing() -> None:
    if not is_billing_enabled():
        raise HTTPException(status_code=404, detail="Cobrança desativada")


async def _checkout(params: dict) -> dict:
    try:
        created = await stripe_client.create_checkout_session(params)
    except stripe_client.StripeError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    if params.get("ui_mode") == "embedded_page":
        return {
            "client_secret": created.get("client_secret"),
            "publishable_key": get_stripe_publishable_key(),
        }
    return {"url": created.get("url")}


@API_V1_BILLING_ROUTER.post("/checkout")
async def create_checkout(
    body: CheckoutRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    _require_billing()
    plan = await wallet.get_plan_by_code(session, body.plan_code)
    if plan is None or not plan.is_active:
        raise HTTPException(status_code=404, detail="Plano não encontrado")
    # Um novo checkout criaria uma segunda assinatura no Stripe (cobrança em dobro);
    # quem já assina troca de plano pelo portal.
    current = await wallet.get_active_subscription(session, user.id)
    if current is not None and current.stripe_subscription_id:
        raise HTTPException(
            status_code=409,
            detail="Você já tem uma assinatura ativa. Use “Gerenciar assinatura” para trocar de plano.",
        )
    if not plan.stripe_price_id:
        # Preço fixo (não inline): é o que permite ao portal trocar de plano depois.
        try:
            await stripe_catalog.ensure_plan_price(session, plan)
            await session.commit()
        except stripe_client.StripeError as error:
            raise HTTPException(status_code=502, detail=str(error)) from error
    return await _checkout(
        stripe_flow.build_subscription_checkout(
            plan=plan,
            owner_id=user.id,
            base_url=_base_url(request),
            customer_id=await _customer_id(session, user.id),
            # Sem a chave publicável o formulário embutido não carrega: usa a página do Stripe.
            embedded=body.embedded and bool(get_stripe_publishable_key()),
        )
    )


@API_V1_BILLING_ROUTER.get("/topup-packs")
async def list_topup_packs():
    return [
        {"pack": key, "credits": credits, "price_cents": price, "currency": "BRL"}
        for key, (credits, price) in stripe_flow.TOPUP_PACKS.items()
    ]


@API_V1_BILLING_ROUTER.post("/topup")
async def create_topup(
    body: TopupRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    _require_billing()
    if body.pack not in stripe_flow.TOPUP_PACKS:
        raise HTTPException(status_code=404, detail="Pacote não encontrado")
    return await _checkout(
        stripe_flow.build_topup_checkout(
            pack=body.pack,
            owner_id=user.id,
            base_url=_base_url(request),
            customer_id=await _customer_id(session, user.id),
            embedded=body.embedded and bool(get_stripe_publishable_key()),
        )
    )


@API_V1_BILLING_ROUTER.post("/portal")
async def create_portal(
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    _require_billing()
    customer_id = await _customer_id(session, user.id)
    if not customer_id:
        raise HTTPException(status_code=404, detail="Nenhuma assinatura paga encontrada")
    try:
        created = await stripe_client.create_portal_session(
            customer_id=customer_id, return_url=f"{_base_url(request)}/plano"
        )
    except stripe_client.StripeError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    return {"url": created.get("url")}


@API_V1_BILLING_ROUTER.post("/webhook/stripe")
async def stripe_webhook(
    request: Request, session: AsyncSession = Depends(get_async_session)
):
    secret = get_stripe_webhook_secret()
    payload = await request.body()
    if not secret or not stripe_client.verify_webhook_signature(
        payload, request.headers.get("stripe-signature"), secret
    ):
        raise HTTPException(status_code=400, detail="Assinatura inválida")
    try:
        event = json.loads(payload)
    except ValueError as error:
        raise HTTPException(status_code=400, detail="Payload inválido") from error
    processed = await stripe_flow.process_event(session, event)
    return {"received": True, "processed": processed}


@API_V1_BILLING_ROUTER.get("/history")
async def get_my_credit_history(
    limit: int = 50,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    """Lotes de créditos do usuário (planos, avulsos, boas-vindas, ajustes), do mais novo ao mais antigo."""
    limit = max(1, min(int(limit), 200))
    grants = (
        await session.scalars(
            select(CreditGrant)
            .where(CreditGrant.owner_id == user.id)
            .order_by(CreditGrant.created_at.desc())
            .limit(limit)
        )
    ).all()
    return [
        {
            "id": str(grant.id),
            "source": grant.source,
            "credits": grant.credits,
            "remaining": grant.remaining,
            "expires_at": grant.expires_at.isoformat() if grant.expires_at else None,
            "created_at": grant.created_at.isoformat(),
            "note": grant.note,
        }
        for grant in grants
    ]


class AssignPlanRequest(BaseModel):
    plan_code: str


class GrantCreditsRequest(BaseModel):
    credits: float = Field(gt=0)
    expires_in_days: Optional[int] = Field(default=None, gt=0)
    note: Optional[str] = Field(default=None, max_length=256)


class PlanUpdateRequest(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    price_cents: Optional[int] = Field(default=None, ge=0)
    credits_per_period: Optional[float] = Field(default=None, ge=0)
    is_active: Optional[bool] = None
    sort_order: Optional[int] = None


async def _get_user_or_404(session: AsyncSession, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    return user


@API_V1_ADMIN_BILLING_ROUTER.get("/overview")
async def admin_overview(
    _: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_async_session),
):
    """Saldo e plano de cada usuário, em poucas consultas (para a tela de admin)."""
    now = wallet._now()
    balances = {
        owner_id: round(total or 0, 4)
        for owner_id, total in (
            await session.execute(
                select(CreditGrant.owner_id, func.sum(CreditGrant.remaining))
                .where(wallet._valid_grant_filter(now))
                .group_by(CreditGrant.owner_id)
            )
        ).all()
    }
    plans = {plan.id: plan for plan in (await session.scalars(select(Plan))).all()}
    active_plan: dict[uuid.UUID, Plan] = {}
    subscriptions = await session.scalars(
        select(Subscription)
        .where(Subscription.status.in_(wallet.LIVE_SUBSCRIPTION_STATUSES))
        .order_by(Subscription.created_at)
    )
    for subscription in subscriptions.all():
        if subscription.plan_id in plans:
            active_plan[subscription.owner_id] = plans[subscription.plan_id]
    users = (
        await session.scalars(select(User).order_by(User.username.asc()))
    ).all()
    return {
        "enabled": is_billing_enabled(),
        "users": [
            {
                "user_id": str(user.id),
                "username": user.username,
                "email": user.email,
                "role": "admin" if user.is_superuser else "user",
                "balance": balances.get(user.id, 0.0),
                "plan_code": active_plan[user.id].code if user.id in active_plan else None,
                "plan_name": active_plan[user.id].name if user.id in active_plan else None,
            }
            for user in users
        ],
    }


@API_V1_ADMIN_BILLING_ROUTER.get("/plans")
async def admin_list_plans(
    _: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_async_session),
):
    plans = (await session.scalars(select(Plan).order_by(Plan.sort_order))).all()
    return [_serialize_plan(plan) for plan in plans]


@API_V1_ADMIN_BILLING_ROUTER.patch("/plans/{plan_id}")
async def admin_update_plan(
    plan_id: uuid.UUID,
    body: PlanUpdateRequest,
    _: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_async_session),
):
    plan = await session.get(Plan, plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Plano não encontrado")
    changes = body.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(plan, field, value)
    if {"price_cents", "currency", "interval"} & changes.keys():
        # O preço fixo antigo não vale mais: um novo é criado no próximo sync/checkout.
        plan.stripe_price_id = None
    session.add(plan)
    await session.commit()
    return _serialize_plan(plan)


@API_V1_ADMIN_BILLING_ROUTER.post("/stripe/sync")
async def admin_sync_stripe(
    _: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_async_session),
):
    """Cria os preços fixos dos planos no Stripe e configura o portal (troca de plano)."""
    _require_billing()
    try:
        return await stripe_catalog.sync_stripe_catalog(session)
    except stripe_client.StripeError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@API_V1_ADMIN_BILLING_ROUTER.get("/users/{user_id}")
async def admin_get_user_billing(
    user_id: uuid.UUID,
    _: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_async_session),
):
    await _get_user_or_404(session, user_id)
    subscription = await wallet.get_active_subscription(session, user_id)
    plan = await session.get(Plan, subscription.plan_id) if subscription else None
    return {
        "balance": await wallet.get_balance(session, user_id),
        "plan": _serialize_plan(plan) if plan else None,
    }


@API_V1_ADMIN_BILLING_ROUTER.post("/users/{user_id}/plan")
async def admin_assign_plan(
    user_id: uuid.UUID,
    body: AssignPlanRequest,
    _: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_async_session),
):
    await _get_user_or_404(session, user_id)
    plan = await wallet.get_plan_by_code(session, body.plan_code)
    if plan is None:
        raise HTTPException(status_code=404, detail="Plano não encontrado")
    await wallet.assign_plan(session, user_id, plan)
    await session.commit()
    return {
        "plan": _serialize_plan(plan),
        "balance": await wallet.get_balance(session, user_id),
    }


@API_V1_ADMIN_BILLING_ROUTER.post("/users/{user_id}/credits")
async def admin_grant_credits(
    user_id: uuid.UUID,
    body: GrantCreditsRequest,
    _: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_async_session),
):
    from datetime import timedelta

    await _get_user_or_404(session, user_id)
    expires_at = (
        wallet._now() + timedelta(days=body.expires_in_days)
        if body.expires_in_days
        else None
    )
    await wallet.grant_credits(
        session,
        user_id,
        body.credits,
        source="admin",
        expires_at=expires_at,
        note=body.note,
    )
    await session.commit()
    return {"balance": await wallet.get_balance(session, user_id)}
