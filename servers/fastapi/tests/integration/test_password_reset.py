"""Redefinição de senha pelo próprio usuário (contas do cadastro público)."""

import asyncio
import re
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.middlewares import SessionAuthMiddleware
from api.v1.auth.router import API_V1_AUTH_ROUTER
from models.sql.credit_grant import CreditGrant
from models.sql.user import User
from services.database import get_async_session
from services.signup import mailer, ratelimit
from services.signup.tokens import (
    create_password_reset_token,
    create_verification_token,
    read_password_reset_token,
    read_verification_token,
)

ANA = {"username": "ana", "email": "ana@example.com", "password": "secret123", "accept_terms": True}
FORGOT = "/api/v1/auth/forgot-password"
RESET = "/api/v1/auth/reset-password"


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("USER_CONFIG_PATH", str(tmp_path / "userConfig.json"))
    monkeypatch.delenv("DISABLE_AUTH", raising=False)
    monkeypatch.delenv("TURNSTILE_SECRET_KEY", raising=False)
    monkeypatch.setenv("ENABLE_PUBLIC_SIGNUP", "true")
    monkeypatch.setenv("BILLING_ENABLED", "false")
    ratelimit.reset()

    verifications, resets = [], []

    async def fake_verification(to, link):
        verifications.append((to, link))
        return True

    async def fake_reset(to, link):
        resets.append((to, link))
        return True

    monkeypatch.setattr(mailer, "send_verification_email", fake_verification)
    monkeypatch.setattr(mailer, "send_password_reset_email", fake_reset)

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'reset.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            await conn.run_sync(User.__table__.create)
            await conn.run_sync(CreditGrant.__table__.create)

    asyncio.run(create())

    async def override():
        async with maker() as session:
            yield session

    app = FastAPI()
    app.include_router(API_V1_AUTH_ROUTER)
    app.dependency_overrides[get_async_session] = override
    test_client = TestClient(app)
    test_client.resets = resets
    test_client.maker = maker
    test_client.post("/api/v1/auth/setup", json={"username": "admin", "password": "secret123"})
    # Conta do cadastro público já confirmada.
    test_client.post("/api/v1/auth/register", json=ANA)
    token = re.search(r"token=([^&\s]+)", verifications[-1][1]).group(1)
    test_client.post("/api/v1/auth/verify-email", json={"token": token})
    yield test_client
    asyncio.run(engine.dispose())


def _reset_token(client):
    return re.search(r"token=([^&\s]+)", client.resets[-1][1]).group(1)


def _login(client, password):
    return client.post(
        "/api/v1/auth/login", json={"username": "ana", "password": password}
    ).status_code


def test_full_reset_flow_changes_password_and_link_works_once(client):
    response = client.post(FORGOT, json={"email": "Ana@Example.com"})
    assert response.status_code == 200 and response.json() == {"reset_sent": True}
    assert client.resets[0][0] == "ana@example.com"
    assert "/redefinir-senha?token=" in client.resets[0][1]

    token = _reset_token(client)
    done = client.post(RESET, json={"token": token, "password": "nova-senha-1"})
    assert done.status_code == 200 and done.json() == {"password_reset": True}
    assert _login(client, "secret123") == 401
    assert _login(client, "nova-senha-1") == 200

    # O mesmo link não serve de novo: a senha mudou.
    again = client.post(RESET, json={"token": token, "password": "outra-senha-2"})
    assert again.status_code == 400
    assert _login(client, "nova-senha-1") == 200


def test_unknown_email_and_admin_get_same_answer_without_email(client):
    unknown = client.post(FORGOT, json={"email": "ninguem@example.com"})
    assert unknown.status_code == 200 and unknown.json() == {"reset_sent": True}
    assert client.resets == []


def test_reset_ends_existing_sessions(client):
    assert _login(client, "secret123") == 200
    assert client.get("/api/v1/auth/status").json()["authenticated"] is True
    client.post(FORGOT, json={"email": "ana@example.com"})
    client.post(RESET, json={"token": _reset_token(client), "password": "nova-senha-1"})
    assert client.get("/api/v1/auth/status").json()["authenticated"] is False


def test_rejects_short_password_tampered_and_expired_tokens(client):
    client.post(FORGOT, json={"email": "ana@example.com"})
    token = _reset_token(client)
    assert client.post(RESET, json={"token": token, "password": "curta"}).status_code == 422
    tampered = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
    assert client.post(RESET, json={"token": tampered, "password": "nova-senha-1"}).status_code == 400

    async def ana():
        async with client.maker() as session:
            return await session.scalar(select(User).where(User.username == "ana"))

    user = asyncio.run(ana())
    expired = create_password_reset_token(
        user.id, user.hashed_password, now=time.time() - 2 * 3600
    )
    assert client.post(RESET, json={"token": expired, "password": "nova-senha-1"}).status_code == 400
    assert _login(client, "secret123") == 200


def test_verification_token_is_not_a_reset_token_and_vice_versa(client):
    async def ana():
        async with client.maker() as session:
            return await session.scalar(select(User).where(User.username == "ana"))

    user = asyncio.run(ana())
    verification = create_verification_token(user.id, user.email)
    assert read_password_reset_token(verification) is None
    assert client.post(RESET, json={"token": verification, "password": "nova-senha-1"}).status_code == 400
    reset = create_password_reset_token(user.id, user.hashed_password)
    assert read_verification_token(reset) is None


def test_limits_emails_per_address_silently(client):
    for _ in range(4):
        assert client.post(FORGOT, json={"email": "ana@example.com"}).status_code == 200
    assert len(client.resets) == 3


def test_rate_limits_requests_per_ip(client):
    for _ in range(5):
        client.post(FORGOT, json={"email": "x@example.com"})
    assert client.post(FORGOT, json={"email": "x@example.com"}).status_code == 429


def test_disabled_when_public_signup_is_off(client, monkeypatch):
    monkeypatch.setenv("ENABLE_PUBLIC_SIGNUP", "false")
    assert client.post(FORGOT, json={"email": "ana@example.com"}).status_code == 404
    assert client.post(RESET, json={"token": "x" * 20, "password": "nova-senha-1"}).status_code == 404


def test_reset_routes_are_public_in_the_session_middleware():
    public = SessionAuthMiddleware._PUBLIC_AUTH_PATHS
    assert FORGOT in public and RESET in public
