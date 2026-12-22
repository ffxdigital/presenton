"""Cartões de métrica nunca saem com palavra abreviada no lugar do número."""

import asyncio

import pytest

from models.presentation_layout import SlideLayoutModel
from models.presentation_outline_model import SlideOutlineModel
from services.configured_llm import ResolvedLLM
from utils.llm_calls import generate_slide_content
from utils.schema_utils import (
    get_non_numeric_metric_errors,
    number_non_numeric_metrics,
)


def _cards(*values):
    return {"cards": [{"metric_value": v, "metric_label": "Clareza"} for v in values]}


@pytest.mark.parametrize("value", ["++", "RÁP", "TOP", "−R"])
def test_abbreviated_words_are_reported(value):
    errors = get_non_numeric_metric_errors(_cards(value))
    assert len(errors) == 1
    assert "cards[0].metric_value" in errors[0].replace("$.", "")


@pytest.mark.parametrize("value", ["20%", "+3x", "01", "R$ mi", "%", "$2M", ""])
def test_figures_and_unit_labels_are_accepted(value):
    assert get_non_numeric_metric_errors(_cards(value)) == []


def test_other_text_fields_are_not_checked():
    content = {"metric_label": "Destaque", "title": "TOP"}
    assert get_non_numeric_metric_errors(content) == []


def test_fallback_numbers_only_the_broken_cards_by_position():
    content = number_non_numeric_metrics(_cards("++", "30%", "TOP"))
    assert [c["metric_value"] for c in content["cards"]] == ["01", "30%", "03"]


def test_numbered_keys_are_covered():
    content = number_non_numeric_metrics({"metric_value_1": "++", "metric_value_2": "RÁP"})
    assert content == {"metric_value_1": "01", "metric_value_2": "02"}


def test_generation_validates_and_repairs_what_the_model_leaves(monkeypatch):
    seen = {}

    async def fake_generate(*_args, content_validator, **_kwargs):
        content = _cards("RÁP", "TOP")
        # O laço de correção esgota as tentativas e devolve a resposta inválida.
        seen["errors"] = content_validator(content)
        return content

    monkeypatch.setattr(
        generate_slide_content,
        "resolve_configured_llm",
        lambda **_kwargs: ResolvedLLM(
            client=object(),
            model="m",
            metadata=None,
            context_window=None,
            client_config=None,
        ),
    )
    monkeypatch.setattr(
        generate_slide_content,
        "generate_structured_with_schema_retries",
        fake_generate,
    )

    result = asyncio.run(
        generate_slide_content.get_slide_content_from_type_and_outline(
            SlideLayoutModel(
                id="metrics",
                json_schema={
                    "type": "object",
                    "properties": {"cards": {"type": "array"}},
                },
            ),
            SlideOutlineModel(content="Proposta sem números"),
            language="Portuguese",
        )
    )

    assert len(seen["errors"]) == 2
    assert [c["metric_value"] for c in result["cards"]] == ["01", "02"]
