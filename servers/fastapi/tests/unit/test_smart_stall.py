"""IA-1J: a geração Inteligente não fica parada nem repete cobrando sem avançar."""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from utils.llm_calls import generate_smart_presentation as smart


@pytest.mark.parametrize(
    "provider,configured,expected",
    [("anthropic", None, 32_000), ("anthropic", 4_000, 4_000), ("openai", None, None)],
)
def test_output_limit(monkeypatch, provider, configured, expected):
    monkeypatch.setattr(smart, "get_llm_provider", lambda: SimpleNamespace(value=provider))
    assert smart.smart_output_token_limit(configured) == expected


def test_fails_when_no_slide_arrives(monkeypatch):
    async def never_ends(**_kwargs):
        await asyncio.sleep(30)

    monkeypatch.setattr(smart, "_generate_smart_presentation", never_ends)
    monkeypatch.setattr(smart, "SMART_STALL_SECONDS", 0.05)
    with pytest.raises(HTTPException) as error:
        asyncio.run(smart.generate_smart_presentation())
    assert error.value.status_code == 422


def test_each_new_slide_restarts_the_wait(monkeypatch):
    async def slow_but_advancing(*, on_slide, **_kwargs):
        for index in range(4):
            await asyncio.sleep(0.05)
            await on_slide(index, {})
        return {"slides": 4}

    monkeypatch.setattr(smart, "_generate_smart_presentation", slow_but_advancing)
    monkeypatch.setattr(smart, "SMART_STALL_SECONDS", 0.15)
    assert asyncio.run(smart.generate_smart_presentation()) == {"slides": 4}


def test_gives_up_after_two_attempts_without_a_new_slide(monkeypatch):
    calls = []

    async def truncated(*_args, **kwargs):
        calls.append(kwargs["max_output_tokens"])
        raise HTTPException(status_code=422, detail="output-token limit")

    resolved = SimpleNamespace(client=None, model="claude-sonnet-5-5", client_config=None)
    monkeypatch.setattr(smart, "resolve_configured_llm", lambda **_kwargs: resolved)
    monkeypatch.setattr(smart, "get_smart_reasoning_config", lambda *_args: (None, False))
    monkeypatch.setattr(smart, "get_llm_provider", lambda: SimpleNamespace(value="anthropic"))
    monkeypatch.setattr(smart, "_stream_deck_response", truncated)
    with pytest.raises(HTTPException) as error:
        asyncio.run(
            smart.generate_smart_presentation(
                content="x", n_slides=8, language=None, tone=None, verbosity=None,
                instructions=None, include_title_slide=True,
                include_table_of_contents=False,
            )
        )
    assert error.value.status_code == 422
    assert calls == [32_000, 32_000]
