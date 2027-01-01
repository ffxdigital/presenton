"""IA-1I: a geração que falha devolve os créditos, uma única vez."""

import asyncio
import json
import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.v1.auth.context import reset_current_owner_id, set_current_owner_id
from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.subscription import Subscription
from models.sql.usage_event import UsageEvent
from models.sql.user import User
from models.sse_response import SSECompleteResponse, SSEErrorResponse
from services import operator_alerts
from services.billing import metering, refunds, wallet


@pytest.fixture
def db(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'refunds.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            for model in (User, UsageEvent, Plan, Subscription, CreditGrant):
                await conn.run_sync(model.__table__.create)

    asyncio.run(create())
    import services.database as database

    monkeypatch.setattr(database, "async_session_maker", maker)
    monkeypatch.setattr(metering, "_main_loop", None)
    monkeypatch.setenv("BILLING_ENABLED", "true")
    yield maker
    asyncio.run(engine.dispose())


def _run(maker, scenario, *, credits=100.0):
    """Cria a conta com saldo, entra nela e roda o cenário."""

    async def main():
        owner = uuid.uuid4()
        async with maker() as session:
            session.add(User(id=owner, username="u", hashed_password="x"))
            await wallet.grant_credits(session, owner, credits, source="admin")
            await session.commit()
        token = set_current_owner_id(owner)
        try:
            await scenario(owner)
        finally:
            reset_current_owner_id(token)

    asyncio.run(main())


def _consume(owner):
    record = metering.UsageRecord(
        kind="llm", owner_id=owner, provider="anthropic", model="m",
        input_tokens=20000, output_tokens=8000,
    )
    assert record.credits > 0
    metering.record_usage(record)
    return record.credits


async def _balance(maker, owner):
    await metering.flush_usage()
    async with maker() as session:
        return await wallet.get_balance(session, owner)


async def _refunds(maker):
    async with maker() as session:
        rows = await session.scalars(
            select(CreditGrant).where(CreditGrant.source == "refund")
        )
        return rows.all()


async def _stream(chunks_and_usage, owner):
    for item in chunks_and_usage:
        if item == "use":
            _consume(owner)
        else:
            yield item


def _error():
    return SSEErrorResponse(detail="falhou").to_string()


def _complete():
    return SSECompleteResponse(key="presentation", value={}).to_string()


async def _drain(stream):
    return [json.loads(chunk.split("data: ", 1)[1]) async for chunk in stream]


def test_slides_failure_returns_outline_and_slides_once(db):
    async def scenario(owner):
        deck = uuid.uuid4()
        async with refunds.billed_generation(deck, delivers=False):
            _consume(owner)  # roteiro
        events = await _drain(
            refunds.billed_stream(
                _stream(["use", "use", _error()], owner), deck, delivers=True
            )
        )
        assert events[-1]["credits_refunded"] is True
        assert await _balance(db, owner) == 100
        (grant,) = await _refunds(db)
        # Devolve o que foi mesmo debitado: roteiro e as duas chamadas dos slides.
        assert str(deck) in grant.note and grant.credits == pytest.approx(
            3 * metering.UsageRecord(
                kind="llm", owner_id=owner, provider="anthropic", model="m",
                input_tokens=20000, output_tokens=8000,
            ).credits
        )

        # "Tentar de novo" que falha antes de consumir não devolve outra vez.
        await _drain(refunds.billed_stream(_stream([_error()], owner), deck, delivers=True))
        assert await _balance(db, owner) == 100
        assert len(await _refunds(db)) == 1

    _run(db, scenario)


def test_delivered_and_cancelled_generations_are_not_returned(db):
    async def scenario(owner):
        deck = uuid.uuid4()
        await _drain(
            refunds.billed_stream(_stream(["use", _complete()], owner), deck, delivers=True)
        )
        spent = 100 - await _balance(db, owner)
        assert spent > 0
        # Falha posterior na mesma apresentação não devolve a que foi entregue.
        await _drain(refunds.billed_stream(_stream([_error()], owner), deck, delivers=True))
        assert await _balance(db, owner) == 100 - spent

        other = uuid.uuid4()
        with pytest.raises(asyncio.CancelledError):
            async with refunds.billed_generation(other, delivers=True):
                _consume(owner)
                raise asyncio.CancelledError
        assert await _balance(db, owner) < 100 - spent
        assert await _refunds(db) == []

    _run(db, scenario)


def test_failed_step_says_nothing_was_charged_and_late_usage_is_free(db):
    async def scenario(owner):
        with pytest.raises(HTTPException) as failure:
            async with refunds.billed_generation(uuid.uuid4(), delivers=False):
                _consume(owner)
                raise HTTPException(status_code=503, detail="Instabilidade.")
        assert failure.value.detail == f"Instabilidade. {refunds.NO_CHARGE_NOTE}"

        attempt = metering.GenerationAttempt(str(uuid.uuid4()))
        metering.current_generation.set(attempt)
        assert await refunds.refund_generation(attempt) is True
        _consume(owner)  # chamada que ainda estava em andamento
        assert await _balance(db, owner) == 100

    _run(db, scenario)


def test_refund_pays_the_overdraft_first(db):
    async def scenario(owner):
        await _drain(
            refunds.billed_stream(
                _stream(["use", _error()], owner), uuid.uuid4(), delivers=True
            )
        )
        assert await _balance(db, owner) == 1

    _run(db, scenario, credits=1.0)


def test_failed_refund_alerts_and_does_not_promise(db, monkeypatch):
    alerts = []
    monkeypatch.setattr(operator_alerts, "alert_refund_failure", alerts.append)

    async def broken(*args, **kwargs):
        raise RuntimeError("banco fora")

    monkeypatch.setattr(refunds, "_return_credits", broken)

    async def scenario(owner):
        deck = uuid.uuid4()
        events = await _drain(
            refunds.billed_stream(_stream(["use", _error()], owner), deck, delivers=True)
        )
        assert "credits_refunded" not in events[-1]
        assert alerts == [str(deck)]

    _run(db, scenario)


def test_billing_off_changes_nothing(db, monkeypatch):
    monkeypatch.setenv("BILLING_ENABLED", "false")

    async def scenario(owner):
        events = await _drain(
            refunds.billed_stream(_stream([_error()], owner), uuid.uuid4(), delivers=True)
        )
        assert "credits_refunded" not in events[-1]

    _run(db, scenario)


def test_outline_route_refunds_when_the_provider_fails(db, monkeypatch):
    from api.v1.ppt.endpoints import outlines

    deck = uuid.uuid4()

    async def scenario(owner):
        class Presentation:
            id = deck
            file_paths = None
            n_slides = 3
            include_table_of_contents = False
            include_title_slide = True
            web_search = False
            language = "Portuguese"
            content = "briefing"
            tone = verbosity = instructions = None

        class Session:
            async def get(self, *_):
                return Presentation()

            async def rollback(self):
                pass

        class Request:
            async def is_disconnected(self):
                return False

        async def failing_outline(*args, **kwargs):
            _consume(owner)
            yield HTTPException(status_code=503, detail="sem saldo")

        async def remember(**kwargs):
            pass

        monkeypatch.setattr(outlines, "generate_ppt_outline", failing_outline)
        monkeypatch.setattr(
            outlines.MEM0_PRESENTATION_MEMORY_SERVICE, "store_generation_context", remember
        )
        response = await outlines.stream_outlines(deck, Request(), Session())
        events = await _drain(response.body_iterator)
        assert events[-1]["credits_refunded"] is True
        assert await _balance(db, owner) == 100

    _run(db, scenario)
