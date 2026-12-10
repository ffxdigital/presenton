"""Regressão: texto do slide cortado no maxLength no meio da frase.

Em 2026-12-10, com o provedor Codex e o esquema em modo estrito, o parágrafo de
um slide do template Momentum saiu com exatamente 164 caracteres, o
``maxLength`` do campo, terminando em "evoluç". O texto passava no esquema e
era gravado cortado. Campo de texto que enche o limite sem terminar em
pontuação agora conta como erro de validação, e o laço de correção pede ao
modelo uma versão mais curta e completa.
"""

import asyncio
import json

from llmai.shared import ResponseStreamContentChunk

from utils.llm_utils import generate_structured_with_schema_retries
from utils.schema_utils import get_truncated_text_errors, is_truncated_at_limit

LIMIT = 40

SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "maxLength": LIMIT},
        "callouts": {
            "type": "array",
            "items": {"$ref": "#/$defs/Callout"},
        },
        "badge": {"type": "string", "maxLength": 4},
    },
    "required": ["title", "callouts", "badge"],
    "$defs": {
        "Callout": {
            "type": "object",
            "properties": {"text": {"type": "string", "maxLength": LIMIT}},
            "required": ["text"],
        }
    },
}

CUT = "A empresa ampliou o alcance regional evoluç"
assert len(CUT) >= LIMIT

TRUNCATED = {
    "title": "Novos laços",
    "callouts": [{"text": "Texto curto."}, {"text": CUT[:LIMIT]}],
    "badge": "2026",
}
FIXED = {
    "title": "Novos laços",
    "callouts": [{"text": "Texto curto."}, {"text": "O alcance regional cresceu."}],
    "badge": "2026",
}


class ScriptedClient:
    def __init__(self, responses):
        self.calls = []
        self.responses = list(responses)

    def generate(self, **kwargs):
        self.calls.append(kwargs)
        response = json.dumps(self.responses.pop(0), ensure_ascii=False)

        def events():
            yield ResponseStreamContentChunk(chunk=response)

        return events()


def _run(client):
    return asyncio.run(
        generate_structured_with_schema_retries(
            client,
            "test-model",
            messages=[],
            response_format=object(),
            json_schema=SCHEMA,
            validate_schema=True,
        )
    )


def test_text_filling_the_limit_mid_sentence_is_truncated():
    assert is_truncated_at_limit(CUT[:LIMIT], LIMIT)


def test_text_that_ends_cleanly_or_is_short_is_not_truncated():
    complete = ("x" * (LIMIT - 1)) + "."
    assert not is_truncated_at_limit(complete, LIMIT)
    assert not is_truncated_at_limit("Texto curto sem ponto", LIMIT)
    # Campo curto (rótulo, número) que enche o limite não conta.
    assert not is_truncated_at_limit("2026", 4)
    assert not is_truncated_at_limit("abc", None)


def test_truncated_text_errors_follow_refs_and_point_to_the_field():
    errors = get_truncated_text_errors(SCHEMA, TRUNCATED)

    assert len(errors) == 1
    assert errors[0].startswith("$.callouts[1].text:")
    assert f"{LIMIT}-character limit" in errors[0]
    assert "at most 34 characters" in errors[0]


def test_generation_retries_when_text_is_cut_at_the_limit(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient([TRUNCATED, FIXED])

    result = _run(client)

    assert result == FIXED
    assert len(client.calls) == 2
    feedback = client.calls[1]["messages"][-1].content
    assert "$.callouts[1].text" in feedback
    assert "cut off" in feedback


def test_generation_with_complete_text_does_not_retry(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient([FIXED])

    assert _run(client) == FIXED
    assert len(client.calls) == 1
