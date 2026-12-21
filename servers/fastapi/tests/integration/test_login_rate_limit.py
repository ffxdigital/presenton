"""Limite de tentativas de login: só falhas contam e a trava vence com o tempo."""

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.v1.auth.router import API_V1_AUTH_ROUTER
from models.sql.user import User
from services.database import get_async_session
from services.signup import ratelimit

LOGIN = "/api/v1/auth/login"
RIGHT = {"username": "admin", "password": "secret123"}


def _wrong(username="admin"):
    return {"username": username, "password": "errada-errada"}


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("USER_CONFIG_PATH", str(tmp_path / "userConfig.json"))
    monkeypatch.delenv("DISABLE_AUTH", raising=False)
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'login.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            await conn.run_sync(User.__table__.create)

    asyncio.run(create())

    async def override():
        async with maker() as session:
            yield session

    app = FastAPI()
    app.include_router(API_V1_AUTH_ROUTER)
    app.dependency_overrides[get_async_session] = override
    test_client = TestClient(app)
    assert test_client.post("/api/v1/auth/setup", json=RIGHT).status_code == 200
    yield test_client
    asyncio.run(engine.dispose())


def test_login_is_blocked_after_five_failures_even_with_the_right_password(client):
    for _ in range(5):
        assert client.post(LOGIN, json=_wrong()).status_code == 401
    blocked = client.post(LOGIN, json=RIGHT)
    assert blocked.status_code == 429
    assert blocked.headers["retry-after"] == "900"
    assert "15 minutos" in blocked.json()["detail"]


def test_successful_login_does_not_count_and_clears_the_account_counter(client):
    for _ in range(4):
        assert client.post(LOGIN, json=_wrong()).status_code == 401
    assert client.post(LOGIN, json=RIGHT).status_code == 200
    # O acerto zerou a contagem: mais quatro falhas ainda não travam.
    for _ in range(4):
        assert client.post(LOGIN, json=_wrong()).status_code == 401
    assert client.post(LOGIN, json=RIGHT).status_code == 200


def test_unknown_usernames_are_throttled_per_ip(client):
    for index in range(20):
        assert client.post(LOGIN, json=_wrong(f"fantasma{index}")).status_code == 401
    assert client.post(LOGIN, json=_wrong("fantasma-novo")).status_code == 429


def test_username_case_does_not_dodge_the_limit(client):
    for name in ("admin", "ADMIN", "Admin", "aDmIn", "admin"):
        assert client.post(LOGIN, json=_wrong(name)).status_code == 401
    assert client.post(LOGIN, json=RIGHT).status_code == 429


def test_another_ip_is_not_locked_by_failures_of_a_different_ip(client):
    for _ in range(5):
        client.post(LOGIN, json=_wrong(), headers={"x-forwarded-for": "10.0.0.1"})
    other = client.post(LOGIN, json=RIGHT, headers={"x-forwarded-for": "10.0.0.2"})
    assert other.status_code == 200


def test_block_expires_after_the_window():
    key = "login:1.1.1.1:ana"
    for _ in range(5):
        ratelimit.record(key, now=1000.0)
    assert ratelimit.is_blocked(key, limit=5, window_seconds=900, now=1500.0)
    assert not ratelimit.is_blocked(key, limit=5, window_seconds=900, now=1900.1)
    ratelimit.record(key, now=2000.0)
    ratelimit.clear(key)
    assert not ratelimit.is_blocked(key, limit=1, window_seconds=900, now=2001.0)
