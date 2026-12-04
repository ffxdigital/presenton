"""Cenários com o Stripe de teste (test clocks), repetindo o roteiro que antes era manual.

Só rodam sob demanda (`STRIPE_LIVE_TESTS=1`) e só com chave `sk_test_`: criam cliente,
relógio e assinatura reais no modo de teste e apagam tudo no final. Os eventos que o
Stripe gera são entregues ao `process_event` do app, numa base SQLite temporária.
"""

import asyncio
import os
import time
import uuid
from dataclasses import dataclass, field

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.stripe_event import StripeEvent
from models.sql.subscription import Subscription
from models.sql.usage_event import UsageEvent
from models.sql.user import User
from services.billing import stripe_catalog, stripe_client, stripe_flow, wallet

DAY = 86400
HOP_SECONDS = 55 * DAY  # o Stripe só deixa avançar 2 intervalos do menor preço por vez


def pytest_collection_modifyitems(config, items):
    key = os.environ.get("STRIPE_SECRET_KEY", "")
    enabled = os.environ.get("STRIPE_LIVE_TESTS") == "1" and key.startswith("sk_test_")
    if enabled:
        return
    reason = "defina STRIPE_LIVE_TESTS=1 e uma STRIPE_SECRET_KEY sk_test_ (nunca a chave live)"
    for item in items:
        if "stripe_live" in str(item.fspath):
            item.add_marker(pytest.mark.skip(reason=reason))


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


@dataclass
class Lab:
    maker: object
    owner: uuid.UUID
    started: int
    clock_id: str = ""
    customer_id: str = ""
    subscription_id: str = ""
    prices: dict = field(default_factory=dict)

    # -- Stripe -----------------------------------------------------------------
    async def subscribe(self, plan_code: str, payment_method: str = "pm_card_visa") -> None:
        clock = await stripe_client._request(
            "POST", "/test_helpers/test_clocks", {"frozen_time": int(time.time()), "name": "suite"}
        )
        self.clock_id = clock["id"]
        customer = await stripe_client._request("POST", "/customers", {
            "name": "suite", "test_clock": self.clock_id, "payment_method": payment_method,
            "invoice_settings": {"default_payment_method": payment_method},
        })
        self.customer_id = customer["id"]
        sub = await stripe_client._request("POST", "/subscriptions", {
            "customer": self.customer_id,
            "items": [{"price": self.prices[plan_code]}],
            "metadata": {"owner_id": str(self.owner), "plan_code": plan_code},
        })
        self.subscription_id = sub["id"]

    async def subscription(self) -> dict:
        return await stripe_client._request("GET", f"/subscriptions/{self.subscription_id}")

    async def advance_to(self, target: int) -> None:
        while True:
            clock = await stripe_client._request("GET", f"/test_helpers/test_clocks/{self.clock_id}")
            frozen = int(clock["frozen_time"])
            if frozen >= target:
                return
            await stripe_client._request(
                "POST", f"/test_helpers/test_clocks/{self.clock_id}/advance",
                {"frozen_time": min(frozen + HOP_SECONDS, target)},
            )
            for _ in range(60):
                clock = await stripe_client._request("GET", f"/test_helpers/test_clocks/{self.clock_id}")
                if clock["status"] == "ready":
                    break
                await asyncio.sleep(3)

    async def cleanup(self) -> None:
        if self.clock_id:
            try:
                await stripe_client._request("DELETE", f"/test_helpers/test_clocks/{self.clock_id}")
            except stripe_client.StripeError:
                pass

    # -- Webhooks (entrega dos eventos ao app) ---------------------------------
    async def deliver_events(self) -> int:
        events: list[dict] = []
        starting_after = None
        while True:
            params = {"limit": 100, "created": {"gte": self.started - 5}}
            if starting_after:
                params["starting_after"] = starting_after
            page = await stripe_client._request("GET", "/events", params=params)
            events.extend(page["data"])
            if not page.get("has_more"):
                break
            starting_after = page["data"][-1]["id"]
        mine = [
            e for e in events
            if ((e.get("data") or {}).get("object") or {}).get("customer") == self.customer_id
        ]
        mine.sort(key=lambda e: (e["created"], e["id"]))
        handled = 0
        for event in mine:
            async with self.maker() as session:
                handled += int(await stripe_flow.process_event(session, event))
        return handled

    async def wait_for(self, check, timeout: int = 90):
        """Entrega os eventos até `check(state)` ficar verdadeiro (o Stripe publica com atraso)."""
        deadline = time.time() + timeout
        state = None
        while time.time() < deadline:
            await self.deliver_events()
            state = await self.state()
            if check(state):
                return state
            await asyncio.sleep(4)
        raise AssertionError(f"condição não atingida em {timeout}s; estado final: {state}")

    # -- Estado local ----------------------------------------------------------
    async def state(self) -> dict:
        async with self.maker() as session:
            subs = (await session.execute(
                select(Subscription, Plan.code).join(Plan, Plan.id == Subscription.plan_id)
                .where(Subscription.owner_id == self.owner).order_by(Subscription.created_at)
            )).all()
            live = [(s, code) for s, code in subs if s.status in wallet.LIVE_SUBSCRIPTION_STATUSES]
            grants = (await session.scalars(
                select(CreditGrant).where(CreditGrant.owner_id == self.owner).order_by(CreditGrant.created_at)
            )).all()
        current = live[-1] if live else None
        return {
            "plan": current[1] if current else None,
            "status": current[0].status if current else (subs[-1][0].status if subs else None),
            "lots": [(g.source, g.credits, g.note) for g in grants],
            "credits": sorted(g.credits for g in grants if g.source == "plan_cycle"),
        }


@pytest.fixture
def lab(tmp_path, monkeypatch):
    monkeypatch.setenv("BILLING_ENABLED", "true")
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'live.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)
    owner = uuid.uuid4()

    async def prepare():
        async with engine.begin() as conn:
            for model in (User, UsageEvent, Plan, Subscription, CreditGrant, StripeEvent):
                await conn.run_sync(model.__table__.create)
        prices = {}
        async with maker() as session:
            await wallet.seed_default_plans(session)
            session.add(User(id=owner, username=f"suite{owner.hex[:6]}", hashed_password="x"))
            await session.commit()
            for code in ("starter", "pro", "business", "starter-anual", "pro-anual", "business-anual"):
                plan = await wallet.get_plan_by_code(session, code)
                prices[code] = await stripe_catalog.ensure_plan_price(session, plan)
            await session.commit()
        return prices

    started = int(time.time())
    environment = Lab(maker=maker, owner=owner, started=started)
    environment.prices = run(prepare())
    yield environment
    run(environment.cleanup())
    run(engine.dispose())
