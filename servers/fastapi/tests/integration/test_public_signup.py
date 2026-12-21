import asyncio
import re
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.v1.auth.router import API_V1_AUTH_ROUTER
from models.sql.credit_grant import CreditGrant
from models.sql.user import User
from services.billing import wallet
from services.database import get_async_session
from services.signup import mailer, ratelimit
from services.signup.tokens import create_verification_token, read_verification_token

GOOD = {"username": "ana", "email": "Ana@Example.com", "password": "secret123", "accept_terms": True}


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("USER_CONFIG_PATH", str(tmp_path / "userConfig.json"))
    monkeypatch.delenv("DISABLE_AUTH", raising=False)
    monkeypatch.delenv("TURNSTILE_SECRET_KEY", raising=False)
    monkeypatch.setenv("ENABLE_PUBLIC_SIGNUP", "true")
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("WELCOME_CREDITS", "50")
    ratelimit.reset()

    sent = []

    async def fake_send(to, link):
        sent.append((to, link))
        return True

    monkeypatch.setattr(mailer, "send_verification_email", fake_send)

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'signup.db'}")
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
    test_client.sent = sent
    test_client.maker = maker
    # Precisa existir uma conta para o login funcionar (modo configurado).
    test_client.post("/api/v1/auth/setup", json={"username": "admin", "password": "secret123"})
    yield test_client
    asyncio.run(engine.dispose())


def _token_from(client):
    return re.search(r"token=([^&\s]+)", client.sent[-1][1]).group(1)


def test_signup_disabled_returns_404(client, monkeypatch):
    monkeypatch.setenv("ENABLE_PUBLIC_SIGNUP", "false")
    assert client.post("/api/v1/auth/register", json=GOOD).status_code == 404
    assert client.get("/api/v1/auth/status").json()["signup_enabled"] is False


def test_full_signup_flow_blocks_login_until_verified_then_grants_credits(client):
    assert client.get("/api/v1/auth/status").json()["signup_enabled"] is True
    response = client.post("/api/v1/auth/register", json=GOOD)
    assert response.status_code == 202
    assert client.sent[0][0] == "ana@example.com"  # e-mail normalizado

    login = {"username": "ana", "password": "secret123"}
    blocked = client.post("/api/v1/auth/login", json=login)
    assert blocked.status_code == 403

    token = _token_from(client)
    assert client.post("/api/v1/auth/verify-email", json={"token": token}).status_code == 200
    # Reaproveitar o link não duplica os créditos.
    assert client.post("/api/v1/auth/verify-email", json={"token": token}).status_code == 200
    assert client.post("/api/v1/auth/login", json=login).status_code == 200

    async def balance():
        async with client.maker() as session:
            user = await session.scalar(select(User).where(User.username == "ana"))
            return await wallet.get_balance(session, user.id), user.is_superuser

    value, is_admin = asyncio.run(balance())
    assert value == pytest.approx(50)
    assert is_admin is False


def test_duplicate_username_or_email_conflicts(client):
    assert client.post("/api/v1/auth/register", json=GOOD).status_code == 202
    other_email = {**GOOD, "email": "outra@example.com"}
    assert client.post("/api/v1/auth/register", json=other_email).status_code == 409
    other_user = {**GOOD, "username": "bia"}
    assert client.post("/api/v1/auth/register", json=other_user).status_code == 409


def test_duplicate_ignores_letter_case(client):
    assert client.post("/api/v1/auth/register", json=GOOD).status_code == 202
    upper_user = {**GOOD, "username": "ANA", "email": "outra@example.com"}
    assert client.post("/api/v1/auth/register", json=upper_user).status_code == 409
    lower_email = {**GOOD, "username": "bia", "email": GOOD["email"].lower()}
    assert client.post("/api/v1/auth/register", json=lower_email).status_code == 409
    upper_email = {**GOOD, "username": "bia", "email": GOOD["email"].upper()}
    assert client.post("/api/v1/auth/register", json=upper_email).status_code == 409


def test_invalid_input_and_rate_limit(client):
    assert client.post("/api/v1/auth/register", json={**GOOD, "email": "sem-arroba"}).status_code == 422
    assert client.post("/api/v1/auth/register", json={**GOOD, "password": "curta"}).status_code == 422
    statuses = [
        client.post(
            "/api/v1/auth/register",
            json={"username": f"user{i}", "email": f"u{i}@example.com", "password": "secret123", "accept_terms": True},
        ).status_code
        for i in range(7)
    ]
    assert statuses[:5] == [202] * 5
    assert statuses[5:] == [429, 429]


def test_turnstile_required_when_configured(client, monkeypatch):
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "secret")
    assert client.post("/api/v1/auth/register", json=GOOD).status_code == 400


def test_resend_is_generic_and_only_sends_for_unverified(client):
    client.post("/api/v1/auth/register", json=GOOD)
    client.sent.clear()
    unknown = client.post("/api/v1/auth/resend-verification", json={"email": "ninguem@example.com"})
    assert unknown.status_code == 200 and client.sent == []
    known = client.post("/api/v1/auth/resend-verification", json={"email": "ana@example.com"})
    assert known.status_code == 200 and len(client.sent) == 1


def test_tampered_or_expired_tokens_are_rejected(client):
    import uuid

    user_id = uuid.uuid4()
    token = create_verification_token(user_id, "a@b.com")
    assert read_verification_token(token) == (user_id, "a@b.com")
    assert read_verification_token(token[:-3] + "xxx") is None
    old = create_verification_token(user_id, "a@b.com", now=time.time() - 3 * 86400)
    assert read_verification_token(old) is None
    assert client.post("/api/v1/auth/verify-email", json={"token": "lixo-lixo-lixo"}).status_code == 400


def test_register_requires_terms_acceptance(client):
    without_field = {key: value for key, value in GOOD.items() if key != "accept_terms"}
    assert client.post("/api/v1/auth/register", json=without_field).status_code == 422
    refused = client.post("/api/v1/auth/register", json={**GOOD, "accept_terms": False})
    assert refused.status_code == 400
    assert "Termos de Uso" in refused.json()["detail"]
    assert client.sent == []

    async def count():
        async with client.maker() as session:
            return len((await session.scalars(select(User).where(User.username == "ana"))).all())

    assert asyncio.run(count()) == 0


def test_register_records_terms_version_and_date(client):
    from services.legal import TERMS_VERSION

    assert client.post("/api/v1/auth/register", json=GOOD).status_code == 202

    async def row():
        async with client.maker() as session:
            user = await session.scalar(select(User).where(User.username == "ana"))
            return user.terms_version, user.terms_accepted_at

    version, accepted_at = asyncio.run(row())
    assert version == TERMS_VERSION
    assert accepted_at is not None


def test_terms_version_matches_the_frontend_text():
    from pathlib import Path

    from services.legal import TERMS_VERSION

    source = (
        Path(__file__).resolve().parents[3] / "nextjs" / "lib" / "legal.ts"
    ).read_text(encoding="utf-8")
    assert f'LEGAL_VERSION = "{TERMS_VERSION}"' in source
