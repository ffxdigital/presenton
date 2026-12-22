"""Nomes de elemento com espaço ("Group 6") não podem chegar ao provedor de IA.

A Anthropic só aceita nomes de propriedade no padrão abaixo e responde 400, o que
derrubava a geração em produção no layout de gráfico do template Executive.
"""

import asyncio
import json
import re
from pathlib import Path

import pytest
from llmai.shared import JSONSchemaResponse

from templates.v2.schema import get_template_schema
from utils import llm_utils
from utils.llm_calls.generate_slide_content import _prepare_response_schema
from utils.schema_utils import restore_property_names, to_provider_safe_schema

ACCEPTED = re.compile(r"^[a-zA-Z0-9_.-]{1,64}$")
TEMPLATES = Path(__file__).resolve().parents[4] / "templates"


def _property_names(node):
    if isinstance(node, dict):
        yield from (node.get("properties") or {})
        for value in node.values():
            yield from _property_names(value)
    elif isinstance(node, list):
        for item in node:
            yield from _property_names(item)


@pytest.mark.parametrize("path", sorted(TEMPLATES.glob("*/template.json")), ids=lambda p: p.parent.name)
def test_every_template_sends_only_accepted_names(path):
    for layout in get_template_schema(json.loads(path.read_text()))["layouts"]:
        schema = _prepare_response_schema(layout.get("schema"))
        if schema is None:
            continue
        rejected = [n for n in _property_names(to_provider_safe_schema(schema)) if not ACCEPTED.match(n)]
        assert rejected == [], layout.get("layout_id")


def _object(properties):
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


SCHEMA = _object(
    {
        "cards_ list": {"type": "array", "items": _object({"Group 6": {"type": "string"}})},
        "Group 6": {"$ref": "#/$defs/card"},
        "Group_6": {"type": "string"},
    }
) | {"$defs": {"card": _object({"título do cartão": {"type": "string"}})}}


def test_renaming_keeps_required_in_step_and_avoids_collisions():
    safe = to_provider_safe_schema(SCHEMA)
    names = list(safe["properties"])
    assert len(set(names)) == 3 and "Group_6" in names
    assert safe["required"] == names
    assert all(ACCEPTED.match(n) for n in _property_names(safe))
    assert SCHEMA["required"] == ["cards_ list", "Group 6", "Group_6"]


def test_generation_sends_safe_names_and_returns_the_original_ones(monkeypatch):
    sent = {}

    async def fake_generate(client, **kwargs):
        schema = sent["schema"] = kwargs["response_format"].json_schema
        cards, group, plain = schema["properties"]
        item = next(iter(schema["properties"][cards]["items"]["properties"]))
        title = next(iter(schema["$defs"]["card"]["properties"]))
        return {cards: [{item: "a"}], group: {title: "b"}, plain: "c"}

    monkeypatch.setattr(llm_utils, "_generate_structured_content", fake_generate)
    monkeypatch.setattr(llm_utils, "get_generate_kwargs", lambda client, **kwargs: kwargs)

    content = asyncio.run(
        llm_utils.generate_structured_with_schema_retries(
            None,
            "modelo",
            messages=[],
            response_format=JSONSchemaResponse(name="response", json_schema=SCHEMA, strict=True),
            json_schema=SCHEMA,
            validate_schema=True,
        )
    )

    assert all(ACCEPTED.match(n) for n in _property_names(sent["schema"]))
    assert content == {
        "cards_ list": [{"Group 6": "a"}],
        "Group 6": {"título do cartão": "b"},
        "Group_6": "c",
    }


def test_content_without_renamed_names_is_untouched():
    content = {"title": "x"}
    assert restore_property_names(content, _object({"title": {"type": "string"}})) == content
