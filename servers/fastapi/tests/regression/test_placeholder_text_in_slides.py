"""Regressão: "N/D" escrito no slide quando o roteiro não traz o dado.

Em 2026-12-10, a capa do Status Report Índigo saiu com "N/D" porque o
roteiro não tinha o número que o layout pede. O esquema aceita o texto, então
a checagem própria devolve o erro ao modelo, que reescreve com outro fato.
"""

import asyncio
import json
from unittest.mock import AsyncMock, patch

import pytest
from llmai.shared import ResponseStreamContentChunk

from models.presentation_layout import SlideLayoutModel
from models.presentation_outline_model import SlideOutlineModel
from utils.llm_calls import generate_slide_content as module
from utils.llm_calls.generate_slide_content import (
    SLIDE_CONTENT_SYSTEM_PROMPT,
    get_slide_content_from_type_and_outline,
)
from utils.schema_utils import get_placeholder_text_errors

# O esquema do slide exige nota de apresentação de 100 a 500 caracteres.
NOTE = "Nota de apresentação com texto suficiente para passar no mínimo exigido pelo esquema do slide. " * 2


@pytest.mark.parametrize(
    "text", ["N/D", "n/d", "Meta: N/A", "Prazo TBD", "A definir", "s/d", "N.D."]
)
def test_placeholder_text_is_reported_with_its_path(text):
    errors = get_placeholder_text_errors({"slide_content": {"items": [{"value": text}]}})

    assert len(errors) == 1
    assert errors[0].startswith("$.slide_content.items[0].value:")
    assert "placeholder" in errors[0]


@pytest.mark.parametrize(
    "text",
    ["64%", "Indicadores do mês", "Dados consolidados", "Brand/Design", "ND2", "Janela de TBDs", "Rua A/D"],
)
def test_regular_text_is_not_reported(text):
    assert get_placeholder_text_errors({"value": text}) == []


def test_system_prompt_forbids_placeholders():
    assert '"N/D"' in SLIDE_CONTENT_SYSTEM_PROMPT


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


def _layout():
    return SlideLayoutModel(
        id="cover",
        name="Cover",
        description="Cover",
        json_schema={
            "type": "object",
            "properties": {"metric": {"type": "string", "maxLength": 40}},
            "required": ["metric"],
        },
    )


def test_slide_generation_retries_when_the_model_writes_a_placeholder(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient([{"metric": "N/D", "__speaker_note__": NOTE}, {"metric": "92% dos processos mapeados", "__speaker_note__": NOTE}])
    resolved = type("R", (), {"client": client, "model": "test-model"})()

    with patch.object(module, "resolve_configured_llm", return_value=resolved):
        result = asyncio.run(
            get_slide_content_from_type_and_outline(
                _layout(), SlideOutlineModel(content="## Capa"), "Portuguese"
            )
        )

    assert result["metric"] == "92% dos processos mapeados"
    assert len(client.calls) == 2
    assert 'metric: "N/D" is a placeholder' in client.calls[1]["messages"][-1].content


def test_placeholder_check_runs_together_with_the_callers_validator(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient([{"metric": "N/D", "__speaker_note__": NOTE}, {"metric": "Muito largo", "__speaker_note__": NOTE}, {"metric": "92%", "__speaker_note__": NOTE}])
    resolved = type("R", (), {"client": client, "model": "test-model"})()
    seen = []

    def caller_validator(content):
        seen.append(content["metric"])
        return ["metric: too wide"] if content["metric"] == "Muito largo" else []

    with patch.object(module, "resolve_configured_llm", return_value=resolved):
        result = asyncio.run(
            get_slide_content_from_type_and_outline(
                _layout(),
                SlideOutlineModel(content="## Capa"),
                "Portuguese",
                content_validator=caller_validator,
            )
        )

    assert result["metric"] == "92%"
    assert seen == ["N/D", "Muito largo", "92%"]
