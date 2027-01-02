import asyncio
import io
import json
import re
import zipfile
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from fontTools.ttLib import TTFont
from pptx import Presentation
from pptx.util import Pt

from services import export_task_service
from utils.font_embed import embed_fonts, parse_eot_header, ttf_to_eot, used_variants

PUBLIC = Path(__file__).resolve().parents[3] / "nextjs" / "public"
CATALOG = {
    item["font_name"].casefold(): (item["font_name"], item["font_url"])
    for item in json.loads(
        (Path(__file__).resolve().parents[2] / "templates" / "assets" / "fonts.json").read_text(encoding="utf-8")
    )
}
pytestmark = pytest.mark.skipif(not (PUBLIC / "vendor" / "fonts").is_dir(), reason="catálogo de fontes ausente")


def _deck(*runs):
    """runs: (texto, fonte, bold, italic)."""
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    box = slide.shapes.add_textbox(0, 0, prs.slide_width, prs.slide_height)
    for index, (text, font, bold, italic) in enumerate(runs):
        paragraph = box.text_frame.paragraphs[0] if index == 0 else box.text_frame.add_paragraph()
        run = paragraph.add_run()
        run.text = text
        run.font.name, run.font.bold, run.font.italic, run.font.size = font, bold, italic, Pt(20)
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def _parts(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    return z, [n for n in z.namelist() if n.startswith("ppt/fonts/")]


def test_used_variants_detects_each_style_and_ignores_theme_refs():
    data = _deck(("a", "Poppins", False, False), ("b", "Poppins", True, False), ("c", "Lora", False, True),
                 ("d", "Lora", True, True), ("e", "+mn-lt", False, False))
    assert used_variants(data) == {"Poppins": {"regular", "bold"}, "Lora": {"italic", "boldItalic"}}


def test_eot_wraps_the_ttf_untouched_with_a_readable_header():
    ttf = (PUBLIC / "vendor/fonts/sans_serif/poppins/Poppins-Bold.ttf").read_bytes()
    eot = ttf_to_eot(ttf)
    header = parse_eot_header(eot)
    assert header["total"] == len(eot) and header["magic"] == 0x504C
    assert header["version"] == 0x00020001 and header["flags"] == 0  # sem compressão
    assert header["weight"] == 700 and header["names"][0] == "Poppins"
    assert header["font_data"] == ttf


def test_static_family_is_embedded_and_registered_in_schema_order():
    data = _deck(("a", "Poppins", False, False), ("b", "Poppins", True, False))
    out, summary = embed_fonts(data, CATALOG, PUBLIC)
    assert summary["embedded"] == {"Poppins": ["bold", "regular"]} and not summary["skipped"]
    z, parts = _parts(out)
    assert len(parts) == 2
    presentation = z.read("ppt/presentation.xml").decode()
    assert 'embedTrueTypeFonts="1"' in presentation
    listing = re.search(r"<p:embeddedFontLst>.*?</p:embeddedFontLst>", presentation, re.S).group(0)
    assert '<p:font typeface="Poppins"/>' in listing and "<p:regular " in listing and "<p:bold " in listing
    assert presentation.index("<p:notesSz") < presentation.index("<p:embeddedFontLst>")
    if "<p:defaultTextStyle" in presentation:
        assert presentation.index("<p:embeddedFontLst>") < presentation.index("<p:defaultTextStyle")
    assert 'Extension="fntdata"' in z.read("[Content_Types].xml").decode()
    rels = z.read("ppt/_rels/presentation.xml.rels").decode()
    assert rels.count("relationships/font") == 2
    assert len(Presentation(io.BytesIO(out)).slides) == 1  # continua um PPTX válido
    assert z.testzip() is None


def test_variable_family_gets_static_regular_and_bold_instances():
    data = _deck(("a", "Inter", False, False), ("b", "Inter", True, False))
    out, summary = embed_fonts(data, CATALOG, PUBLIC)
    assert summary["embedded"] == {"Inter": ["bold", "regular"]}
    z, parts = _parts(out)
    weights = {}
    for part in parts:
        header = parse_eot_header(z.read(part))
        font = TTFont(io.BytesIO(header["font_data"]))
        assert "fvar" not in font  # sem eixos variáveis: o PowerPoint não os entende
        weights[header["weight"]] = header["names"][1]
    assert weights == {400: "Regular", 700: "Bold"}


def test_bold_is_embedded_even_when_only_regular_is_used():
    # Títulos em Playfair Display saem com b="0": sem esta regra só o normal ia no arquivo.
    data = _deck(("Título", "Playfair Display", False, False))
    assert used_variants(data) == {"Playfair Display": {"regular"}}
    out, summary = embed_fonts(data, CATALOG, PUBLIC)
    assert summary["embedded"] == {"Playfair Display": ["bold", "regular"]}
    z, parts = _parts(out)
    assert len(parts) == 2
    listing = re.search(r"<p:embeddedFontLst>.*?</p:embeddedFontLst>", z.read("ppt/presentation.xml").decode(), re.S).group(0)
    assert "<p:regular " in listing and "<p:bold " in listing
    weights = sorted(parse_eot_header(z.read(part))["weight"] for part in parts)
    assert weights == [400, 700]  # negrito real (instância 700), não o arquivo normal repetido


def test_italic_is_still_embedded_only_when_used():
    out, summary = embed_fonts(_deck(("a", "Lora", False, False)), CATALOG, PUBLIC)
    assert summary["embedded"] == {"Lora": ["bold", "regular"]}
    out, summary = embed_fonts(_deck(("a", "Lora", False, True)), CATALOG, PUBLIC)
    assert summary["embedded"] == {"Lora": ["bold", "italic", "regular"]}


def test_font_outside_catalog_is_skipped_and_bytes_are_untouched():
    data = _deck(("a", "Segoe UI", False, False))
    out, summary = embed_fonts(data, CATALOG, PUBLIC)
    assert out is data
    assert summary == {"embedded": {}, "skipped": [{"font": "Segoe UI", "reason": "not-in-catalog"}]}


def test_missing_font_file_is_skipped_without_breaking_others(tmp_path):
    data = _deck(("a", "Poppins", False, False), ("b", "Lora", False, False))
    catalog = dict(CATALOG)
    catalog["lora"] = ("Lora", "/vendor/fonts/serif/lora/DoesNotExist.ttf")
    out, summary = embed_fonts(data, catalog, PUBLIC)
    assert summary["embedded"] == {"Poppins": ["bold", "regular"]}
    assert summary["skipped"] == [{"font": "Lora", "reason": "file-not-found"}]


def test_embedding_twice_does_not_duplicate_the_font_list():
    data = _deck(("a", "Poppins", False, False))
    once, _ = embed_fonts(data, CATALOG, PUBLIC)
    twice, _ = embed_fonts(once, CATALOG, PUBLIC)
    presentation = zipfile.ZipFile(io.BytesIO(twice)).read("ppt/presentation.xml").decode()
    assert presentation.count("<p:embeddedFontLst>") == 1
    assert presentation.count("<p:embeddedFont>") == 1


def _service():
    return object.__new__(export_task_service.ExportTaskService)


def test_service_embeds_only_with_the_flag(tmp_path, monkeypatch):
    for flag, expected in (("1", True), ("", False), ("0", False)):
        path = tmp_path / f"deck{flag or 'x'}.pptx"
        path.write_bytes(_deck(("a", "Poppins", False, False)))
        service = _service()
        monkeypatch.setenv("PRESENTON_EMBED_FONTS", flag)
        monkeypatch.setattr(service, "_run_task", AsyncMock(return_value={}))
        monkeypatch.setattr(service, "_resolve_output_path", lambda data, p=path: str(p))
        monkeypatch.setattr(service, "_move_export_to_owner", lambda p: p)
        monkeypatch.setattr(service, "_ensure_output_readable", lambda p: None)
        result = asyncio.run(service.export_from_url("https://h/pdf-maker", "Deck", "pptx"))
        assert bool(result.embedded_fonts and result.embedded_fonts["embedded"]) is expected
        assert bool(_parts(path.read_bytes())[1]) is expected


def test_service_never_embeds_into_pdf(tmp_path, monkeypatch):
    path = tmp_path / "deck.pdf"
    path.write_bytes(b"%PDF")
    service = _service()
    monkeypatch.setenv("PRESENTON_EMBED_FONTS", "1")
    monkeypatch.setattr(service, "_run_task", AsyncMock(return_value={}))
    monkeypatch.setattr(service, "_resolve_output_path", lambda data: str(path))
    monkeypatch.setattr(service, "_move_export_to_owner", lambda p: p)
    monkeypatch.setattr(service, "_ensure_output_readable", lambda p: None)
    result = asyncio.run(service.export_from_url("https://h/pdf-maker", "Deck", "pdf"))
    assert result.embedded_fonts is None and path.read_bytes() == b"%PDF"


def test_service_keeps_export_when_file_is_not_a_pptx(tmp_path, monkeypatch):
    path = tmp_path / "deck.pptx"
    path.write_bytes(b"not a pptx")
    monkeypatch.setenv("FONT_ASSETS_DIR", str(PUBLIC))
    summary = asyncio.run(_service()._embed_fonts(str(path)))
    assert summary["embedded"] == {} and "error" in summary
    assert path.read_bytes() == b"not a pptx"


def test_restricted_license_and_non_truetype_are_not_embedded(monkeypatch):
    from utils import font_embed

    class Font(dict):
        def __init__(self, fs_type, glyf=True):
            super().__init__({"OS/2": type("OS2", (), {"fsType": fs_type})()})
            if glyf:
                self["glyf"] = object()

    for font, expected in (
        (Font(0), None),
        (Font(0x0008), None),
        (Font(0x0002), "license-forbids-embedding"),
        (Font(0, glyf=False), "not-truetype"),
    ):
        monkeypatch.setattr(font_embed, "TTFont", lambda _data, font=font: font)
        assert font_embed._cannot_embed(b"") == expected
