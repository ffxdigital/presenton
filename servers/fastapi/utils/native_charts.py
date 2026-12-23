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
from pptx.enum.chart import XL_CHART_TYPE, XL_DATA_LABEL_POSITION, XL_LEGEND_POSITION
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
            distinct = {str(c) for c in colors if c is not None}
            if len(distinct) > 1:  # uma cor por barra (ex.: destaque num ponto)
                for point_index, point_color in enumerate(colors):
                    if point_color is not None:
                        point = series.points[point_index]
                        point.format.fill.solid()
                        point.format.fill.fore_color.rgb = point_color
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
    _style_data_labels(native_chart, chart)
    _style_value_axis(native_chart, chart)


def _quoted(text: str) -> str:
    return '"' + text.replace('"', "") + '"' if text else ""


def _label_position(chart: dict[str, Any], labels: dict[str, Any]):
    anchor, align = labels.get("anchor"), labels.get("align")
    kind = chart["type"]
    if kind == "bar" and not chart.get("stacked") and anchor == "end" and align == "end":
        return XL_DATA_LABEL_POSITION.OUTSIDE_END
    if kind == "pie" and anchor == "end":
        return XL_DATA_LABEL_POSITION.OUTSIDE_END
    if kind == "line" and align in ("top", "bottom", "left", "right"):
        return {"top": XL_DATA_LABEL_POSITION.ABOVE, "bottom": XL_DATA_LABEL_POSITION.BELOW,
                "left": XL_DATA_LABEL_POSITION.LEFT, "right": XL_DATA_LABEL_POSITION.RIGHT}[align]
    return None


def _values(chart: dict[str, Any]) -> list[float]:
    numbers = []
    for item in chart.get("series") or []:
        for value in item.get("data") or []:
            number = _number(value.get("y") if isinstance(value, dict) else value)
            if number is not None:
                numbers.append(number)
    return numbers


def _number_format(chart: dict[str, Any]) -> str:
    """Formato brasileiro (IA-1F): o código de local pt-BR fixa milhar e decimal no PowerPoint."""
    if all(value == int(value) for value in _values(chart)):
        return "[$-416]#,##0"
    return "[$-416]#,##0.0#"


def _style_data_labels(native_chart, chart: dict[str, Any]) -> None:
    labels = chart.get("dataLabels")
    if not isinstance(labels, dict) or chart["type"] == "scatter":
        return
    plot = native_chart.plots[0]
    plot.has_data_labels = True
    data_labels = plot.data_labels
    data_labels.show_value = True
    prefix, suffix = str(labels.get("prefix") or ""), str(labels.get("suffix") or "")
    data_labels.number_format = f"{_quoted(prefix)}{_number_format(chart)}{_quoted(suffix)}"
    data_labels.number_format_is_linked = False
    size = _number(labels.get("size"))
    if size:
        data_labels.font.size = Pt(round(size * 0.75, 1))  # 1280 px = 13,333 pol
    data_labels.font.bold = bool(labels.get("bold"))
    color = parse_color(labels.get("color"))
    if color is not None:
        data_labels.font.color.rgb = color
    position = _label_position(chart, labels)
    if position is not None:
        data_labels.position = position


def _style_value_axis(native_chart, chart: dict[str, Any]) -> None:
    if chart["type"] in ("pie", "doughnut", "scatter"):
        return
    axis = chart.get("valueAxis") if isinstance(chart.get("valueAxis"), dict) else {}
    try:
        value_axis = native_chart.value_axis
    except Exception:
        return
    low, high, step = _number(axis.get("min")), _number(axis.get("max")), _number(axis.get("step"))
    values = _values(chart)
    if values and min(values) >= 0 and (low is None or low < 0):
        low, step = 0.0, None
    if chart["type"] != "radar":
        value_axis.tick_labels.number_format = _number_format(chart)
        value_axis.tick_labels.number_format_is_linked = False
    if low is not None:
        value_axis.minimum_scale = low
    if high is not None:
        value_axis.maximum_scale = high
    if step:
        value_axis.major_unit = step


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
