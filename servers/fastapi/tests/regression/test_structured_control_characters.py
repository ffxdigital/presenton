"""Regressão: texto acentuado gravado como U+0003 nos slides do modo standard.

Em 2026-12-10, com o provedor Codex, o conteúdo de um slide do template
Momentum chegou com cada letra acentuada trocada por U+0003 ("Indica\\x03\\x03es")
a partir do ponto em que o decodificador restrito cortou um campo no
``maxLength``. O texto passava na validação de esquema e era gravado assim.
Caractere de controle em texto gerado agora conta como erro de validação, e o
laço de correção já existente pede ao modelo que reescreva a resposta.
"""

import asyncio
import json

from llmai.shared import ResponseStreamContentChunk

from utils.llm_utils import generate_structured_with_schema_retries
from utils.schema_utils import get_control_character_errors

SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "maxLength": 40},
        "items": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "items"],
}

CORRUPTED = {"title": "Novos laços", "items": ["Indica\x03\x03es e al\x03m"]}
FIXED = {"title": "Novos laços", "items": ["Indicações e além"]}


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


def test_control_character_errors_point_to_the_field():
    errors = get_control_character_errors(CORRUPTED)

    assert len(errors) == 1
    assert errors[0].startswith("$.items[0]:")
    assert "U+0003" in errors[0]


def test_control_character_errors_ignore_whitespace_and_accents():
    assert get_control_character_errors(
        {"text": "Linha 1\nLinha 2\tcom ação, pós-compra e €"}
    ) == []


def test_generation_retries_when_text_has_control_characters(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient([CORRUPTED, FIXED])

    result = _run(client)

    assert result == FIXED
    assert len(client.calls) == 2
    feedback = client.calls[1]["messages"][-1].content
    assert "U+0003" in feedback
    assert "$.items[0]" in feedback


def test_generation_without_control_characters_does_not_retry(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient([FIXED])

    assert _run(client) == FIXED
    assert len(client.calls) == 1
