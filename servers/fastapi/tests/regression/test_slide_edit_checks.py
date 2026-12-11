"""Regressão: editar um slide isolado passa pelas mesmas checagens da geração.

Antes, só a geração conferia "N/D" e palavra que não cabe; pedir uma edição
de um slide pulava as duas.
"""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from models.presentation_layout import SlideLayoutModel
from tests.regression.test_placeholder_text_in_slides import NOTE, ScriptedClient
from utils.llm_calls import edit_slide as module
from utils.llm_calls.edit_slide import get_edited_slide_content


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


def _edit(client, **kwargs):
    resolved = SimpleNamespace(client=client, model="test-model")
    slide = SimpleNamespace(content={"metric": "10%"})
    with patch.object(module, "resolve_configured_llm", return_value=resolved):
        return asyncio.run(
            get_edited_slide_content(
                "Troque o número", slide, "Portuguese", _layout(), **kwargs
            )
        )


def test_edit_retries_when_the_model_writes_a_placeholder(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient(
        [
            {"metric": "N/D", "__speaker_note__": NOTE},
            {"metric": "92% mapeado", "__speaker_note__": NOTE},
        ]
    )

    result = _edit(client)

    assert result["metric"] == "92% mapeado"
    assert len(client.calls) == 2
    assert 'metric: "N/D" is a placeholder' in client.calls[1]["messages"][-1].content


def test_edit_runs_the_callers_text_fit_validator(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    client = ScriptedClient(
        [
            {"metric": "Muito largo", "__speaker_note__": NOTE},
            {"metric": "92%", "__speaker_note__": NOTE},
        ]
    )

    result = _edit(
        client,
        content_validator=lambda c: ["metric: too wide"]
        if c["metric"] == "Muito largo"
        else [],
    )

    assert result["metric"] == "92%"
    assert "metric: too wide" in client.calls[1]["messages"][-1].content

