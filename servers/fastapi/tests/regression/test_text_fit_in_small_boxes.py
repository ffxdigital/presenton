"""Regressão: palavra larga demais quebrada no meio dentro de formas pequenas.

Em 2026-12-10, na matriz de risco do template "Status Report De Projeto
Índigo", os rótulos dos círculos (43,5 px, Montserrat 12,4 px negrito, até 6
caracteres) saíram quebrados no meio ("Ades/ão", "Escop/o") ou hifenizados
pelo modelo ("Inte‑"). O limite de caracteres não via a largura. Agora cada
palavra é medida com a fonte do template e, se não cabe, volta ao modelo no
laço de correção.
"""

import asyncio
import json
from pathlib import Path

from llmai.shared import ResponseStreamContentChunk

from utils.llm_utils import generate_structured_with_schema_retries
from utils.text_fit import FontMeasurer, slide_text_fit_validator, text_fit_errors

TEMPLATE_DIR = Path(__file__).resolve().parents[4] / "templates" / "rainha-status-report-de-projeto-indigo"
MONTSERRAT = str(TEMPLATE_DIR / "static" / "Montserrat.ttf")


def _circle(text: str, name: str = "section_label_2") -> dict:
    """Rótulo de círculo da matriz de risco, como está no template."""
    return {
        "type": "text",
        "name": name,
        "decorative": False,
        "size": {"width": 43.52, "height": 43.52},
        "font": {"size": 12.4, "family": "Montserrat", "bold": True, "line_height": 1.0},
        "runs": [{"text": text, "font": {"size": 12.4, "family": "Montserrat", "bold": True}}],
    }


def _measurer() -> FontMeasurer:
    return FontMeasurer({"Montserrat": MONTSERRAT})


def test_word_wider_than_the_circle_is_reported():
    errors = text_fit_errors({"elements": [_circle("Adesão")]}, _measurer())

    assert len(errors) == 1
    assert errors[0].startswith('section_label_2: the word "Adesão"')
    assert "44px" in errors[0]


def test_words_that_fit_the_circle_pass():
    measurer = _measurer()
    for text in ("R1", "Dados", "Geral"):
        assert text_fit_errors({"elements": [_circle(text)]}, measurer) == [], text


def test_hyphenated_fragment_is_reported():
    errors = text_fit_errors({"elements": [_circle("Inte‑")]}, _measurer())

    assert len(errors) == 1
    assert "broken with a hyphen" in errors[0]


def test_decorative_text_and_one_character_words_are_ignored():
    decorative = {**_circle("Adesão"), "decorative": True}
    tiny_box = {**_circle("3"), "size": {"width": 4, "height": 20}}

    assert text_fit_errors({"elements": [decorative, tiny_box]}, _measurer()) == []


def test_without_font_file_the_estimate_still_catches_long_words():
    errors = text_fit_errors({"elements": [_circle("Integração")]}, FontMeasurer({}))

    assert errors and "Integração" in errors[0]


def test_template_sample_texts_fit_their_own_boxes():
    template = json.loads((TEMPLATE_DIR / "template.json").read_text(encoding="utf-8"))
    measurer = _measurer()

    overflowing = [
        error
        for layout in template["layouts"]
        for error in text_fit_errors(layout, measurer)
    ]

    assert overflowing == []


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


def test_generation_retries_when_a_word_does_not_fit(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    schema = {
        "type": "object",
        "properties": {"risk": {"type": "string", "maxLength": 6}},
        "required": ["risk"],
    }
    validator = slide_text_fit_validator(
        lambda content: {"elements": [_circle(content["risk"], name="risk")]},
        {"Montserrat": MONTSERRAT},
    )
    client = ScriptedClient([{"risk": "Adesão"}, {"risk": "R1"}])

    result = asyncio.run(
        generate_structured_with_schema_retries(
            client,
            "test-model",
            messages=[],
            response_format=object(),
            json_schema=schema,
            validate_schema=True,
            content_validator=validator,
        )
    )

    assert result == {"risk": "R1"}
    assert len(client.calls) == 2
    feedback = client.calls[1]["messages"][-1].content
    assert 'risk: the word "Adesão"' in feedback


def test_broken_validator_does_not_block_generation(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")

    def explode(_content):
        raise RuntimeError("boom")

    client = ScriptedClient([{"risk": "Adesão"}])
    result = asyncio.run(
        generate_structured_with_schema_retries(
            client,
            "test-model",
            messages=[],
            response_format=object(),
            json_schema={"type": "object", "properties": {"risk": {"type": "string"}}},
            validate_schema=True,
            content_validator=explode,
        )
    )

    assert result == {"risk": "Adesão"}
    assert len(client.calls) == 1
