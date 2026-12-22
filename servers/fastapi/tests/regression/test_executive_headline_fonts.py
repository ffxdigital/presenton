"""Regressão: título do Executive sobreposto quando o visual troca a fonte.

Em 2026-12-22, em produção, o slide ``title_chart_metrics_cards_8029`` saiu com
o título em cima dele mesmo: eram quatro caixas encaixadas lado a lado na
largura da fonte Anton, e o visual "Grafite e Âmbar" aplica Heebo, bem mais
larga, a todo texto de 32 px ou mais.
"""

import json
from pathlib import Path

from utils.text_fit import FontMeasurer

TEMPLATES = Path(__file__).resolve().parents[4] / "templates"
HEEBO = str(TEMPLATES / "rainha-gestao-estrategia" / "static" / "Heebo.ttf")
# Título longo em português, com o limite de caracteres de cada linha cheio.
SAMPLES = ("Vendas crescem mês a mês", "Junho fecha 75% acima")


def _layout() -> dict:
    data = json.loads((TEMPLATES / "executive" / "template.json").read_text("utf-8"))
    return next(
        layout
        for layout in data["layouts"]
        if layout["id"] == "title_chart_metrics_cards_8029"
    )


def _texts() -> list[tuple[float, float, dict]]:
    return [
        (
            component["position"]["x"] + element["position"]["x"],
            component["position"]["y"] + element["position"]["y"],
            element,
        )
        for component in _layout()["components"]
        for element in component["elements"]
        if element["type"] == "text" and element["name"] != "page_number"
    ]


def _headlines() -> list[tuple[float, float, dict]]:
    return [item for item in _texts() if item[2]["font"]["size"] >= 32]


def test_headline_boxes_do_not_share_space():
    title_and_summary = [item for item in _texts() if item[0] < 700 and item[1] < 300]
    for index, (x, y, first) in enumerate(title_and_summary):
        for other_x, other_y, second in title_and_summary[index + 1 :]:
            apart_x = x + first["size"]["width"] <= other_x or (
                other_x + second["size"]["width"] <= x
            )
            apart_y = y + first["size"]["height"] <= other_y or (
                other_y + second["size"]["height"] <= y
            )
            assert apart_x or apart_y, f"{first['name']} invade {second['name']}"


def test_each_headline_line_fits_with_the_wider_visual_font():
    measurer = FontMeasurer({"Heebo": HEEBO})
    headlines = _headlines()
    assert len(headlines) == len(SAMPLES)
    for (_, _, element), sample in zip(headlines, SAMPLES):
        assert element["min_length"] < element["max_length"]
        assert len(sample) <= element["max_length"]
        width = measurer.word_width(
            sample,
            family="Heebo",
            size=element["font"]["size"],
            bold=bool(element["font"].get("bold")),
        )
        assert width <= element["size"]["width"], element["name"]
