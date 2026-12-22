import asyncio
import io
from unittest.mock import AsyncMock

import pytest
from pptx import Presentation
from pptx.util import Emu

from services import export_task_service
from utils.native_charts import apply_native_charts, parse_color

PX = 9525  # slide de 1280px em 12192000 EMU


def _png() -> io.BytesIO:
    # PNG 1x1 válido.
    import base64
    return io.BytesIO(base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))


def _deck(pictures):
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for x, y, w, h in pictures:
        slide.shapes.add_picture(_png(), Emu(x * PX), Emu(y * PX), Emu(w * PX), Emu(h * PX))
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def _chart(**over):
    base = {
        "slide": 1, "id": "c1", "type": "bar", "horizontal": False, "stacked": False,
        "labels": ["T1", "T2", "T3"],
        "series": [{"label": "Receita", "data": [1, 2, 3], "colors": ["#155DFC"] * 3, "borders": []}],
        "legend": {"display": True, "position": "top"},
        "rect": {"x": 48, "y": 127, "w": 1000, "h": 480},
        "slideSize": {"w": 1280, "h": 720},
    }
    base.update(over)
    return base


def _shapes(data):
    return list(Presentation(io.BytesIO(data)).slides[0].shapes)


def test_bar_image_becomes_editable_chart_in_same_place():
    out, summary = apply_native_charts(_deck([(48, 127, 1000, 480)]), [_chart()])
    assert [r["type"] for r in summary["replaced"]] == ["bar"]
    (shape,) = _shapes(out)
    assert shape.has_chart
    assert (shape.left, shape.top, shape.width, shape.height) == (48 * PX, 127 * PX, 1000 * PX, 480 * PX)
    assert list(shape.chart.plots[0].series[0].values) == [1.0, 2.0, 3.0]
    assert list(shape.chart.plots[0].categories) == ["T1", "T2", "T3"]


def _xml(data: bytes) -> str:
    import zipfile
    z = zipfile.ZipFile(io.BytesIO(data))
    return "".join(z.read(n).decode() for n in z.namelist() if n.startswith("ppt/charts/chart"))


def test_value_labels_carry_suffix_size_bold_and_position():
    chart = _chart(dataLabels={"prefix": "", "suffix": " GW", "color": "#123d38", "size": 16, "bold": True,
                               "anchor": "end", "align": "end"})
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [chart])
    xml = _xml(out)
    assert "<c:dLbls>" in xml and '<c:showVal val="1"/>' in xml
    assert 'formatCode="[$-416]#,##0&quot; GW&quot;"' in xml
    assert '<c:dLblPos val="outEnd"/>' in xml
    assert 'sz="1200"' in xml and 'b="1"' in xml  # 16 px = 12 pt


def test_no_value_labels_when_plugin_is_off():
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [_chart()])
    assert "<c:dLbls>" not in _xml(out)


def test_stacked_bar_does_not_get_an_invalid_outside_position():
    chart = _chart(stacked=True, dataLabels={"anchor": "end", "align": "end"})
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [chart])
    assert "outEnd" not in _xml(out)


def test_line_label_position_follows_align():
    chart = _chart(type="line", dataLabels={"align": "top"})
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [chart])
    assert '<c:dLblPos val="t"/>' in _xml(out)


def test_axis_scale_and_per_bar_colors_are_kept():
    chart = _chart(valueAxis={"min": 0, "max": 50, "step": 10},
                   series=[{"label": "S", "data": [1, 2, 3], "colors": ["#111111", "#EFB842", "#111111"], "borders": []}])
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [chart])
    xml = _xml(out)
    assert '<c:max val="50.0"/>' in xml and '<c:min val="0.0"/>' in xml and '<c:majorUnit val="10.0"/>' in xml
    assert xml.count("<c:dPt>") == 3 and "EFB842" in xml


def test_single_color_bar_has_no_per_point_overrides():
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [_chart()])
    assert "<c:dPt>" not in _xml(out)


def test_replaced_picture_is_dropped_from_the_package():
    import zipfile
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [_chart()])
    names = zipfile.ZipFile(io.BytesIO(out)).namelist()
    assert not [n for n in names if n.startswith("ppt/media/")]
    assert any(n.startswith("ppt/charts/chart") for n in names)
    assert any(n.startswith("ppt/embeddings/") for n in names)


@pytest.mark.parametrize("kind", ["line", "pie", "doughnut", "radar"])
def test_other_category_types_are_converted(kind):
    out, summary = apply_native_charts(_deck([(48, 127, 1000, 480)]), [_chart(type=kind)])
    assert summary["replaced"] and _shapes(out)[0].has_chart


def test_scatter_uses_xy_points():
    chart = _chart(type="scatter", labels=[], series=[{"label": "S", "data": [{"x": 1, "y": 2}, {"x": 3, "y": 4}], "colors": ["rgba(255,0,0,0.5)"], "borders": []}])
    out, summary = apply_native_charts(_deck([(48, 127, 1000, 480)]), [chart])
    assert summary["replaced"] and _shapes(out)[0].has_chart


def test_picture_stays_when_nothing_matches_and_bytes_are_untouched():
    original = _deck([(0, 0, 100, 100)])
    out, summary = apply_native_charts(original, [_chart()])
    assert out is original
    assert summary["skipped"][0]["reason"] == "picture-not-found"


def test_unsupported_type_slide_range_and_bad_data_are_skipped_without_breaking_others():
    deck = _deck([(48, 127, 1000, 480)])
    charts = [
        _chart(type="bubble", id="a"),
        _chart(slide=9, id="b"),
        _chart(labels=[], id="c"),
        _chart(id="ok"),
    ]
    out, summary = apply_native_charts(deck, charts)
    assert [r["id"] for r in summary["replaced"]] == ["ok"]
    assert {s["id"]: s["reason"] for s in summary["skipped"]} == {
        "a": "type:bubble", "b": "slide-out-of-range", "c": "error:ValueError",
    }
    assert _shapes(out)[0].has_chart


def test_each_picture_is_used_once():
    deck = _deck([(48, 127, 1000, 480)])
    out, summary = apply_native_charts(deck, [_chart(id="a"), _chart(id="b")])
    assert [r["id"] for r in summary["replaced"]] == ["a"]
    assert summary["skipped"][0]["reason"] == "picture-not-found"


def test_unrelated_pictures_are_kept():
    deck = _deck([(48, 127, 1000, 480), (10, 10, 50, 50)])
    out, _ = apply_native_charts(deck, [_chart()])
    kinds = sorted("chart" if s.has_chart else "pic" for s in _shapes(out))
    assert kinds == ["chart", "pic"]


@pytest.mark.parametrize("raw,expected", [
    ("#155DFC", "155DFC"), ("#f00", "FF0000"), ("#11223344", "112233"),
    ("rgba(0, 128, 255, 0.5)", "0080FF"), ("rgb(1,2,3)", "010203"),
])
def test_parse_color(raw, expected):
    assert str(parse_color(raw)) == expected


@pytest.mark.parametrize("raw", [None, 5, "red", "", "#12"])
def test_parse_color_rejects_unknown(raw):
    assert parse_color(raw) is None


def _service():
    return object.__new__(export_task_service.ExportTaskService)


def test_service_rewrites_pptx_in_place_and_reports(tmp_path):
    path = tmp_path / "deck.pptx"
    path.write_bytes(_deck([(48, 127, 1000, 480)]))
    payload = {"status": "ok", "charts": [_chart()]}
    summary = asyncio.run(_service()._apply_native_charts(str(path), payload))
    assert summary == {"replaced": 1, "skipped": []}
    assert _shapes(path.read_bytes())[0].has_chart


@pytest.mark.parametrize("payload", [None, "x", {}, {"status": "error", "charts": [_chart()]}, {"status": "ok", "charts": []}])
def test_service_ignores_missing_or_failed_extraction(tmp_path, payload):
    path = tmp_path / "deck.pptx"
    original = _deck([(48, 127, 1000, 480)])
    path.write_bytes(original)
    assert asyncio.run(_service()._apply_native_charts(str(path), payload)) is None
    assert path.read_bytes() == original


def test_service_keeps_export_when_file_is_not_a_pptx(tmp_path):
    path = tmp_path / "deck.pptx"
    path.write_bytes(b"not a pptx")
    summary = asyncio.run(_service()._apply_native_charts(str(path), {"status": "ok", "charts": [_chart()]}))
    assert summary["replaced"] == 0 and "error" in summary
    assert path.read_bytes() == b"not a pptx"


def test_export_from_url_wires_native_charts_only_for_pptx(tmp_path, monkeypatch):
    for fmt, expect in (("pptx", 1), ("pdf", None)):
        path = tmp_path / f"deck.{fmt}"
        path.write_bytes(_deck([(48, 127, 1000, 480)]))
        service = _service()
        monkeypatch.setattr(service, "_run_task", AsyncMock(return_value={"native_charts": {"status": "ok", "charts": [_chart()]}}))
        monkeypatch.setattr(service, "_resolve_output_path", lambda data, p=path: str(p))
        monkeypatch.setattr(service, "_move_export_to_owner", lambda p: p)
        monkeypatch.setattr(service, "_ensure_output_readable", lambda p: None)
        result = asyncio.run(service.export_from_url("https://h/pdf-maker", "Deck", fmt))
        assert (result.native_charts or {}).get("replaced") == expect


def test_brazilian_number_format_and_zero_based_axis():
    """IA-1F, itens 4 e 5: eixo em zero, sem degraus herdados de um começo negativo."""
    chart = _chart(valueAxis={"min": -200, "max": 2000, "step": 500}, dataLabels={},
                   series=[{"label": "S", "data": [1920, 10.1, 300]}])
    out, _ = apply_native_charts(_deck([(48, 127, 1000, 480)]), [chart])
    xml = _xml(out)
    assert '<c:min val="0.0"/>' in xml and "<c:majorUnit" not in xml
    assert 'formatCode="[$-416]#,##0.0#"' in xml
