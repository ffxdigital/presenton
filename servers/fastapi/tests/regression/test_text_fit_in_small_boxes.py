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
from utils.text_fit import FontMeasurer, _text_elements, slide_text_fit_validator, text_fit_errors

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


# --- altura: texto que transborda a caixa -------------------------------------


def _paragraph(text, *, width=200.0, height=40.0, size=14.0, runs=None):
    font = {"size": size, "family": "Montserrat", "line_height": 1.2}
    return {
        "type": "text",
        "name": "description",
        "decorative": False,
        "size": {"width": width, "height": height},
        "font": font,
        "runs": runs or [{"text": text, "font": dict(font)}],
    }


LONG_TEXT = (
    "Governos desenham políticas com objetivos específicos: aumentar a "
    "conformidade fiscal, melhorar a saúde pública e ampliar a participação."
)


def test_text_taller_than_its_box_is_reported_with_a_character_budget():
    errors = text_fit_errors({"elements": [_paragraph(LONG_TEXT)]}, _measurer())

    assert len(errors) == 1
    assert errors[0].startswith("description: the text takes about")
    assert "overflow the box" in errors[0]
    assert "write at most about" in errors[0]


def test_text_that_fits_the_box_height_is_not_reported():
    ui = {"elements": [_paragraph(LONG_TEXT, height=140.0)]}

    assert text_fit_errors(ui, _measurer()) == []


def test_runs_are_joined_without_a_space_like_the_editor_does():
    # "D" + "efine the Problem" é uma linha só numa caixa de uma linha.
    runs = [{"text": "D"}, {"text": "efine the Problem"}]
    element = _paragraph("", width=202.0, height=17.0, runs=runs)

    assert text_fit_errors({"elements": [element]}, _measurer()) == []


def test_one_line_text_is_never_reported_for_height():
    element = _paragraph("Resumo", width=300.0, height=5.0)

    assert text_fit_errors({"elements": [element]}, _measurer()) == []


def test_generation_retries_when_the_text_is_taller_than_the_box(monkeypatch):
    monkeypatch.setenv("LLM", "ollama")
    schema = {
        "type": "object",
        "properties": {"description": {"type": "string", "maxLength": 300}},
        "required": ["description"],
    }
    validator = slide_text_fit_validator(
        lambda content: {"elements": [_paragraph(content["description"])]},
        {"Montserrat": MONTSERRAT},
    )
    client = ScriptedClient([{"description": LONG_TEXT}, {"description": "Políticas públicas."}])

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

    assert result["description"] == "Políticas públicas."
    assert len(client.calls) == 2
    assert "overflow the box" in client.calls[1]["messages"][-1].content


# --- textos de exemplo dos templates da Rainha ----------------------------------

RAINHA_TEMPLATES = sorted((TEMPLATE_DIR.parent).glob("rainha-*/template.json"))


def _word_errors(path: Path) -> list[str]:
    template = json.loads(path.read_text(encoding="utf-8"))
    fonts = {
        family: str(path.parent / relative)
        for family, relative in (template.get("fonts") or {}).items()
    }
    measurer = FontMeasurer(fonts)
    return [
        f"{path.parent.name}/{layout.get('id')}: {error}"
        for layout in template["layouts"]
        for error in text_fit_errors(layout, measurer)
        if "overflow the box" not in error
    ]


def test_rainha_templates_have_no_sample_word_wider_than_its_box():
    """Regressão de 2026-12-11: "R$299 / mês" saía em 5 linhas ("R$/29/9 /mês"),
    "Investimento" quebrava no meio. As caixas eram estreitas demais (ou o texto
    vertical perdeu a rotação) e foram corrigidas nos próprios templates.
    """
    assert RAINHA_TEMPLATES, "templates da Rainha não encontrados"

    errors = [error for path in RAINHA_TEMPLATES for error in _word_errors(path)]

    assert errors == []


def test_vertical_rainha_labels_keep_their_rotation():
    comparativa = json.loads(
        (TEMPLATE_DIR.parent / "rainha-comparativa" / "template.json").read_text(encoding="utf-8")
    )
    metrics = [
        element
        for layout in comparativa["layouts"]
        if layout["id"] == "key_metrics_slide_05"
        for element in _text_elements(layout)
        if element.get("name", "").startswith("metric_value")
    ]

    assert len(metrics) == 3
    assert all(element["rotation"] == 270.0 for element in metrics)
    assert all(element["size"]["width"] > element["size"]["height"] for element in metrics)


def test_rainha_templates_have_no_upside_down_text():
    """Regressão de 2026-12-11: o conversor gravou `rotation` 180 em texto de
    formas viradas no PowerPoint (setas do funil, letras A/B/C/D, números), e o
    editor desenhava o texto de cabeça para baixo. Rotação vertical legítima é
    270 (ver `test_vertical_rainha_labels_keep_their_rotation`).
    """
    upside_down = [
        f"{path.parent.name}/{layout.get('id')}: {element.get('name')}"
        for path in RAINHA_TEMPLATES
        for layout in json.loads(path.read_text(encoding="utf-8"))["layouts"]
        for element in _text_elements(layout)
        if element.get("rotation") in (180, 180.0)
    ]

    assert upside_down == []


def _tables(node):
    if isinstance(node, dict):
        if node.get("type") == "table":
            yield node
        for value in node.values():
            yield from _tables(value)
    elif isinstance(node, list):
        for item in node:
            yield from _tables(item)


def test_rainha_tables_are_wide_enough_for_their_columns():
    """Regressão de 2026-12-11: tabelas de cronograma com 31 colunas de mesma
    largura (~38 px) empilhavam as letras da coluna "Tarefas" ("Planeja/ment/o").
    A tabela não tem largura por coluna, então o template usa no máximo 13
    colunas (rótulo + 8 semanas, ~130 px cada): nenhuma coluna menor que 60 px.
    """
    narrow = []
    for path in RAINHA_TEMPLATES:
        template = json.loads(path.read_text(encoding="utf-8"))
        for layout in template["layouts"]:
            for table in _tables(layout):
                columns = table.get("max_columns") or len(table["columns"])
                if table["size"]["width"] / columns < 60:
                    narrow.append(f"{path.parent.name}/{layout['id']}: {columns} colunas")

    assert narrow == []


def test_risk_matrix_circles_only_take_short_codes():
    """Regressão de 2026-12-11: os círculos da matriz de risco do Status Report
    guardam códigos ("R1" a "R6"), mas o limite de 6 caracteres deixava o modelo
    escrever nomes ("Integração") e hifenizar quando não cabiam ("Inte‑"), o que
    custava 2 a 3 tentativas por slide. O limite agora é 3, que cabe no círculo.
    """
    wide = []
    for slug in (
        "rainha-status-report-de-projeto-indigo",
        "rainha-status-report-de-projeto-preto-verde-agua",
    ):
        template = json.loads((TEMPLATE_DIR.parent / slug / "template.json").read_text(encoding="utf-8"))
        layout = next(item for item in template["layouts"] if item["id"] == "text_content_slide_14")
        for element in _text_elements(layout):
            width = element["size"]["width"]
            if element["name"].startswith("section_label") and width < 50:
                if element.get("max_length") != 3:
                    wide.append(f"{slug}: {element['name']} max_length={element.get('max_length')}")

    assert wide == []


def test_risk_matrix_layout_tells_the_model_the_circles_hold_r_codes():
    """Regressão de 2026-12-12: com o limite de 3 caracteres os círculos
    deixaram de hifenizar, mas o modelo passou a escrever a inicial do nível
    ("A", "M", "B") no lugar do código do risco. A descrição do layout, que o
    modelo lê, agora diz que o círculo leva só "R1", "R2"… e que o da matriz e o
    da lista repetem o mesmo código.
    """
    missing = []
    for slug in (
        "rainha-status-report-de-projeto-indigo",
        "rainha-status-report-de-projeto-preto-verde-agua",
    ):
        template = json.loads((TEMPLATE_DIR.parent / slug / "template.json").read_text(encoding="utf-8"))
        layout = next(item for item in template["layouts"] if item["id"] == "text_content_slide_14")
        description = layout.get("description", "")
        # Os círculos levam o código; as pílulas de nível (label_7 a label_12)
        # continuam com o nível em palavras. Sem citar os campos, o modelo pôs
        # "R1" também nas pílulas (geração real de 2026-12-14).
        if "R1" not in description or "same code" not in description or "label_7" not in description:
            missing.append(slug)

    assert missing == []


def test_risk_matrix_header_label_fits_probabilidade():
    """Regressão de 2026-12-14: em geração real o modelo escreveu "Probabilidade"
    (100 px) em `section_label_13` do menu do topo da matriz de risco, cuja caixa
    tinha 91 px, e o texto quebrava no meio. A caixa passou a 111 px, alargada
    dos dois lados, com o texto centrado no mesmo ponto.
    """
    for slug in (
        "rainha-status-report-de-projeto-indigo",
        "rainha-status-report-de-projeto-preto-verde-agua",
    ):
        template = json.loads((TEMPLATE_DIR.parent / slug / "template.json").read_text(encoding="utf-8"))
        layout = next(item for item in template["layouts"] if item["id"] == "text_content_slide_14")
        element = next(item for item in _text_elements(layout) if item["name"] == "section_label_13")
        assert element["size"]["width"] >= 111
        center = element["position"]["x"] + element["size"]["width"] / 2
        assert abs(center - (717.31 + 91.39 / 2)) < 0.05


def test_box_shorter_than_one_line_is_not_a_height_limit():
    """IA-1E, item 1: o "intro_headline" do template Executive tem fonte de 56 px numa caixa de 8 px.

    Nenhum texto cabe ali; reprovar fazia o laço pedir "no máximo 2 caracteres" e gastar as três
    correções do modelo em cada geração com esse layout.
    """
    headline = {
        "type": "text",
        "name": "intro_headline",
        "decorative": False,
        "size": {"width": 583.26, "height": 8},
        "font": {"size": 55.99, "family": "Montserrat", "bold": False},
        "runs": [{"text": "Rede de escolas conectada por dados e IA"}],
    }
    assert text_fit_errors({"elements": [headline]}, _measurer()) == []

    normal = {**headline, "name": "title", "size": {"width": 583.26, "height": 60}}
    assert any("overflow the box" in error for error in text_fit_errors({"elements": [normal]}, _measurer()))


def _template_text_boxes(template: str):
    data = json.loads((TEMPLATE_DIR.parent / template / "template.json").read_text())
    for layout in data["layouts"]:
        for element in _text_elements(layout):
            if element.get("decorative") is False and element.get("name"):
                yield layout.get("id"), element


def test_no_text_box_of_executive_and_editorial_asks_for_the_impossible():
    """Em dois templates prontos, nenhuma caixa de texto reprova por altura sem solução.

    Para toda caixa mais baixa que uma linha da fonte, um texto de qualquer tamanho não pode
    gerar erro de altura (IA-1E, item 1: o Executive travava a geração no "intro_headline").
    """
    checked = 0
    for template in ("executive", "editorial"):
        for layout_id, element in _template_text_boxes(template):
            size = (element.get("font") or {}).get("size")
            height = (element.get("size") or {}).get("height")
            if not (isinstance(size, (int, float)) and isinstance(height, (int, float)) and height < size):
                continue
            checked += 1
            long_text = {**element, "runs": [{"text": "palavra " * 30}]}
            errors = text_fit_errors({"elements": [long_text]}, FontMeasurer({}))
            assert not any("overflow the box" in error for error in errors), (template, layout_id, errors)
    assert checked > 0
