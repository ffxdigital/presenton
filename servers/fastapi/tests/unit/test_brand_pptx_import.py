"""Importação de Kit de Marca a partir de um .pptx (utils/brand_pptx_import.py e serviço)."""

import asyncio
import base64
import io
import zipfile

import pytest
from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Inches, Pt

from services import brand_pptx_import_service
from services.brand_pptx_import_service import import_brand_from_pptx
from utils.brand_pptx_import import (
    MAX_XML_PART_BYTES,
    PptxImportError,
    extract_pptx_brand,
    rank_logo_candidates,
)
from utils.llm_calls.suggest_brand_guidelines import normalize_brand_guidelines

A = "http://schemas.openxmlformats.org/drawingml/2006/main"
P = "http://schemas.openxmlformats.org/presentationml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL = "http://schemas.openxmlformats.org/package/2006/relationships"
T = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def _png(color=(0, 87, 184), size=(120, 40)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="PNG")
    return buffer.getvalue()


def _rels(entries) -> str:
    items = "".join(
        f'<Relationship Id="{rid}" Type="{T}/{kind}" Target="{target}"/>' for rid, kind, target in entries
    )
    return f'<?xml version="1.0"?><Relationships xmlns="{REL}">{items}</Relationships>'


def _theme(accent1="0057B8", accent2="F2A900", major="Montserrat", minor="Lora", name="Acme") -> str:
    accents = "".join(
        f'<a:accent{i}><a:srgbClr val="{color}"/></a:accent{i}>'
        for i, color in enumerate([accent1, accent2, "2E8B57", "8E44AD", "C0392B", "16A085"], start=1)
    )
    return (
        f'<?xml version="1.0"?><a:theme xmlns:a="{A}" name="{name}"><a:themeElements>'
        f'<a:clrScheme name="{name}">'
        '<a:dk1><a:sysClr val="windowText" lastClr="1F1D2A"/></a:dk1>'
        '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>'
        '<a:dk2><a:srgbClr val="0B2545"/></a:dk2><a:lt2><a:srgbClr val="EEF2F7"/></a:lt2>'
        f"{accents}"
        '<a:hlink><a:srgbClr val="0057B8"/></a:hlink><a:folHlink><a:srgbClr val="8E44AD"/></a:folHlink>'
        "</a:clrScheme>"
        f'<a:fontScheme name="{name}"><a:majorFont><a:latin typeface="{major}"/></a:majorFont>'
        f'<a:minorFont><a:latin typeface="{minor}"/></a:minorFont></a:fontScheme>'
        "</a:themeElements></a:theme>"
    )


def _pic(rid: str, cx: int, cy: int) -> str:
    return (
        f'<p:pic><p:nvPicPr><p:cNvPr id="9" name="Logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>'
        f'<p:blipFill><a:blip r:embed="{rid}"/></p:blipFill>'
        f'<p:spPr><a:xfrm><a:off x="100" y="100"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm></p:spPr></p:pic>'
    )


def _shape_text(text: str, color: str = "") -> str:
    fill = f'<a:solidFill><a:srgbClr val="{color}"/></a:solidFill>' if color else ""
    return (
        f'<p:sp><p:spPr>{fill}</p:spPr><p:txBody><a:bodyPr/>'
        f"<a:p><a:r><a:t>{text}</a:t></a:r></a:p></p:txBody></p:sp>"
    )


def _tree(body: str, root: str = "sld", extra: str = "") -> str:
    return (
        f'<?xml version="1.0"?><p:{root} xmlns:a="{A}" xmlns:p="{P}" xmlns:r="{R}">'
        f"<p:cSld>{extra}<p:spTree>{body}</p:spTree></p:cSld></p:{root}>"
    )


SLIDE_W, SLIDE_H = 12192000, 6858000


def build_pptx(
    *,
    theme: str | None = None,
    master_logo: bytes | None = None,
    big_master_photo: bool = False,
    slides: list[str] | None = None,
    company: str | None = "Acme Consultoria",
    master_bg: str | None = None,
    dark_map: bool = False,
    parts: dict[str, bytes] | None = None,
) -> bytes:
    slides = slides if slides is not None else [
        _shape_text("Transformamos dados em decisões", "0057B8"),
        _shape_text("Nossos clientes crescem 3x mais rápido", "0057B8"),
    ]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as package:
        package.writestr("[Content_Types].xml", "<Types/>")
        slide_ids = "".join(f'<p:sldId id="{256 + i}" r:id="rIdS{i}"/>' for i in range(len(slides)))
        package.writestr(
            "ppt/presentation.xml",
            f'<?xml version="1.0"?><p:presentation xmlns:a="{A}" xmlns:p="{P}" xmlns:r="{R}">'
            '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdM"/></p:sldMasterIdLst>'
            f"<p:sldIdLst>{slide_ids}</p:sldIdLst>"
            f'<p:sldSz cx="{SLIDE_W}" cy="{SLIDE_H}"/></p:presentation>',
        )
        package.writestr(
            "ppt/_rels/presentation.xml.rels",
            _rels(
                [("rIdM", "slideMaster", "slideMasters/slideMaster1.xml")]
                + [(f"rIdS{i}", "slide", f"slides/slide{i + 1}.xml") for i in range(len(slides))]
            ),
        )
        master_body = ""
        master_rels = [("rIdT", "theme", "../theme/theme1.xml"), ("rIdL", "slideLayout", "../slideLayouts/slideLayout1.xml")]
        if big_master_photo:
            package.writestr("ppt/media/photo.png", _png((200, 200, 200), (400, 300)))
            master_rels.append(("rIdP", "image", "../media/photo.png"))
            master_body += _pic("rIdP", SLIDE_W, SLIDE_H)
        if master_logo:
            package.writestr("ppt/media/logo.png", master_logo)
            master_rels.append(("rIdG", "image", "../media/logo.png"))
            master_body += _pic("rIdG", 1600000, 500000)
        bg = (
            f'<p:bg><p:bgPr><a:solidFill><a:srgbClr val="{master_bg}"/></a:solidFill></p:bgPr></p:bg>'
            if master_bg
            else ""
        )
        clr_map = (
            '<p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2"/>' if dark_map else '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"/>'
        )
        master_xml = _tree(master_body, "sldMaster", bg).replace("</p:cSld>", f"</p:cSld>{clr_map}")
        package.writestr("ppt/slideMasters/slideMaster1.xml", master_xml)
        package.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", _rels(master_rels))
        package.writestr("ppt/theme/theme1.xml", theme or _theme())
        if "ppt/slideLayouts/slideLayout1.xml" not in (parts or {}):
            package.writestr("ppt/slideLayouts/slideLayout1.xml", _tree("", "sldLayout"))
        for index, body in enumerate(slides, start=1):
            package.writestr(f"ppt/slides/slide{index}.xml", _tree(body))
            package.writestr(
                f"ppt/slides/_rels/slide{index}.xml.rels",
                _rels([("rIdL", "slideLayout", "../slideLayouts/slideLayout1.xml")]),
            )
        if company is not None:
            package.writestr(
                "docProps/app.xml",
                '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/'
                f'officeDocument/2006/extended-properties"><Company>{company}</Company></Properties>',
            )
        for name, data in (parts or {}).items():
            package.writestr(name, data)
    return buffer.getvalue()


# --- cores, fontes, nome ------------------------------------------------------


def test_brand_theme_gives_colors_fonts_and_company_name():
    data = extract_pptx_brand(build_pptx())
    assert data.name == "Acme Consultoria"
    assert data.theme_name == "Acme"
    assert data.colors["primary"] == "#0057B8"
    assert data.colors["background"] == "#FFFFFF"
    assert data.colors["text"] == "#1F1D2A"
    # Paleta de gráficos: primária primeiro, depois os acentos do tema.
    assert data.colors["graph"][:3] == ["#0057B8", "#F2A900", "#2E8B57"]
    assert data.heading_font["name"] == "Montserrat"
    assert data.body_font["name"] == "Lora"
    assert data.unmatched_fonts == []
    assert data.slides_read == 2


def test_most_used_color_beats_the_theme_accent():
    # A marca é o laranja aplicado à mão em todos os slides, não o accent1 do tema.
    slides = [_shape_text(f"Slide {i}", "E4572E") for i in range(4)]
    data = extract_pptx_brand(build_pptx(slides=slides))
    assert data.colors["primary"] == "#E4572E"
    assert "#0057B8" in data.colors["graph"]


def test_default_office_theme_is_not_taken_as_brand():
    theme = _theme(accent1="4472C4", accent2="ED7D31", major="Calibri Light", minor="Calibri", name="Office Theme")
    slides = [_shape_text("Olá", "")]
    data = extract_pptx_brand(build_pptx(theme=theme, slides=slides, company=None))
    assert "primary" not in data.colors
    assert "graph" not in data.colors
    assert data.heading_font is None and data.body_font is None
    assert data.name is None


def test_default_theme_falls_back_to_fonts_applied_in_the_text():
    theme = _theme(accent1="4472C4", major="Calibri Light", minor="Calibri", name="Office Theme")
    run = '<a:r><a:rPr><a:latin typeface="Poppins"/></a:rPr><a:t>Texto</a:t></a:r>'
    slide = f'<p:sp><p:txBody><a:bodyPr/><a:p>{run}{run}</a:p></p:txBody></p:sp>'
    data = extract_pptx_brand(build_pptx(theme=theme, slides=[slide]))
    assert data.body_font["name"] == "Poppins"


def test_fonts_outside_the_catalog_are_listed():
    data = extract_pptx_brand(build_pptx(theme=_theme(major="Acme Sans Proprietária", minor="Lora")))
    assert data.heading_font is None
    assert data.body_font["name"] == "Lora"
    assert data.unmatched_fonts == ["Acme Sans Proprietária"]


def test_dark_master_maps_background_and_text():
    data = extract_pptx_brand(build_pptx(dark_map=True))
    assert data.colors["background"] == "#1F1D2A"
    assert data.colors["text"] == "#FFFFFF"
    data = extract_pptx_brand(build_pptx(master_bg="0B2545"))
    assert data.colors["background"] == "#0B2545"


def test_python_pptx_deck_with_hardcoded_brand_color():
    prs = Presentation()
    for title in ("Plano 2027", "Resultados"):
        slide = prs.slides.add_slide(prs.slide_layouts[5])
        slide.shapes.title.text = title
        box = slide.shapes.add_shape(1, Inches(1), Inches(2), Inches(3), Inches(1))
        box.fill.solid()
        box.fill.fore_color.rgb = RGBColor(0x7B, 0x2C, 0xBF)
        box.text_frame.text = "Destaque"
        box.text_frame.paragraphs[0].runs[0].font.size = Pt(20)
    buffer = io.BytesIO()
    prs.save(buffer)
    data = extract_pptx_brand(buffer.getvalue())
    assert data.colors["primary"] == "#7B2CBF"
    assert data.slides_read == 2
    assert "Plano 2027" in data.text


# --- logo ---------------------------------------------------------------------


def test_small_master_image_is_the_logo_and_full_slide_photo_is_not():
    logo = _png()
    data = extract_pptx_brand(build_pptx(master_logo=logo, big_master_photo=True))
    assert [path for path, _ in data.logo_candidates] == ["ppt/media/logo.png"]
    assert data.logo_candidates[0][1] == logo


def test_logo_ranking_prefers_master_then_repetition():
    ranked = rank_logo_candidates(
        ["m.png"], [["l.png"], ["l.png"]], [["s.png"], ["s.png"], ["s.png"], ["once.png"]]
    )
    assert ranked[0] == "m.png"
    assert "once.png" not in ranked  # aparece em um slide só: foto, não logo
    assert set(ranked) == {"m.png", "l.png", "s.png"}


# --- texto --------------------------------------------------------------------


def test_slide_text_is_collected_in_order_and_capped():
    data = extract_pptx_brand(build_pptx())
    assert data.text.index("Transformamos") < data.text.index("Nossos clientes")
    many = [_shape_text("palavra " * 400) for _ in range(30)]
    assert len(extract_pptx_brand(build_pptx(slides=many)).text) <= 12_000


# --- arquivo inválido ou hostil -----------------------------------------------


def test_rejects_non_pptx_files():
    with pytest.raises(PptxImportError):
        extract_pptx_brand(b"isto nao e um zip")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as package:
        package.writestr("word/document.xml", "<w/>")
    with pytest.raises(PptxImportError, match="PowerPoint"):
        extract_pptx_brand(buffer.getvalue())


def test_entities_and_oversized_parts_are_ignored():
    evil_theme = (
        '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]>'
        f'<a:theme xmlns:a="{A}"><a:themeElements><a:clrScheme name="&x;"/></a:themeElements></a:theme>'
    )
    data = extract_pptx_brand(build_pptx(theme=evil_theme))
    assert data.theme_name is None  # o tema com DTD não foi lido
    # Parte gigante (zip bomb) é pulada sem descompactar.
    huge = b"<a/>" + b" " * (MAX_XML_PART_BYTES + 10)
    data = extract_pptx_brand(build_pptx(parts={"ppt/slideLayouts/slideLayout1.xml": huge}))
    assert data.colors["primary"] == "#0057B8"


# --- serviço (IA) ---------------------------------------------------------------

LONG_SLIDES = [_shape_text("Ajudamos pequenas empresas a vender mais com dados simples. " * 3, "0057B8") for _ in range(3)]


def test_service_combines_file_data_logo_and_ai_suggestion():
    received = []

    async def fake_ai(text):
        received.append(text)
        return {"name": "Outro Nome", "voice": "Fale de forma direta.", "guidelines": {"audience": "Pequenas empresas"}}

    result = asyncio.run(
        import_brand_from_pptx(build_pptx(slides=LONG_SLIDES, master_logo=_png()), "/tmp/x/Acme.pptx", ai=fake_ai)
    )
    assert result["source_name"] == "Acme.pptx"
    assert result["name"] == "Acme Consultoria"  # o nome do arquivo vence o da IA
    assert result["voice"] == "Fale de forma direta."
    assert result["guidelines"] == {"audience": "Pequenas empresas"}
    assert result["ai_used"] is True
    assert result["logo"]["format"] == "png"
    assert result["logo"]["source_url"] == "logo.png"
    assert base64.b64decode(result["logo"]["data_base64"]) == _png()
    assert "pequenas empresas" in received[0]


def test_service_uses_ai_name_when_file_has_none():
    async def fake_ai(_text):
        return {"name": "Acme", "voice": None, "guidelines": None}

    result = asyncio.run(import_brand_from_pptx(build_pptx(slides=LONG_SLIDES, company=None), "a.pptx", ai=fake_ai))
    assert result["name"] == "Acme"


def test_service_keeps_going_when_ai_fails_or_text_is_short(monkeypatch):
    async def broken(_text):
        raise RuntimeError("sem chave")

    result = asyncio.run(import_brand_from_pptx(build_pptx(slides=LONG_SLIDES), "a.pptx", ai=broken))
    assert result["ai_used"] is False and result["voice"] is None
    assert result["colors"]["primary"] == "#0057B8"

    calls = []

    async def counting(text):
        calls.append(text)
        return {}

    asyncio.run(import_brand_from_pptx(build_pptx(), "a.pptx", ai=counting))
    assert calls == []  # pouco texto: nem chama a IA

    async def slow(_text):
        await asyncio.sleep(5)

    monkeypatch.setattr(brand_pptx_import_service, "AI_TIMEOUT_SECONDS", 0.05)
    result = asyncio.run(import_brand_from_pptx(build_pptx(slides=LONG_SLIDES), "a.pptx", ai=slow))
    assert result["ai_used"] is False


def test_ai_answer_is_trimmed_and_empty_fields_dropped():
    normalized = normalize_brand_guidelines(
        {
            "name": "  Acme  ",
            "voice": "Direto.   Sem jargão.",
            "company": "",
            "tagline": "x" * 500,
            "audience": None,
            "preferred_terms": ["Método Acme", "método acme", " ", "Dados simples"],
        }
    )
    assert normalized["name"] == "Acme"
    assert normalized["voice"] == "Direto. Sem jargão."
    assert normalized["guidelines"]["preferred_terms"] == ["Método Acme", "Dados simples"]
    assert len(normalized["guidelines"]["tagline"]) == 160
    assert "company" not in normalized["guidelines"] and "audience" not in normalized["guidelines"]
    assert normalize_brand_guidelines({})["guidelines"] is None
