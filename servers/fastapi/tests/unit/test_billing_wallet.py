import asyncio
import uuid
from datetime import timedelta

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.stripe_event import StripeEvent
from models.sql.subscription import Subscription
from models.sql.user import User
from services.billing import enforcement, metering, wallet
from utils.datetime_utils import get_current_utc_datetime


@pytest.fixture
def db(tmp_path, monkeypatch):
    from models.sql.usage_event import UsageEvent

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'wallet.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            for model in (User, UsageEvent, Plan, Subscription, CreditGrant, StripeEvent):
                await conn.run_sync(model.__table__.create)

    asyncio.run(create())
    import services.database as database

    monkeypatch.setattr(database, "async_session_maker", maker)
    monkeypatch.setenv("BILLING_ENABLED", "true")
    yield maker
    asyncio.run(engine.dispose())


async def _user(maker) -> uuid.UUID:
    user_id = uuid.uuid4()
    async with maker() as session:
        session.add(User(id=user_id, username=f"u{user_id.hex[:6]}", hashed_password="x"))
        await session.commit()
    return user_id


def test_debit_consumes_earliest_expiry_first_and_ignores_expired(db):
    async def scenario():
        owner = await _user(db)
        now = get_current_utc_datetime()
        async with db() as session:
            await wallet.grant_credits(session, owner, 10, source="admin")  # sem validade
            await wallet.grant_credits(
                session, owner, 10, source="topup", expires_at=now + timedelta(days=1)
            )
            await wallet.grant_credits(
                session, owner, 99, source="topup", expires_at=now - timedelta(days=1)
            )  # vencido: não conta
            await session.commit()
            assert await wallet.get_balance(session, owner) == 20
            await wallet.debit_credits(session, owner, 12)
            await session.commit()
            rows = (
                await session.execute(
                    CreditGrant.__table__.select().where(CreditGrant.owner_id == owner)
                )
            ).all()
            remaining = {r.source + str(r.credits): r.remaining for r in rows}
            return await wallet.get_balance(session, owner), remaining


    balance, remaining = asyncio.run(scenario())
    assert balance == pytest.approx(8)
    assert remaining["topup10.0"] == 0  # o que vence antes saiu primeiro
    assert remaining["admin10.0"] == pytest.approx(8)


def test_soft_limit_overdraft_blocks_next_request(db):
    async def scenario():
        owner = await _user(db)
        async with db() as session:
            await wallet.grant_credits(session, owner, 1, source="admin")
            await wallet.debit_credits(session, owner, 3)  # termina negativo
            await session.commit()
            balance = await wallet.get_balance(session, owner)
        blocked = await enforcement.check_credits(
            path="/api/v1/ppt/presentation/generate", user_id=owner, is_admin=False
        )
        return balance, blocked

    balance, blocked = asyncio.run(scenario())
    assert balance == pytest.approx(-2)
    assert blocked is not None and blocked.status_code == 402


def test_enforcement_allows_admin_nonbillable_paths_and_positive_balance(db, monkeypatch):
    async def scenario():
        owner = await _user(db)
        async with db() as session:
            await wallet.grant_credits(session, owner, 5, source="admin")
            await session.commit()
        results = {
            "positive": await enforcement.check_credits(
                path="/api/v1/ppt/presentation/generate", user_id=owner, is_admin=False
            ),
            "admin": await enforcement.check_credits(
                path="/api/v1/ppt/presentation/generate", user_id=uuid.uuid4(), is_admin=True
            ),
            "other_path": await enforcement.check_credits(
                path="/api/v1/ppt/presentation/export", user_id=uuid.uuid4(), is_admin=False
            ),
        }
        monkeypatch.setenv("BILLING_ENABLED", "false")
        results["disabled"] = await enforcement.check_credits(
            path="/api/v1/ppt/presentation/generate", user_id=uuid.uuid4(), is_admin=False
        )
        return results

    assert all(value is None for value in asyncio.run(scenario()).values())


def test_assign_plan_replaces_subscription_and_grants_cycle(db):
    async def scenario():
        owner = await _user(db)
        async with db() as session:
            assert await wallet.seed_default_plans(session) == 6
            assert await wallet.seed_default_plans(session) == 0  # idempotente
            starter = await wallet.get_plan_by_code(session, "starter")
            pro = await wallet.get_plan_by_code(session, "pro")
            await wallet.assign_plan(session, owner, starter)
            await wallet.assign_plan(session, owner, pro)
            await session.commit()
            active = await wallet.get_active_subscription(session, owner)
            return active.plan_id == pro.id, await wallet.get_balance(session, owner), (
                starter.credits_per_period + pro.credits_per_period
            )

    is_pro, balance, expected = asyncio.run(scenario())
    assert is_pro
    assert balance == pytest.approx(expected)


def test_metering_persist_debits_wallet(db):
    async def scenario():
        owner = await _user(db)
        async with db() as session:
            await wallet.grant_credits(session, owner, 100, source="admin")
            await session.commit()
        await metering._persist(
            metering.UsageRecord(
                kind="llm", owner_id=owner, provider="openai", model="m",
                input_tokens=1000, output_tokens=1000,
            )
        )
        async with db() as session:
            return await wallet.get_balance(session, owner)

    assert asyncio.run(scenario()) == pytest.approx(100 - 0.25)


@pytest.mark.parametrize(
    "path,expected",
    [
        ("/api/v1/ppt/presentation/generate", True),
        ("/api/v1/ppt/presentation/stream/abc", True),
        ("/api/v1/ppt/outlines/stream/abc", True),
        ("/api/v2/ppt/presentation/generate/smart/async", True),
        ("/api/v1/ppt/presentation/abc/regenerate", True),
        ("/api/v1/ppt/presentation/abc/export", False),
        ("/api/v1/billing/me", False),
        ("/api/v1/ppt/files/upload", False),
    ],
)
def test_billable_paths(path, expected):
    assert enforcement.is_billable_path(path) is expected


def test_detect_crossing_thresholds():
    from enums.webhook_event import WebhookEvent
    from services.billing.notifications import detect_crossing, low_threshold

    assert low_threshold(500) == pytest.approx(75)
    assert low_threshold(None) == 10
    assert detect_crossing(100, 70, 75) == WebhookEvent.CREDITS_LOW
    assert detect_crossing(70, 60, 75) is None  # já estava baixo
    assert detect_crossing(5, 0, 75) == WebhookEvent.CREDITS_EXHAUSTED
    assert detect_crossing(100, -3, 75) == WebhookEvent.CREDITS_EXHAUSTED  # pula o "baixo"
    assert detect_crossing(0, -2, 75) is None  # já estava zerado
    assert detect_crossing(200, 150, 75) is None


def test_feature_gating_by_plan(db):
    async def scenario():
        owner = await _user(db)
        async with db() as session:
            await wallet.seed_default_plans(session)
            await wallet.grant_credits(session, owner, 100, source="admin")
            await session.commit()
        smart = "/api/v2/ppt/presentation/generate/smart"
        templates = "/api/v1/ppt/template/async"

        async def check(path):
            return await enforcement.check_credits(path=path, user_id=owner, is_admin=False)

        no_plan = await check(smart)
        async with db() as session:
            await wallet.assign_plan(session, owner, await wallet.get_plan_by_code(session, "starter"))
            await session.commit()
        starter = await check(smart)
        async with db() as session:
            await wallet.assign_plan(session, owner, await wallet.get_plan_by_code(session, "pro"))
            await session.commit()
        return no_plan, starter, await check(smart), await check(templates)

    no_plan, starter, pro_smart, pro_templates = asyncio.run(scenario())
    assert no_plan.status_code == 403 and starter.status_code == 403
    assert pro_smart is None  # pro tem geração inteligente
    assert pro_templates.status_code == 403  # mas não templates personalizados


def test_seed_completes_features_of_existing_plans(db):
    async def scenario():
        async with db() as session:
            await wallet.seed_default_plans(session)
            plan = await wallet.get_plan_by_code(session, "pro")
            plan.features = {}
            session.add(plan)
            await session.commit()
            assert await wallet.seed_default_plans(session) == 0
            await session.commit()
            return (await wallet.get_plan_by_code(session, "pro")).features

    assert asyncio.run(scenario())["smart_generation"] is True


def test_seed_adds_new_feature_keys_without_overwriting_admin_choices(db):
    async def scenario():
        async with db() as session:
            await wallet.seed_default_plans(session)
            plan = await wallet.get_plan_by_code(session, "pro")
            # Plano gravado antes do Kit de Marca, com uma escolha do admin.
            plan.features = {"smart_generation": False, "custom_templates": False}
            session.add(plan)
            await session.commit()
            await wallet.seed_default_plans(session)
            await session.commit()
            return (await wallet.get_plan_by_code(session, "pro")).features

    features = asyncio.run(scenario())
    assert features["brand_kit"] is True
    assert features["smart_generation"] is False


def test_persist_notifies_when_balance_crosses(db, monkeypatch):
    from services.billing import notifications

    sent = []

    async def fake_notify(owner_id, event, balance):
        sent.append((owner_id, event.value))

    monkeypatch.setattr(notifications, "notify_balance_crossing", fake_notify)

    async def scenario():
        owner = await _user(db)
        async with db() as session:
            await wallet.grant_credits(session, owner, 1, source="admin")
            await session.commit()
        record = metering.UsageRecord(
            kind="llm", owner_id=owner, provider="p", model="m",
            input_tokens=4000, output_tokens=4000,  # 1.0 crédito
        )
        await metering._persist(record)
        await metering._persist(record)  # já zerado: não repete o aviso
        return owner

    owner = asyncio.run(scenario())
    assert sent == [(owner, "credits.exhausted")]


def test_notify_sends_email_and_only_owner_webhooks(db, monkeypatch):
    from enums.webhook_event import WebhookEvent
    from models.sql.webhook_subscription import WebhookSubscription
    from services import webhook_service
    from services.billing import notifications
    from services.signup import mailer

    emails, hooks = [], []

    async def fake_email(to, subject, body):
        emails.append(to)

    async def fake_request(subscription, data):
        hooks.append((subscription.url, data["event"]))

    monkeypatch.setattr(mailer, "send_email", fake_email)
    monkeypatch.setattr(
        webhook_service.WebhookService, "send_request_to_webhook", staticmethod(fake_request)
    )

    async def scenario():
        owner, other = await _user(db), await _user(db)
        async with db() as session:
            await session.execute(
                User.__table__.update().where(User.id == owner).values(email="dono@example.com")
            )
            for who, url in ((owner, "https://dono"), (other, "https://outro")):
                session.add(WebhookSubscription(
                    owner_id=who, url=url, event=WebhookEvent.CREDITS_LOW.value
                ))
            await session.commit()
        await notifications.notify_balance_crossing(owner, WebhookEvent.CREDITS_LOW, 12.0)

    import models.sql.webhook_subscription as ws
    async def create_table():
        async with db().bind.begin() as conn:
            await conn.run_sync(ws.WebhookSubscription.__table__.create)
    asyncio.run(create_table())
    asyncio.run(scenario())
    assert emails == ["dono@example.com"]
    assert hooks == [("https://dono", "credits.low")]
