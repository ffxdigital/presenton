"""Kit de Marca restrito aos planos pagos (decisão de 2026-12-09).

Com a cobrança ligada, só quem tem plano com o recurso `brand_kit` cria ou
altera o kit, envia logo e tem o kit aplicado na geração. Admin e instalações
sem cobrança continuam liberados.
"""

import asyncio
import io
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from api.v1.auth.context import (
    reset_current_owner_id,
    reset_current_owner_is_admin,
    set_current_owner_id,
    set_current_owner_is_admin,
)
from api.v1.ppt.endpoints.brand_kit import BRAND_KIT_ROUTER
from models.sql.brand_kit import BrandKit
from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.subscription import Subscription
from models.sql.user import User
from services import database as _database_events  # noqa: F401
from services.billing import wallet
from services.brand_kit_service import resolve_brand_kit_application
from services.database import get_async_session

KIT = {"name": "Acme", "colors": {"primary": "#0a5"}}


def _png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (8, 8), color=(255, 0, 0)).save(buffer, format="PNG")
    return buffer.getvalue()


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(tmp_path))
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("PRESENTON_BRAND_KIT", "1")
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def setup():
        async with engine.begin() as conn:
            for model in (User, BrandKit, Plan, Subscription, CreditGrant):
                await conn.run_sync(model.__table__.create)
        async with maker() as session:
            await wallet.seed_default_plans(session)
            await session.commit()

    asyncio.run(setup())

    async def session_dep():
        async with maker() as session:
            yield session

    app = FastAPI()

    @app.middleware("http")
    async def fake_auth(request, call_next):
        owner = request.headers.get("x-owner")
        token = set_current_owner_id(uuid.UUID(owner) if owner else None)
        admin = set_current_owner_is_admin(request.headers.get("x-admin") == "1")
        try:
            return await call_next(request)
        finally:
            reset_current_owner_is_admin(admin)
            reset_current_owner_id(token)

    app.include_router(BRAND_KIT_ROUTER)
    app.dependency_overrides[get_async_session] = session_dep
    return TestClient(app), maker


def _user(maker, plan_code=None) -> uuid.UUID:
    owner = uuid.uuid4()

    async def run():
        async with maker() as session:
            session.add(User(id=owner, username=f"u{owner.hex[:6]}", hashed_password="x"))
            await session.flush()
            if plan_code:
                plan = await wallet.get_plan_by_code(session, plan_code)
                await wallet.assign_plan(session, owner, plan)
            await session.commit()

    asyncio.run(run())
    return owner


def _as(owner, admin=False):
    headers = {"x-owner": str(owner)}
    if admin:
        headers["x-admin"] = "1"
    return headers


def test_every_paid_plan_includes_brand_kit_and_no_plan_does_not():
    assert all(spec["features"]["brand_kit"] for spec in wallet.DEFAULT_PLANS)
    assert wallet.effective_features(None)["brand_kit"] is False


def test_account_without_plan_cannot_save_kit_or_upload_logo(env):
    client, maker = env
    owner = _user(maker)

    status = client.get("/brand-kit/status", headers=_as(owner)).json()
    assert status == {"generation_enabled": True, "plan_allowed": False}

    response = client.put("/brand-kit", json=KIT, headers=_as(owner))
    assert response.status_code == 403
    assert response.json()["code"] == "feature_not_in_plan"
    assert response.json()["feature"] == "brand_kit"

    logo = client.post(
        "/brand-kit/logo?variant=light",
        files={"file": ("logo.png", _png(), "image/png")},
        headers=_as(owner),
    )
    assert logo.status_code == 403


def test_paid_plan_and_admin_can_save_kit(env):
    client, maker = env
    paid = _user(maker, "starter")
    admin = _user(maker)

    assert client.get("/brand-kit/status", headers=_as(paid)).json()["plan_allowed"] is True
    assert client.put("/brand-kit", json=KIT, headers=_as(paid)).status_code == 200
    assert client.put("/brand-kit", json=KIT, headers=_as(admin, admin=True)).status_code == 200


def test_billing_disabled_keeps_kit_open(env, monkeypatch):
    client, maker = env
    monkeypatch.setenv("BILLING_ENABLED", "false")
    owner = _user(maker)
    assert client.get("/brand-kit/status", headers=_as(owner)).json()["plan_allowed"] is True
    assert client.put("/brand-kit", json=KIT, headers=_as(owner)).status_code == 200


def test_generation_ignores_saved_kit_after_leaving_paid_plan(env):
    _client, maker = env
    owner = _user(maker, "pro")

    async def resolve():
        async with maker() as session:
            token = set_current_owner_id(owner)
            try:
                return await resolve_brand_kit_application(session, True)
            finally:
                reset_current_owner_id(token)

    async def save_kit_and_cancel():
        async with maker() as session:
            session.add(
                BrandKit(
                    owner_id=owner,
                    name="Acme",
                    enabled=True,
                    colors={"primary": "#00AA55"},
                )
            )
            await session.commit()

    asyncio.run(save_kit_and_cancel())
    assert asyncio.run(resolve()) is not None

    async def cancel():
        async with maker() as session:
            subscription = await wallet.get_active_subscription(session, owner)
            subscription.status = "canceled"
            session.add(subscription)
            await session.commit()

    asyncio.run(cancel())
    assert asyncio.run(resolve()) is None
