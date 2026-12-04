"""Troca a imagem de gráficos Chart.js de um PPTX exportado por gráficos nativos.

O export open-source rasteriza todo <canvas>. O runner extrai a configuração de cada
gráfico no navegador (scripts/render-check.mjs: extractCharts); aqui cada imagem que
cobre o canvas de origem vira um gráfico do PowerPoint, editável e com planilha
embutida. O que não dá para reproduzir (tipo ou dados fora do suportado, imagem não
encontrada) continua como imagem: a conversão nunca piora o arquivo.
"""
from __future__ import annotations

import io
import re
from typing import Any, Iterable

from pptx import Presentation
from pptx.chart.data import CategoryChartData, XyChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.util import Pt

_LEGEND_POSITIONS = {
    "top": XL_LEGEND_POSITION.TOP,
    "bottom": XL_LEGEND_POSITION.BOTTOM,
    "left": XL_LEGEND_POSITION.LEFT,
    "right": XL_LEGEND_POSITION.RIGHT,
}
_MATCH_TOLERANCE_PX = 3.0
_RGB = re.compile(r"rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)")
_HEX = re.compile(r"^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})([0-9a-fA-F]{2})?$")


def parse_color(value: Any) -> RGBColor | None:
    """Aceita #rgb, #rrggbb(aa) e rgb()/rgba(); outra coisa vira None."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    match = _HEX.match(text)
    if match:
        digits = match.group(1)
        if len(digits) == 3:
            digits = "".join(ch * 2 for ch in digits)
        return RGBColor.from_string(digits.upper())
    match = _RGB.match(text)
    if match:
        r, g, b = (max(0, min(255, round(float(part)))) for part in match.groups())
        return RGBColor(r, g, b)
    return None


def _chart_type(chart: dict[str, Any]) -> XL_CHART_TYPE | None:
    kind = chart.get("type")
    horizontal = bool(chart.get("horizontal"))
    stacked = bool(chart.get("stacked"))
    if kind == "bar":
        if horizontal:
            return XL_CHART_TYPE.BAR_STACKED if stacked else XL_CHART_TYPE.BAR_CLUSTERED
        return XL_CHART_TYPE.COLUMN_STACKED if stacked else XL_CHART_TYPE.COLUMN_CLUSTERED
    if kind == "line":
        return XL_CHART_TYPE.LINE_MARKERS
    if kind == "pie":
        return XL_CHART_TYPE.PIE
    if kind == "doughnut":
        return XL_CHART_TYPE.DOUGHNUT
    if kind == "radar":
        return XL_CHART_TYPE.RADAR_MARKERS
    if kind == "scatter":
        return XL_CHART_TYPE.XY_SCATTER
    return None


def _number(value: Any) -> float | None:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _chart_data(chart: dict[str, Any]):
    series = chart.get("series")
    if not isinstance(series, list) or not series:
        raise ValueError("no-series")
    if chart["type"] == "scatter":
        data = XyChartData()
        for index, item in enumerate(series):
            target = data.add_series(str(item.get("label") or f"Series {index + 1}"))
            for point in item.get("data") or []:
                x, y = _number(point.get("x")), _number(point.get("y"))
                if x is not None and y is not None:
                    target.add_data_point(x, y)
        return data
    labels = [str(label) for label in chart.get("labels") or []]
    if not labels:
        raise ValueError("no-labels")
    data = CategoryChartData()
    data.categories = labels
    for index, item in enumerate(series):
        values = [_number(v) for v in (item.get("data") or [])][: len(labels)]
        values += [None] * (len(labels) - len(values))
        data.add_series(str(item.get("label") or f"Series {index + 1}"), values)
    return data


def _style(native_chart, chart: dict[str, Any]) -> None:
    kind = chart["type"]
    plot = native_chart.plots[0]
    for index, series in enumerate(plot.series):
        source = chart["series"][index]
        colors = [parse_color(c) for c in source.get("colors") or []]
        if kind in ("pie", "doughnut"):
            for point_index, color in enumerate(colors):
                if color is not None:
                    point = series.points[point_index]
                    point.format.fill.solid()
                    point.format.fill.fore_color.rgb = color
            continue
        color = next((c for c in colors if c is not None), None)
        border = next((parse_color(c) for c in source.get("borders") or [] if parse_color(c)), None)
        if kind in ("line", "radar", "scatter"):
            line_color = border or color
            if line_color is not None:
                series.format.line.color.rgb = line_color
                if kind != "scatter":
                    series.marker.format.fill.solid()
                    series.marker.format.fill.fore_color.rgb = line_color
        elif color is not None:
            series.format.fill.solid()
            series.format.fill.fore_color.rgb = color
    title = chart.get("title")
    native_chart.has_title = bool(title)
    if title:
        native_chart.chart_title.text_frame.text = str(title)
    legend = chart.get("legend") or {}
    native_chart.has_legend = bool(legend.get("display", True))
    if native_chart.has_legend:
        native_chart.legend.position = _LEGEND_POSITIONS.get(legend.get("position"), XL_LEGEND_POSITION.TOP)
        native_chart.legend.include_in_layout = False
    native_chart.font.size = Pt(12)


def _find_picture(slide, chart: dict[str, Any], px_to_emu: float, used: set[int]):
    rect = chart["rect"]
    target = [rect["x"] * px_to_emu, rect["y"] * px_to_emu, rect["w"] * px_to_emu, rect["h"] * px_to_emu]
    tolerance = _MATCH_TOLERANCE_PX * px_to_emu
    best, best_delta = None, None
    for shape in slide.shapes:
        if shape.shape_type != MSO_SHAPE_TYPE.PICTURE or id(shape._element) in used:
            continue
        delta = max(
            abs(shape.left - target[0]), abs(shape.top - target[1]),
            abs(shape.width - target[2]), abs(shape.height - target[3]),
        )
        if delta <= tolerance and (best is None or delta < best_delta):
            best, best_delta = shape, delta
    return best


def apply_native_charts(pptx_bytes: bytes, charts: Iterable[dict[str, Any]]) -> tuple[bytes, dict[str, Any]]:
    """Devolve (novo_pptx, resumo). Sem nenhuma troca, devolve os bytes originais."""
    presentation = Presentation(io.BytesIO(pptx_bytes))
    slide_count = len(presentation.slides)
    replaced: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    used: set[int] = set()
    for chart in charts:
        where = {"slide": chart.get("slide"), "id": chart.get("id")}
        try:
            kind = _chart_type(chart)
            index = int(chart["slide"]) - 1
            if kind is None:
                skipped.append({**where, "reason": f"type:{chart.get('type')}"})
                continue
            if not 0 <= index < slide_count:
                skipped.append({**where, "reason": "slide-out-of-range"})
                continue
            slide = presentation.slides[index]
            px_to_emu = presentation.slide_width / float(chart["slideSize"]["w"])
            picture = _find_picture(slide, chart, px_to_emu, used)
            if picture is None:
                skipped.append({**where, "reason": "picture-not-found"})
                continue
            data = _chart_data(chart)
            frame = slide.shapes.add_chart(kind, picture.left, picture.top, picture.width, picture.height, data)
            _style(frame.chart, chart)
            # A imagem sai e o gráfico assume o mesmo lugar na ordem de empilhamento.
            tree = picture._element.getparent()
            position = list(tree).index(picture._element)
            tree.remove(frame._element)
            tree.insert(position, frame._element)
            tree.remove(picture._element)
            slide.part.drop_rel(picture._element.blip_rId)  # a imagem sai do pacote
            used.add(id(picture._element))
            replaced.append({**where, "type": chart["type"]})
        except Exception as error:  # um gráfico ruim não pode derrubar os outros
            skipped.append({**where, "reason": f"error:{type(error).__name__}"})
    summary = {"replaced": replaced, "skipped": skipped}
    if not replaced:
        return pptx_bytes, summary
    output = io.BytesIO()
    presentation.save(output)
    return output.getvalue(), summary
