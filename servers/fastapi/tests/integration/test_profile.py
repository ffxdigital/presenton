import asyncio
import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.v1.auth.router import API_V1_AUTH_ROUTER
from api.v1.profile.router import API_V1_PROFILE_ROUTER
from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.subscription import Subscription
from models.sql.user import User
from services.billing import wallet
from services.database import get_async_session
from services.signup import mailer, ratelimit
from utils.datetime_utils import get_current_utc_datetime


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("USER_CONFIG_PATH", str(tmp_path / "userConfig.json"))
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(tmp_path / "data"))
    monkeypatch.delenv("DISABLE_AUTH", raising=False)
    monkeypatch.delenv("TURNSTILE_SECRET_KEY", raising=False)
    monkeypatch.setenv("ENABLE_PUBLIC_SIGNUP", "true")
    ratelimit.reset()

    async def fake_send(to, link):
        return True

    monkeypatch.setattr(mailer, "send_verification_email", fake_send)

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'profile.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            for table in (User, CreditGrant, Plan, Subscription):
                await conn.run_sync(table.__table__.create)

    asyncio.run(create())

    async def override():
        async with maker() as session:
            yield session

    app = FastAPI()
    app.include_router(API_V1_AUTH_ROUTER)
    app.include_router(API_V1_PROFILE_ROUTER)
    app.dependency_overrides[get_async_session] = override

    def new_client():
        return TestClient(app)

    admin = new_client()
    admin.post("/api/v1/auth/setup", json={"username": "admin", "password": "secret123"})
    yield new_client, maker
    asyncio.run(engine.dispose())


def _make_user(maker, username="ana", email="ana@example.com", password="secret123"):
    from api.v1.auth.users import PASSWORD_HELPER

    async def create():
        async with maker() as session:
            session.add(
                User(
                    username=username,
                    email=email,
                    hashed_password=PASSWORD_HELPER.hash(password),
                    is_verified=True,
                )
            )
            await session.commit()

    asyncio.run(create())


def _login(new_client, username="ana", password="secret123"):
    client = new_client()
    response = client.post(
        "/api/v1/auth/login", json={"username": username, "password": password}
    )
    assert response.status_code == 200
    return client


def test_get_profile_requires_login_and_returns_email(env):
    new_client, maker = env
    assert new_client().get("/api/v1/profile").status_code == 401
    _make_user(maker)
    data = _login(new_client).get("/api/v1/profile").json()
    assert data["username"] == "ana"
    assert data["email"] == "ana@example.com"
    assert data["role"] == "user"


def test_update_email_normalizes_validates_and_blocks_duplicates(env):
    new_client, maker = env
    _make_user(maker)
    _make_user(maker, username="bia", email="bia@example.com")
    client = _login(new_client)
    ok = client.patch("/api/v1/profile", json={"email": "  Novo@Example.com "})
    assert ok.status_code == 200 and ok.json()["email"] == "novo@example.com"
    assert client.patch("/api/v1/profile", json={"email": "invalido"}).status_code == 422
    assert (
        client.patch("/api/v1/profile", json={"email": "bia@example.com"}).status_code
        == 409
    )


def test_update_email_rejected_for_account_without_email(env):
    new_client, maker = env
    _make_user(maker, email=None)
    client = _login(new_client)
    assert client.patch("/api/v1/profile", json={"email": "a@b.co"}).status_code == 400


def test_change_password_checks_current_keeps_this_session_and_ends_others(env):
    new_client, maker = env
    _make_user(maker)
    here, other = _login(new_client), _login(new_client)
    wrong = here.post(
        "/api/v1/profile/password",
        json={"current_password": "errada123", "new_password": "novasenha1"},
    )
    assert wrong.status_code == 403
    assert (
        here.post(
            "/api/v1/profile/password",
            json={"current_password": "secret123", "new_password": "curta"},
        ).status_code
        == 422
    )
    ok = here.post(
        "/api/v1/profile/password",
        json={"current_password": "secret123", "new_password": "novasenha1"},
    )
    assert ok.status_code == 200
    assert here.get("/api/v1/profile").status_code == 200
    assert other.get("/api/v1/profile").status_code == 401
    new_client().post(
        "/api/v1/auth/login", json={"username": "ana", "password": "novasenha1"}
    ).raise_for_status()


def test_logout_others_keeps_current_session_only(env):
    new_client, maker = env
    _make_user(maker)
    here, other = _login(new_client), _login(new_client)
    assert here.post("/api/v1/profile/logout-others").status_code == 200
    assert here.get("/api/v1/profile").status_code == 200
    assert other.get("/api/v1/profile").status_code == 401


def test_admin_cannot_change_password_or_delete_account(env):
    new_client, _ = env
    admin = _login(new_client, "admin")
    assert (
        admin.post(
            "/api/v1/profile/password",
            json={"current_password": "secret123", "new_password": "novasenha1"},
        ).status_code
        == 403
    )
    assert admin.post("/api/v1/profile/delete", json={"password": "secret123"}).status_code == 403


def test_delete_account_requires_password_and_removes_user(env):
    new_client, maker = env
    _make_user(maker)
    client = _login(new_client)
    assert client.post("/api/v1/profile/delete", json={"password": "x"}).status_code == 403
    assert client.post("/api/v1/profile/delete", json={"password": "secret123"}).status_code == 200

    async def count():
        async with maker() as session:
            return (await session.scalars(select(User).where(User.username == "ana"))).all()

    assert asyncio.run(count()) == []
    assert (
        new_client()
        .post("/api/v1/auth/login", json={"username": "ana", "password": "secret123"})
        .status_code
        == 401
    )


def test_delete_account_blocked_with_paid_subscription(env):
    new_client, maker = env
    _make_user(maker)

    async def subscribe():
        async with maker() as session:
            user = await session.scalar(select(User).where(User.username == "ana"))
            plan = Plan(code="pro", name="Pro", price_cents=9900, credits_per_period=1500.0, features={})
            session.add(plan)
            await session.flush()
            now = get_current_utc_datetime()
            session.add(
                Subscription(
                    owner_id=user.id,
                    plan_id=plan.id,
                    status="active",
                    stripe_subscription_id="sub_123",
                    current_period_start=now,
                    current_period_end=now,
                )
            )
            await session.commit()

    asyncio.run(subscribe())
    client = _login(new_client)
    response = client.post("/api/v1/profile/delete", json={"password": "secret123"})
    assert response.status_code == 409
    assert "assinatura" in response.json()["detail"]
