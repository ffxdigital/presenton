import asyncio
import uuid
from types import SimpleNamespace

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from models.sql.credit_grant import CreditGrant
from models.sql.plan import Plan
from models.sql.subscription import Subscription
from models.sql.usage_event import UsageEvent
from models.sql.user import User
from services.billing import metering
from services.billing.rates import (
    credits_for_images,
    credits_for_llm,
    smart_mode_billing,
)
from services.billing.usage_report import summarize_usage


def _usage(input_tokens=None, output_tokens=None, total_tokens=None):
    return SimpleNamespace(
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        total_tokens=total_tokens,
    )


class FakeClient:
    """Imita o cliente llmai: generate() devolve resultado ou, com stream, um iterador."""

    def __init__(self, result=None, chunks=None):
        self._result = result
        self._chunks = chunks or []
        self._presenton_environment = {"LLM": "openai"}
        self.marker = "preserved"
        self.calls = 0

    def generate(self, *, model, messages, stream=False, **_):
        self.calls += 1
        if stream:
            return iter(self._chunks)
        return self._result


@pytest.fixture
def captured(monkeypatch):
    records = []
    monkeypatch.setattr(metering, "record_usage", records.append)
    return records


MESSAGES = [SimpleNamespace(content="a" * 400)]  # ~100 tokens estimados


def test_credits_use_defaults_and_env_overrides(monkeypatch):
    assert credits_for_llm(1000, 1000) == pytest.approx(0.25)
    assert credits_for_images(3) == pytest.approx(15.0)
    monkeypatch.setenv("BILLING_CREDITS_PER_1K_INPUT", "1")
    monkeypatch.setenv("BILLING_CREDITS_PER_1K_OUTPUT", "2")
    monkeypatch.setenv("BILLING_CREDITS_PER_IMAGE", "7")
    assert credits_for_llm(1000, 1000) == pytest.approx(3.0)
    assert credits_for_images(2) == pytest.approx(14.0)


def test_credits_ignore_invalid_env_values(monkeypatch):
    monkeypatch.setenv("BILLING_CREDITS_PER_1K_INPUT", "abc")
    monkeypatch.setenv("BILLING_CREDITS_PER_1K_OUTPUT", "-4")
    assert credits_for_llm(1000, 1000) == pytest.approx(0.25)


def test_install_metering_records_real_usage_and_keeps_result(captured):
    result = SimpleNamespace(usage=_usage(120, 30, 150), content="ok")
    client = FakeClient(result=result)
    metering.install_metering(client)

    assert client.generate(model="m1", messages=MESSAGES) is result
    assert client.marker == "preserved"
    assert "marker" in client.__dict__

    (record,) = captured
    assert (record.input_tokens, record.output_tokens) == (120, 30)
    assert record.estimated is False
    assert record.provider == "openai"
    assert record.model == "m1"


def test_install_metering_is_idempotent(captured):
    client = FakeClient(result=SimpleNamespace(usage=_usage(1, 1), content=""))
    metering.install_metering(client)
    metering.install_metering(client)
    client.generate(model="m", messages=MESSAGES)
    assert client.calls == 1
    assert len(captured) == 1


def test_missing_usage_falls_back_to_estimate(captured):
    client = FakeClient(result=SimpleNamespace(usage=None, content="b" * 80))
    metering.install_metering(client)
    client.generate(model="m", messages=MESSAGES)

    (record,) = captured
    assert record.estimated is True
    assert record.input_tokens == 100
    assert record.output_tokens == 20


def test_output_derived_from_total_when_output_missing(captured):
    client = FakeClient(result=SimpleNamespace(usage=_usage(100, None, 160), content=""))
    metering.install_metering(client)
    client.generate(model="m", messages=MESSAGES)
    assert captured[0].output_tokens == 60


def test_stream_records_usage_from_completion_chunk(captured):
    chunks = [
        SimpleNamespace(type="content", chunk="ola"),
        SimpleNamespace(type="completion", usage=_usage(50, 10, 60), content="ola"),
    ]
    client = FakeClient(chunks=chunks)
    metering.install_metering(client)

    emitted = list(client.generate(model="m", messages=MESSAGES, stream=True))

    assert emitted == chunks
    (record,) = captured
    assert (record.input_tokens, record.output_tokens) == (50, 10)
    assert record.estimated is False


def test_stream_without_completion_estimates_from_emitted_text(captured):
    chunks = [SimpleNamespace(type="content", chunk="x" * 40)]
    client = FakeClient(chunks=chunks)
    metering.install_metering(client)

    list(client.generate(model="m", messages=MESSAGES, stream=True))

    (record,) = captured
    assert record.estimated is True
    assert record.output_tokens == 10


def test_record_usage_is_a_noop_when_billing_disabled(monkeypatch):
    monkeypatch.delenv("BILLING_ENABLED", raising=False)
    called = []

    async def fake_persist(_record):
        called.append(_record)

    monkeypatch.setattr(metering, "_persist", fake_persist)
    metering.record_usage(
        metering.UsageRecord(kind="llm", owner_id=None, provider="p", model="m")
    )
    assert called == []


@pytest.fixture
def usage_db(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'usage.db'}")
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            await conn.run_sync(User.__table__.create)
            await conn.run_sync(UsageEvent.__table__.create)
            await conn.run_sync(Plan.__table__.create)
            await conn.run_sync(Subscription.__table__.create)
            await conn.run_sync(CreditGrant.__table__.create)

    asyncio.run(create())
    import services.database as database

    monkeypatch.setattr(database, "async_session_maker", maker)
    monkeypatch.setenv("BILLING_ENABLED", "true")
    yield maker
    asyncio.run(engine.dispose())


def test_usage_is_persisted_from_loop_and_thread_and_summarized(usage_db):
    owner_a, owner_b = uuid.uuid4(), uuid.uuid4()

    async def scenario():
        async with usage_db() as session:
            session.add(User(id=owner_a, username="ana", hashed_password="x"))
            session.add(User(id=owner_b, username="bia", hashed_password="x"))
            await session.commit()

        metering.bind_event_loop()
        metering.record_usage(
            metering.UsageRecord(
                kind="llm", owner_id=owner_a, provider="openai", model="m",
                input_tokens=1000, output_tokens=500,
            )
        )
        # Origem em thread de trabalho (como asyncio.to_thread nas gerações).
        await asyncio.to_thread(
            metering.record_usage,
            metering.UsageRecord(kind="image", owner_id=owner_b, provider="gemini", model=None, images=2),
        )
        for _ in range(50):
            await asyncio.gather(*list(metering._pending_tasks))
            async with usage_db() as session:
                report = await summarize_usage(session, days=7)
            if report["totals"]["events"] == 2:
                break
            await asyncio.sleep(0.05)
        return report

    report = asyncio.run(scenario())

    assert report["totals"]["events"] == 2
    assert report["totals"]["input_tokens"] == 1000
    assert report["totals"]["images"] == 2
    by_user = {row["username"]: row for row in report["by_user"]}
    assert by_user["ana"]["credits"] == pytest.approx(credits_for_llm(1000, 500))
    assert by_user["bia"]["credits"] == pytest.approx(credits_for_images(2))
    assert len(report["by_day"]) == 1


def _image_service(stock: bool):
    from services.image_generation_service import ImageGenerationService

    async def provider(_prompt: str, _output_directory: str | None = None) -> str:
        return "https://example.com/generated.png"

    instance = object.__new__(ImageGenerationService)  # sem `config`, como em outros testes
    instance.output_directory = "/tmp"
    instance.is_image_generation_disabled = False
    instance.is_stock_provider_selected = lambda: stock
    instance.image_gen_func = provider
    return instance


def test_ai_generated_image_is_metered_but_stock_image_is_not(monkeypatch):
    from models.image_prompt import ImagePrompt
    import services.image_generation_service as image_service

    images = []
    monkeypatch.setattr(
        image_service, "record_image_usage", lambda **kwargs: images.append(kwargs)
    )
    monkeypatch.setenv("IMAGE_PROVIDER", "gemini_flash")
    prompt = ImagePrompt(prompt="um gato")

    asyncio.run(_image_service(stock=False).generate_image(prompt))
    asyncio.run(_image_service(stock=True).generate_image(prompt))

    assert images == [{"provider": "gemini_flash"}]


def test_image_metering_failure_never_breaks_generation(monkeypatch):
    from models.image_prompt import ImagePrompt
    import services.image_generation_service as image_service

    def boom(**_):
        raise RuntimeError("medição quebrada")

    monkeypatch.setattr(image_service, "record_image_usage", boom)
    result = asyncio.run(
        _image_service(stock=False).generate_image(ImagePrompt(prompt="um gato"))
    )
    assert result == "https://example.com/generated.png"


def test_smart_mode_costs_more_credits_for_the_same_tokens(monkeypatch):
    monkeypatch.delenv("BILLING_SMART_MULTIPLIER", raising=False)
    standard = credits_for_llm(10_000, 5_000)
    smart = credits_for_llm(10_000, 5_000, smart=True)
    assert smart == pytest.approx(standard * 10)
    monkeypatch.setenv("BILLING_SMART_MULTIPLIER", "4")
    assert credits_for_llm(10_000, 5_000, smart=True) == pytest.approx(standard * 4)


def test_image_costs_five_credits_by_default(monkeypatch):
    monkeypatch.delenv("BILLING_CREDITS_PER_IMAGE", raising=False)
    assert credits_for_images(1) == pytest.approx(5.0)


def test_metering_flags_calls_made_inside_smart_mode(captured):
    result = SimpleNamespace(usage=_usage(1000, 1000, 2000), content="ok")
    client = metering.install_metering(FakeClient(result=result))

    client.generate(model="m", messages=MESSAGES)
    with smart_mode_billing():
        client.generate(model="m", messages=MESSAGES)
    client.generate(model="m", messages=MESSAGES)

    standard_before, smart, standard_after = captured
    assert [standard_before.smart, smart.smart, standard_after.smart] == [False, True, False]
    assert standard_before.credits == pytest.approx(standard_after.credits)
    assert smart.credits == pytest.approx(standard_before.credits * 10)


def test_generate_smart_presentation_runs_inside_smart_billing(monkeypatch):
    from services.billing.rates import is_smart_mode_billing
    from utils.llm_calls import generate_smart_presentation as module

    seen = []

    async def fake_impl(**_kwargs):
        seen.append(is_smart_mode_billing())
        return {"slides": []}

    monkeypatch.setattr(module, "_generate_smart_presentation", fake_impl)
    assert asyncio.run(module.generate_smart_presentation(content="x")) == {"slides": []}
    assert seen == [True]
    assert is_smart_mode_billing() is False
