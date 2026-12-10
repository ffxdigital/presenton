"""Regressão: texto de exemplo dos templates da Rainha do PPT em todo slide.

Em 2026-12-10, uma apresentação gerada com o template "Status Report De
Projeto Índigo" saiu com "Atlas Alimentos" no topo e "PROJETO HORIZONTE ·
STATUS REPORT Nº 08 · AGOSTO DE 2027" no rodapé de todos os slides. O
conversor tinha marcado o nome da marca, o slogan e o rodapé como decorativos
(``decorative: true``), e texto decorativo fica fora do esquema que a IA
preenche. Agora são campos (``brand_name``, ``brand_tagline``,
``footer_text``) que a IA escreve a partir do roteiro.
"""

import json
from pathlib import Path

import pytest

from templates.v2.schema import get_component_schema

TEMPLATES_ROOT = Path(__file__).resolve().parents[4] / "templates"
RAINHA_DIRS = sorted(TEMPLATES_ROOT.glob("rainha-*/template.json"))

# Rótulo genérico, igual em qualquer apresentação: pode continuar fixo.
ALLOWED_DECORATIVE_TEXT = {"índice"}

SAMPLE_TEXTS = {
    "Atlas Alimentos",
    "Atelier Lys",
    "CLÍNICA VITALIS",
    "Elo Psicologia",
    "Prisma Embalagens",
    "LUMI  ODONTOLOGIA",
    "Estética avançada",
    "PSICOLOGIA CLÍNICA",
    "PROJETO HORIZONTE",
    "Nome do cliente",
}


def _text_elements(node):
    if isinstance(node, dict):
        if node.get("type") == "text":
            yield node
        for value in node.values():
            yield from _text_elements(value)
    elif isinstance(node, list):
        for value in node:
            yield from _text_elements(value)


def _text(element) -> str:
    return "".join(run.get("text", "") for run in element.get("runs", [])).strip()


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def test_rainha_templates_are_present():
    assert len(RAINHA_DIRS) >= 60


@pytest.mark.parametrize("path", RAINHA_DIRS, ids=lambda p: p.parent.name)
def test_rainha_template_has_no_fixed_sample_text(path):
    fixed = [
        _text(element)
        for element in _text_elements(_load(path))
        if element.get("decorative") is True
        and _text(element) not in ALLOWED_DECORATIVE_TEXT
    ]

    assert fixed == []


@pytest.mark.parametrize("path", RAINHA_DIRS, ids=lambda p: p.parent.name)
def test_rainha_sample_text_is_a_generated_field(path):
    for element in _text_elements(_load(path)):
        text = _text(element)
        if any(sample in text for sample in SAMPLE_TEXTS):
            # Fixo, o exemplo sairia igual em toda apresentação.
            assert element.get("decorative") is False, text
            assert element.get("name"), text


def test_status_report_layout_asks_the_model_for_brand_and_footer():
    template = _load(TEMPLATES_ROOT / "rainha-status-report-de-projeto-indigo" / "template.json")
    schemas = [
        get_component_schema(component)
        for component in template["layouts"][1]["components"]
    ]
    properties = {
        name: field
        for schema in schemas
        if schema
        for name, field in schema.get("properties", {}).items()
    }

    assert properties["brand_name"]["maxLength"] == 22
    assert properties["footer_text"]["maxLength"] == 83
