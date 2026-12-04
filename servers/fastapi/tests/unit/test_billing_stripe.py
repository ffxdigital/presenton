import asyncio
import hashlib
import hmac
import json
import time
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.v1.billing.router import API_V1_BILLING_ROUTER
from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.stripe_event import StripeEvent
from models.sql.subscription import Subscription
from models.sql.usage_event import UsageEvent
from models.sql.user import User
from services.billing import stripe_client, stripe_flow, wallet
from services.database import get_async_session

SECRET = "whsec_test"


def sign(payload: bytes, secret=SECRET, timestamp=None) -> str:
    ts = str(int(timestamp or time.time()))
    digest = hmac.new(secret.encode(), f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()
    return f"t={ts},v1={digest}"


@pytest.fixture
def db(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'stripe.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            for model in (User, UsageEvent, Plan, Subscription, CreditGrant, StripeEvent):
                await conn.run_sync(model.__table__.create)
        async with maker() as session:
            await wallet.seed_default_plans(session)
            await session.commit()

    asyncio.run(create())
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", SECRET)
    yield maker
    asyncio.run(engine.dispose())


async def _user(maker) -> uuid.UUID:
    user_id = uuid.uuid4()
    async with maker() as session:
        session.add(User(id=user_id, username=f"u{user_id.hex[:6]}", hashed_password="x"))
        await session.commit()
    return user_id


def _event(event_id, event_type, obj):
    return {"id": event_id, "type": event_type, "data": {"object": obj}}


def test_signature_validation():
    payload = b'{"a":1}'
    assert stripe_client.verify_webhook_signature(payload, sign(payload), SECRET)
    assert not stripe_client.verify_webhook_signature(payload, sign(payload, "outro"), SECRET)
    assert not stripe_client.verify_webhook_signature(b"{}", sign(payload), SECRET)
    assert not stripe_client.verify_webhook_signature(payload, None, SECRET)
    assert not stripe_client.verify_webhook_signature(payload, sign(payload), "")
    old = sign(payload, timestamp=time.time() - 3600)
    assert not stripe_client.verify_webhook_signature(payload, old, SECRET)


def test_flatten_nested_form_encoding():
    pairs = dict(
        stripe_client._flatten(
            {"mode": "payment", "line_items": [{"quantity": 1, "price_data": {"currency": "brl"}}], "ok": True}
        )
    )
    assert pairs["line_items[0][quantity]"] == "1"
    assert pairs["line_items[0][price_data][currency]"] == "brl"
    assert pairs["ok"] == "true"


def test_yearly_plans_have_thirty_percent_discount():
    monthly = wallet.DEFAULT_PLANS[0]
    yearly = next(p for p in wallet.DEFAULT_PLANS if p["code"] == "starter-anual")
    assert yearly["price_cents"] == round(monthly["price_cents"] * 12 * 0.7)
    assert yearly["credits_per_period"] == monthly["credits_per_period"] * 12


def test_subscription_lifecycle_and_idempotency(db):
    async def scenario():
        owner = await _user(db)
        meta = {"owner_id": str(owner), "plan_code": "pro"}
        checkout = _event("evt_1", "checkout.session.completed", {
            "mode": "subscription", "customer": "cus_1", "subscription": "sub_1",
            "client_reference_id": str(owner), "metadata": meta,
        })
        end = int(time.time()) + 30 * 86400
        invoice = _event("evt_2", "invoice.paid", {
            "customer": "cus_1", "subscription": "sub_1",
            "subscription_details": {"metadata": meta},
            "lines": {"data": [{"period": {"start": int(time.time()), "end": end}}]},
        })
        async with db() as session:
            assert await stripe_flow.process_event(session, checkout) is True
        async with db() as session:
            assert await stripe_flow.process_event(session, invoice) is True
        async with db() as session:
            assert await stripe_flow.process_event(session, invoice) is False  # reenvio
        async with db() as session:
            balance = await wallet.get_balance(session, owner)
            sub = await wallet.get_active_subscription(session, owner)
        async with db() as session:
            await stripe_flow.process_event(session, _event("evt_3", "invoice.payment_failed", {"subscription": "sub_1"}))
        async with db() as session:
            past_due = await wallet.get_active_subscription(session, owner)
        async with db() as session:
            await stripe_flow.process_event(session, _event("evt_4", "customer.subscription.deleted", {"id": "sub_1"}))
            row = await session.scalar(
                select(Subscription.status).where(Subscription.owner_id == owner)
            )
        return balance, sub, past_due, row

    balance, sub, past_due, row = asyncio.run(scenario())
    assert balance == pytest.approx(1500.0)  # concedido uma única vez
    assert sub is not None and sub.stripe_customer_id == "cus_1"
    assert past_due is not None and past_due.status == "past_due"  # mantém o plano
    assert row == "canceled"


def test_invoice_before_checkout_still_creates_subscription(db):
    async def scenario():
        owner = await _user(db)
        invoice = _event("evt_9", "invoice.paid", {
            "customer": "cus_9",
            "parent": {"subscription_details": {
                "subscription": "sub_9",
                "metadata": {"owner_id": str(owner), "plan_code": "starter"},
            }},
            "lines": {"data": []},
        })
        async with db() as session:
            await stripe_flow.process_event(session, invoice)
        async with db() as session:
            return await wallet.get_balance(session, owner)

    assert asyncio.run(scenario()) == pytest.approx(500.0)


def test_topup_grants_credits_only_when_paid(db):
    async def scenario():
        owner = await _user(db)
        meta = {"kind": "topup", "owner_id": str(owner), "credits": "200.0"}
        async with db() as session:
            await stripe_flow.process_event(session, _event("evt_a", "checkout.session.completed", {
                "mode": "payment", "payment_status": "unpaid", "metadata": meta}))
        async with db() as session:
            unpaid = await wallet.get_balance(session, owner)
        async with db() as session:
            await stripe_flow.process_event(session, _event("evt_b", "checkout.session.completed", {
                "mode": "payment", "payment_status": "paid", "metadata": meta}))
        async with db() as session:
            return unpaid, await wallet.get_balance(session, owner)

    unpaid, paid = asyncio.run(scenario())
    assert unpaid == 0
    assert paid == pytest.approx(200.0)


def test_repurchasing_topup_adds_one_lot_per_payment_and_never_duplicates(db):
    """Recompra: cada pagamento (evento novo) vira um lote; reentrega do mesmo evento não repete."""

    async def scenario():
        owner = await _user(db)

        def paid(event_id, credits):
            meta = {"kind": "topup", "owner_id": str(owner), "credits": str(float(credits))}
            return _event(event_id, "checkout.session.completed", {
                "mode": "payment", "payment_status": "paid", "metadata": meta})

        async def deliver(event):
            async with db() as session:
                return await stripe_flow.process_event(session, event)

        async def snapshot():
            async with db() as session:
                balance = await wallet.get_balance(session, owner)
                lots = (await session.scalars(
                    select(CreditGrant).where(CreditGrant.owner_id == owner).order_by(CreditGrant.created_at)
                )).all()
            return balance, [(g.source, g.credits, g.remaining) for g in lots]

        await deliver(paid("evt_t1", 200))
        await deliver(paid("evt_t2", 200))  # mesma compra de novo, outro pagamento
        redelivered = await deliver(paid("evt_t2", 200))  # Stripe reenviou o evento
        after_two = await snapshot()
        await deliver(paid("evt_t3", 600))  # pacote maior
        after_three = await snapshot()

        async with db() as session:
            remaining_after_debit = await wallet.debit_credits(session, owner, 250)
            await session.commit()
        return redelivered, after_two, after_three, remaining_after_debit, await snapshot()

    redelivered, after_two, after_three, remaining, final = asyncio.run(scenario())
    assert redelivered is False
    assert after_two[0] == pytest.approx(400.0)
    assert [lot[:2] for lot in after_two[1]] == [("topup", 200.0), ("topup", 200.0)]
    assert after_three[0] == pytest.approx(1000.0)
    assert remaining == pytest.approx(750.0)
    # o débito consome primeiro o lote que vence antes (a primeira compra), depois a segunda
    assert [lot[2] for lot in final[1]] == [0.0, 150.0, 600.0]


def test_webhook_endpoint_requires_valid_signature_and_is_idempotent(db):
    app = FastAPI()
    app.include_router(API_V1_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    app.dependency_overrides[get_async_session] = session_override
    client = TestClient(app)
    payload = json.dumps(_event("evt_w", "customer.subscription.deleted", {"id": "none"})).encode()
    url = "/api/v1/billing/webhook/stripe"

    assert client.post(url, content=payload).status_code == 400
    assert client.post(url, content=payload, headers={"stripe-signature": sign(payload, "x")}).status_code == 400
    ok = client.post(url, content=payload, headers={"stripe-signature": sign(payload)})
    assert ok.status_code == 200 and ok.json()["processed"] is True
    again = client.post(url, content=payload, headers={"stripe-signature": sign(payload)})
    assert again.json()["processed"] is False


def test_checkout_params_use_inline_price_and_metadata():
    plan = Plan(code="pro", name="Pro", price_cents=9900, currency="BRL", interval="month", credits_per_period=1500)
    owner = uuid.uuid4()
    params = stripe_flow.build_subscription_checkout(plan=plan, owner_id=owner, base_url="https://x.com", customer_id="cus_1")
    assert params["mode"] == "subscription"
    assert params["customer"] == "cus_1"
    assert params["line_items"][0]["price_data"]["recurring"] == {"interval": "month"}
    assert params["subscription_data"]["metadata"] == {"owner_id": str(owner), "plan_code": "pro"}
    plan.stripe_price_id = "price_123"
    params = stripe_flow.build_subscription_checkout(plan=plan, owner_id=owner, base_url="https://x.com")
    assert params["line_items"][0] == {"price": "price_123", "quantity": 1}


def test_admin_overview_lists_balance_and_plan(db):
    from api.v1.auth.users import get_current_admin
    from api.v1.billing.router import API_V1_ADMIN_BILLING_ROUTER

    async def prepare():
        owner = await _user(db)
        async with db() as session:
            await wallet.grant_credits(session, owner, 30, source="admin")
            await wallet.assign_plan(session, owner, await wallet.get_plan_by_code(session, "pro"))
            await session.commit()
        return owner

    owner = asyncio.run(prepare())
    app = FastAPI()
    app.include_router(API_V1_ADMIN_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    app.dependency_overrides[get_async_session] = session_override
    app.dependency_overrides[get_current_admin] = lambda: object()
    row = next(
        u for u in TestClient(app).get("/api/v1/admin/billing/overview").json()["users"]
        if u["user_id"] == str(owner)
    )
    assert row["plan_code"] == "pro"
    assert row["balance"] == pytest.approx(1530.0)  # 30 avulsos + 1500 do plano
    assert row["role"] == "user"


def test_credit_history_lists_only_own_grants_newest_first(db):
    from api.v1.auth.users import get_current_user

    async def prepare():
        me, other = await _user(db), await _user(db)
        async with db() as session:
            await wallet.grant_credits(session, me, 10, source="welcome", note="Boas-vindas")
            await wallet.grant_credits(session, me, 200, source="topup")
            await wallet.grant_credits(session, other, 999, source="admin")
            await session.commit()
        return me

    me = asyncio.run(prepare())
    app = FastAPI()
    app.include_router(API_V1_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    class Who:
        id = me

    app.dependency_overrides[get_async_session] = session_override
    app.dependency_overrides[get_current_user] = lambda: Who()
    rows = TestClient(app).get("/api/v1/billing/history").json()
    assert [row["source"] for row in rows] == ["topup", "welcome"]
    assert all(row["credits"] != 999 for row in rows)


def test_post_sends_form_encoded_body_with_real_httpx_client(monkeypatch):
    """Regressão: uma lista de pares fazia o httpx falhar ('sync request with AsyncClient')."""
    import asyncio

    import httpx

    from services.billing import stripe_client

    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = request.content.decode()
        seen["auth"] = request.headers["authorization"]
        return httpx.Response(200, json={"url": "https://checkout.stripe.com/c/pay/x"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        stripe_client.httpx,
        "AsyncClient",
        lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_abc")

    result = asyncio.run(
        stripe_client.create_checkout_session(
            {"mode": "subscription", "line_items": [{"quantity": 1}], "metadata": {"owner_id": "u1"}}
        )
    )
    assert result["url"].startswith("https://checkout.stripe.com")
    assert seen["auth"] == "Bearer sk_test_abc"
    assert "line_items%5B0%5D%5Bquantity%5D=1" in seen["body"]
    assert "metadata%5Bowner_id%5D=u1" in seen["body"]


def test_portal_cancellation_via_cancel_at_marks_end_of_cycle_and_can_be_undone(db):
    """APIs novas do Stripe cancelam com `cancel_at` e deixam cancel_at_period_end falso."""

    async def scenario():
        owner = await _user(db)
        meta = {"owner_id": str(owner), "plan_code": "pro"}
        async with db() as session:
            await stripe_flow.process_event(session, _event("evt_c1", "checkout.session.completed", {
                "mode": "subscription", "customer": "cus_c", "subscription": "sub_c",
                "client_reference_id": str(owner), "metadata": meta,
            }))
        end = int(time.time()) + 30 * 86400

        async def flag(event_id, **fields):
            async with db() as session:
                await stripe_flow.process_event(session, _event(event_id, "customer.subscription.updated", {
                    "id": "sub_c", "status": "active", "cancel_at_period_end": False,
                    "items": {"data": [{"current_period_end": end}]}, **fields,
                }))
            async with db() as session:
                return (await wallet.get_active_subscription(session, owner)).cancel_at_period_end

        return (
            await flag("evt_c2", cancel_at=end),
            await flag("evt_c3", cancel_at=None),
        )

    scheduled, undone = asyncio.run(scenario())
    assert scheduled is True
    assert undone is False


def test_only_create_and_cycle_invoices_grant_credits_and_payment_recovers_past_due(db):
    async def scenario():
        owner = await _user(db)
        meta = {"owner_id": str(owner), "plan_code": "starter"}
        end = int(time.time()) + 30 * 86400

        def invoice(event_id, reason):
            return _event(event_id, "invoice.paid", {
                "customer": "cus_r", "subscription": "sub_r",
                "billing_reason": reason,
                "subscription_details": {"metadata": meta},
                "lines": {"data": [{"period": {"start": int(time.time()), "end": end}}]},
            })

        async def run(event):
            async with db() as session:
                await stripe_flow.process_event(session, event)

        async def balance():
            async with db() as session:
                return await wallet.get_balance(session, owner)

        await run(invoice("evt_r1", "subscription_create"))
        after_create = await balance()
        await run(invoice("evt_r2", "subscription_update"))  # fatura de ajuste (R$ 0,00)
        await run(invoice("evt_r3", "manual"))
        after_adjustments = await balance()
        await run(_event("evt_r4", "invoice.payment_failed", {"subscription": "sub_r"}))
        async with db() as session:
            during_failure = await wallet.get_active_subscription(session, owner)
            features = wallet.effective_features(await session.get(Plan, during_failure.plan_id))
        await run(invoice("evt_r5", "subscription_cycle"))  # cobrança recuperada na renovação
        async with db() as session:
            recovered = await wallet.get_active_subscription(session, owner)
        return after_create, after_adjustments, during_failure.status, features, recovered.status, await balance()

    after_create, after_adjustments, failing, features, recovered, final = asyncio.run(scenario())
    assert after_create == pytest.approx(500.0)
    assert after_adjustments == pytest.approx(500.0)  # ajuste e manual não creditam
    assert failing == "past_due"
    assert features["smart_generation"] is False  # Starter: sem geração inteligente
    assert recovered == "active"
    assert final == pytest.approx(1000.0)  # a renovação creditou o novo ciclo


def test_past_due_keeps_plan_features_and_checkout_replaces_live_subscription(db):
    async def scenario():
        owner = await _user(db)
        async with db() as session:
            plan = await wallet.get_plan_by_code(session, "pro")
            sub = await wallet.assign_plan(session, owner, plan)
            sub.status = "past_due"
            session.add(sub)
            await session.commit()
        async with db() as session:
            current = await wallet.get_active_subscription(session, owner)
            features = wallet.effective_features(await session.get(Plan, current.plan_id))
        async with db() as session:
            starter = await wallet.get_plan_by_code(session, "starter")
            await wallet.assign_plan(session, owner, starter)
            await session.commit()
            statuses = (
                await session.scalars(
                    select(Subscription.status).where(Subscription.owner_id == owner)
                )
            ).all()
        return features, sorted(statuses)

    features, statuses = asyncio.run(scenario())
    assert features["smart_generation"] is True  # Pro mantido enquanto past_due
    assert statuses == ["active", "canceled"]  # a assinatura past_due foi substituída


def test_checkout_is_blocked_when_user_already_has_a_stripe_subscription(db, monkeypatch):
    """Um segundo checkout criaria outra assinatura no Stripe e cobraria em dobro."""
    from api.v1.auth.users import get_current_user

    created = []

    async def fake_create(params):
        created.append(params)
        return {"url": "https://checkout.stripe.com/c/pay/x"}

    monkeypatch.setattr(stripe_client, "create_checkout_session", fake_create)

    async def prepare():
        # Checkout usa preço fixo; sem ele cairia no Stripe de verdade (502).
        await _set_price_ids(db, starter="price_starter", pro="price_pro")
        owner = await _user(db)
        other = await _user(db)
        async with db() as session:
            await stripe_flow.process_event(session, _event("evt_s1", "checkout.session.completed", {
                "mode": "subscription", "customer": "cus_s", "subscription": "sub_s",
                "client_reference_id": str(owner), "metadata": {"owner_id": str(owner), "plan_code": "starter"},
            }))
        return owner, other

    owner, other = asyncio.run(prepare())
    app = FastAPI()
    app.include_router(API_V1_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    app.dependency_overrides[get_async_session] = session_override

    def call_as(user_id):
        class Who:
            id = user_id

        app.dependency_overrides[get_current_user] = lambda: Who()
        return TestClient(app).post("/api/v1/billing/checkout", json={"plan_code": "pro"})

    blocked = call_as(owner)
    assert blocked.status_code == 409
    assert "Gerenciar assinatura" in blocked.json()["detail"]
    assert created == []  # nada foi pedido ao Stripe

    allowed = call_as(other)  # sem assinatura: segue normalmente
    assert allowed.status_code == 200 and len(created) == 1

    me = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: type("Who", (), {"id": owner, "is_superuser": False})()
    assert me.get("/api/v1/billing/me").json()["subscription"]["managed_by_stripe"] is True


async def _set_price_ids(maker, **ids):
    async with maker() as session:
        for code, price_id in ids.items():
            plan = await wallet.get_plan_by_code(session, code)
            plan.stripe_price_id = price_id
            session.add(plan)
        await session.commit()


def _sub_event(event_id, price_id, end, **extra):
    return _event(event_id, "customer.subscription.updated", {
        "id": "sub_p", "status": "active", "cancel_at_period_end": False,
        "items": {"data": [{"price": {"id": price_id}, "current_period_end": end}]},
        **extra,
    })


def test_portal_upgrade_grants_credit_difference_once_and_downgrade_waits_for_the_cycle(db):
    async def scenario():
        await _set_price_ids(db, starter="price_starter", pro="price_pro")
        owner = await _user(db)
        end = int(time.time()) + 30 * 86400
        meta = {"owner_id": str(owner), "plan_code": "starter"}

        async def run(event):
            async with db() as session:
                await stripe_flow.process_event(session, event)

        async def snapshot():
            async with db() as session:
                sub = await wallet.get_active_subscription(session, owner)
                plan = await session.get(Plan, sub.plan_id)
                return plan.code, await wallet.get_balance(session, owner)

        await run(_event("evt_p1", "checkout.session.completed", {
            "mode": "subscription", "customer": "cus_p", "subscription": "sub_p",
            "client_reference_id": str(owner), "metadata": meta,
        }))
        await run(_event("evt_p2", "invoice.paid", {
            "customer": "cus_p", "subscription": "sub_p", "billing_reason": "subscription_create",
            "subscription_details": {"metadata": meta},
            "lines": {"data": [{"price": {"id": "price_starter"}, "period": {"start": int(time.time()), "end": end}}]},
        }))
        start_state = await snapshot()

        await run(_sub_event("evt_p3", "price_pro", end))  # upgrade no portal
        upgraded = await snapshot()
        await run(_sub_event("evt_p4", "price_pro", end))  # outro evento, mesmo plano
        await run(_event("evt_p5", "invoice.paid", {  # fatura de proporcional do upgrade
            "customer": "cus_p", "subscription": "sub_p", "billing_reason": "subscription_update",
            "lines": {"data": [{"price": {"id": "price_pro"}, "period": {"start": int(time.time()), "end": end}}]},
        }))
        after_repeat = await snapshot()

        await run(_sub_event("evt_p6", "price_starter", end))  # redução volta ao Starter
        downgraded = await snapshot()
        await run(_event("evt_p7", "invoice.paid", {  # renovação já cobra o plano novo
            "customer": "cus_p", "subscription": "sub_p", "billing_reason": "subscription_cycle",
            "lines": {"data": [{"price": {"id": "price_starter"}, "period": {"start": end, "end": end + 30 * 86400}}]},
        }))
        return start_state, upgraded, after_repeat, downgraded, await snapshot()

    start_state, upgraded, after_repeat, downgraded, renewed = asyncio.run(scenario())
    assert start_state == ("starter", pytest.approx(500.0))
    assert upgraded == ("pro", pytest.approx(1500.0))  # +1000 de diferença na hora
    assert after_repeat == ("pro", pytest.approx(1500.0))  # sem crédito repetido
    assert downgraded == ("starter", pytest.approx(1500.0))  # redução não tira nem dá crédito
    assert renewed == ("starter", pytest.approx(2000.0))  # renovação concede o Starter


def test_unknown_or_inline_price_never_changes_the_plan(db):
    async def scenario():
        owner = await _user(db)
        meta = {"owner_id": str(owner), "plan_code": "pro"}
        async with db() as session:
            await stripe_flow.process_event(session, _event("evt_u1", "checkout.session.completed", {
                "mode": "subscription", "customer": "cus_u", "subscription": "sub_p",
                "client_reference_id": str(owner), "metadata": meta,
            }))
        async with db() as session:
            await stripe_flow.process_event(session, _sub_event("evt_u2", "price_desconhecido", int(time.time()) + 100))
        async with db() as session:
            sub = await wallet.get_active_subscription(session, owner)
            return (await session.get(Plan, sub.plan_id)).code, await wallet.get_balance(session, owner)

    assert asyncio.run(scenario()) == ("pro", 0.0)


def test_catalog_reuses_matching_price_and_creates_missing_ones(db, monkeypatch):
    from services.billing import stripe_catalog

    created, products = [], {"rainha-starter": {"id": "rainha-starter"}}

    async def find(lookup_key):
        if lookup_key == "starter":
            return {"id": "price_old", "unit_amount": 4900, "currency": "brl", "recurring": {"interval": "month"}}
        if lookup_key == "pro":  # preço mudou: não serve mais
            return {"id": "price_stale", "unit_amount": 1, "currency": "brl", "recurring": {"interval": "month"}}
        return None

    async def get_product(product_id):
        return products.get(product_id)

    async def create_product(product_id, name, metadata):
        products[product_id] = {"id": product_id}
        return products[product_id]

    async def create_price(**kwargs):
        created.append(kwargs)
        return {"id": f"price_new_{kwargs['lookup_key']}"}

    monkeypatch.setattr(stripe_client, "find_price_by_lookup_key", find)
    monkeypatch.setattr(stripe_client, "get_product", get_product)
    monkeypatch.setattr(stripe_client, "create_product", create_product)
    monkeypatch.setattr(stripe_client, "create_price", create_price)

    async def scenario():
        async with db() as session:
            starter = await wallet.get_plan_by_code(session, "starter")
            pro = await wallet.get_plan_by_code(session, "pro")
            yearly = await wallet.get_plan_by_code(session, "pro-anual")
            ids = [await stripe_catalog.ensure_plan_price(session, p) for p in (starter, pro, yearly)]
            await session.commit()
            return ids, starter.stripe_price_id

    ids, saved = asyncio.run(scenario())
    assert ids == ["price_old", "price_new_pro", "price_new_pro-anual"]
    assert saved == "price_old"
    assert [c["lookup_key"] for c in created] == ["pro", "pro-anual"]
    assert created[1]["interval"] == "year" and created[1]["product_id"] == "rainha-pro"
    assert {"rainha-pro"} <= set(products)  # produto criado uma vez e compartilhado


def test_portal_configuration_enables_plan_switch_between_fixed_prices():
    from services.billing import stripe_catalog

    def plan(code, price_id):
        return Plan(code=code, name=code, price_cents=1, credits_per_period=1.0, stripe_price_id=price_id)

    config = stripe_catalog.portal_configuration([
        plan("starter", "p1"), plan("starter-anual", "p2"), plan("pro", "p3"), plan("business", None),
    ])
    update = config["features"]["subscription_update"]
    assert update["enabled"] is True and update["proration_behavior"] == "always_invoice"
    assert update["products"] == [
        {"product": "rainha-starter", "prices": ["p1", "p2"]},
        {"product": "rainha-pro", "prices": ["p3"]},  # plano sem preço fixo fica de fora
    ]
    conditions = update["schedule_at_period_end"]["conditions"]
    assert {"type": "decreasing_item_amount"} in conditions
    assert {"type": "shortening_interval"} in conditions  # nome aceito pelo Stripe
    assert config["features"]["subscription_cancel"]["mode"] == "at_period_end"
    # o formato aninhado vira campos de formulário aceitos pelo Stripe
    flat = dict(stripe_client._flatten(config))
    assert flat["features[subscription_update][products][0][prices][1]"] == "p2"


def test_editing_plan_price_drops_stripe_price_and_sync_route_runs_catalog_sync(db, monkeypatch):
    from api.v1.auth.users import get_current_admin
    from api.v1.billing.router import API_V1_ADMIN_BILLING_ROUTER
    from services.billing import stripe_catalog

    async def fake_sync(session):
        return {"prices": {"starter": "price_x"}, "portal_configuration": "bpc_1"}

    monkeypatch.setattr(stripe_catalog, "sync_stripe_catalog", fake_sync)
    asyncio.run(_set_price_ids(db, starter="price_starter"))

    app = FastAPI()
    app.include_router(API_V1_ADMIN_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    app.dependency_overrides[get_async_session] = session_override
    client = TestClient(app)

    app.dependency_overrides[get_current_admin] = lambda: object()
    assert client.post("/api/v1/admin/billing/stripe/sync").json()["portal_configuration"] == "bpc_1"

    plans = client.get("/api/v1/admin/billing/plans").json()
    starter = next(p for p in plans if p["code"] == "starter")
    client.patch(f"/api/v1/admin/billing/plans/{starter['id']}", json={"name": "Starter!"})

    async def price_id():
        async with db() as session:
            return (await wallet.get_plan_by_code(session, "starter")).stripe_price_id

    assert asyncio.run(price_id()) == "price_starter"  # renomear não mexe no preço
    client.patch(f"/api/v1/admin/billing/plans/{starter['id']}", json={"price_cents": 5900})
    assert asyncio.run(price_id()) is None  # preço mudou: novo preço fixo na próxima vez


def test_sync_route_is_admin_only(db, monkeypatch):
    """Sem login → 401; usuário comum → 403; só o admin chega ao Stripe."""
    from types import SimpleNamespace

    from fastapi import HTTPException

    from api.v1.auth.users import get_current_user
    from api.v1.billing.router import API_V1_ADMIN_BILLING_ROUTER
    from services.billing import stripe_catalog

    calls = []

    async def fake_sync(session):
        calls.append(1)
        return {"prices": {}, "portal_configuration": "bpc_1"}

    monkeypatch.setattr(stripe_catalog, "sync_stripe_catalog", fake_sync)

    app = FastAPI()
    app.include_router(API_V1_ADMIN_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    app.dependency_overrides[get_async_session] = session_override
    client = TestClient(app)
    url = "/api/v1/admin/billing/stripe/sync"

    def anonymous():
        raise HTTPException(status_code=401, detail="Unauthorized")

    app.dependency_overrides[get_current_user] = anonymous
    assert client.post(url).status_code == 401

    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(is_superuser=False)
    assert client.post(url).status_code == 403
    assert calls == []  # nenhuma chamada ao Stripe para quem não é admin

    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(is_superuser=True)
    assert client.post(url).status_code == 200
    assert calls == [1]


def test_embedded_checkout_returns_client_secret_and_only_allows_card(db, monkeypatch):
    """Com a chave publicável, o checkout vem para dentro da página; sem ela, cai na página do Stripe."""
    from api.v1.auth.users import get_current_user

    created = []

    async def fake_create(params):
        created.append(params)
        if params.get("ui_mode") == "embedded_page":
            return {"client_secret": "cs_test_secret"}
        return {"url": "https://checkout.stripe.com/c/pay/x"}

    monkeypatch.setattr(stripe_client, "create_checkout_session", fake_create)
    asyncio.run(_set_price_ids(db, pro="price_pro"))
    owner = asyncio.run(_user(db))

    app = FastAPI()
    app.include_router(API_V1_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    app.dependency_overrides[get_async_session] = session_override
    app.dependency_overrides[get_current_user] = lambda: type("Who", (), {"id": owner, "is_superuser": False})()
    client = TestClient(app)

    def checkout(embedded):
        return client.post("/api/v1/billing/checkout", json={"plan_code": "pro", "embedded": embedded})

    monkeypatch.setenv("STRIPE_PUBLISHABLE_KEY", "pk_test_abc")
    body = checkout(True).json()
    assert body == {"client_secret": "cs_test_secret", "publishable_key": "pk_test_abc"}
    params = created[-1]
    assert params["ui_mode"] == "embedded_page"
    assert params["return_url"].endswith("/plano?checkout=sucesso")
    assert "success_url" not in params and "cancel_url" not in params
    assert params["allowed_payment_method_types"] == ["card"]

    assert "url" in checkout(False).json()  # fluxo hospedado continua igual
    assert "success_url" in created[-1] and "ui_mode" not in created[-1]
    assert created[-1]["allowed_payment_method_types"] == ["card"]

    monkeypatch.delenv("STRIPE_PUBLISHABLE_KEY")
    assert "url" in checkout(True).json()  # sem chave publicável: página do Stripe
    assert "ui_mode" not in created[-1]


def test_topup_checkout_can_be_embedded_and_only_allows_card(db, monkeypatch):
    """Compra avulsa: com a chave publicável abre dentro da página (volta em /creditos); sem ela, hospedada."""
    from api.v1.auth.users import get_current_user

    created = []

    async def fake_create(params):
        created.append(params)
        if params.get("ui_mode") == "embedded_page":
            return {"client_secret": "cs_test_topup"}
        return {"url": "https://checkout.stripe.com/c/pay/t"}

    monkeypatch.setattr(stripe_client, "create_checkout_session", fake_create)
    owner = asyncio.run(_user(db))
    app = FastAPI()
    app.include_router(API_V1_BILLING_ROUTER)

    async def session_override():
        async with db() as session:
            yield session

    app.dependency_overrides[get_async_session] = session_override
    app.dependency_overrides[get_current_user] = lambda: type("Who", (), {"id": owner, "is_superuser": False})()
    client = TestClient(app)

    monkeypatch.setenv("STRIPE_PUBLISHABLE_KEY", "pk_test_abc")
    body = client.post("/api/v1/billing/topup", json={"pack": "small", "embedded": True}).json()
    assert body == {"client_secret": "cs_test_topup", "publishable_key": "pk_test_abc"}
    params = created[-1]
    assert params["ui_mode"] == "embedded_page"
    assert params["return_url"].endswith("/creditos?checkout=sucesso")
    assert "success_url" not in params and "cancel_url" not in params
    assert params["allowed_payment_method_types"] == ["card"]
    assert params["metadata"]["kind"] == "topup"

    assert "url" in client.post("/api/v1/billing/topup", json={"pack": "small"}).json()
    assert "success_url" in created[-1] and "ui_mode" not in created[-1]

    monkeypatch.setenv("STRIPE_PUBLISHABLE_KEY", "")
    assert "url" in client.post("/api/v1/billing/topup", json={"pack": "small", "embedded": True}).json()
