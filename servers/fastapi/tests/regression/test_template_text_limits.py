"""Regressão: limite de caracteres que não cabe no próprio texto do template.

Em 2026-12-23, os cartões do Executive saíam sem rótulo em produção ("40" em
cima de "55"): a descrição, com exemplo de 101 caracteres, tinha o nome e o
limite de 4 caracteres do valor. Outros três layouts tinham o mesmo descompasso,
um deles com mínimo maior que o máximo.
"""

import json
from pathlib import Path

TEMPLATES = Path(__file__).resolve().parents[4] / "templates"


def _text_fields(node):
    if isinstance(node, list):
        for item in node:
            yield from _text_fields(item)
    elif isinstance(node, dict):
        if node.get("type") == "text" and node.get("decorative") is False:
            yield node
        for value in node.values():
            yield from _text_fields(value)


def _all_fields():
    for path in sorted(TEMPLATES.glob("*/template.json")):
        data = json.loads(path.read_text("utf-8"))
        for field in _text_fields([data.get("layouts"), data.get("merged_components")]):
            yield path.parent.name, field


def _sample(field: dict) -> str:
    return "".join(run.get("text", "") for run in field.get("runs") or [])


def test_minimum_never_exceeds_maximum():
    wrong = [
        (template, field["name"], field["min_length"], field["max_length"])
        for template, field in _all_fields()
        if field.get("min_length")
        and field.get("max_length")
        and field["min_length"] > field["max_length"]
    ]
    assert wrong == []


def test_long_sample_text_is_not_capped_at_a_fraction_of_its_size():
    wrong = sorted(
        {
            (template, field["name"], field["max_length"], len(_sample(field)))
            for template, field in _all_fields()
            if field.get("max_length")
            and len(_sample(field)) >= 40
            and len(_sample(field)) > 3 * field["max_length"]
        }
    )
    assert wrong == []
