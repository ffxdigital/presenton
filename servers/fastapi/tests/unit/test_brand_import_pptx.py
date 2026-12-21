import io
import zipfile

import pytest
from PIL import Image

from api.v1.ppt.endpoints import brand_kit as kit_endpoint
from services.brand_import_service import PptxImportError, import_brand_from_pptx

THEME = """<?xml version="1.0" encoding="UTF-8"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Acme">
<a:themeElements>
<a:clrScheme name="Acme">
<a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1>
<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="222222"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>
<a:accent1><a:srgbClr val="0057B8"/></a:accent1><a:accent2><a:srgbClr val="FF6A13"/></a:accent2>
<a:accent3><a:srgbClr val="2E7D32"/></a:accent3><a:accent4><a:srgbClr val="8E24AA"/></a:accent4>
<a:accent5><a:srgbClr val="00897B"/></a:accent5><a:accent6><a:srgbClr val="F9A825"/></a:accent6>
</a:clrScheme>
<a:fontScheme name="Acme">
<a:majorFont><a:latin typeface="Montserrat"/></a:majorFont>
<a:minorFont><a:latin typeface="Fonte Desconhecida XYZ"/></a:minorFont>
</a:fontScheme>
</a:themeElements></a:theme>"""

MASTER_RELS = """<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
</Relationships>"""

CORE = """<?xml version="1.0" encoding="UTF-8"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Acme Consultoria</dc:title></cp:coreProperties>"""


def _png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGBA", (200, 80), (0, 40, 120, 255)).save(buffer, "PNG")
    return buffer.getvalue()


def _pptx(*, logo: bool = True) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("ppt/presentation.xml", "<p:presentation xmlns:p='x'/>")
        archive.writestr("ppt/theme/theme1.xml", THEME)
        archive.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", MASTER_RELS)
        archive.writestr("docProps/core.xml", CORE)
        if logo:
            archive.writestr("ppt/media/image1.png", _png())
    return buffer.getvalue()


def test_extracts_palette_fonts_name_and_logo_from_the_theme():
    result = import_brand_from_pptx(_pptx(), "institucional.pptx")
    assert result["name"] == "Acme Consultoria"
    colors = result["colors"]
    assert {k: colors[k] for k in ("primary", "background", "text")} == {
        "primary": "#0057B8",
        "background": "#FFFFFF",
        "text": "#111111",
    }
    # Nenhum papel fica vazio: cartão, borda e 4 a 6 cores de gráficos.
    assert colors["card"] and colors["stroke"] and 4 <= len(result["graph"]) <= 6
    assert result["heading_font"]["name"] == "Montserrat"
    # Fonte do tema fora do catálogo: entra a mais parecida e a troca é informada.
    assert result["body_font"]["name"] and result["body_font"]["url"].startswith("/vendor/fonts/")
    assert result["font_substitutions"] == [
        {"detected": "Fonte Desconhecida XYZ", "used": result["body_font"]["name"]}
    ]
    assert result["unmatched_fonts"] == ["Fonte Desconhecida XYZ"]
    assert result["logo"]["format"] == "png" and result["logo"]["variant"] == "light"


def test_a_deck_without_images_has_no_logo_and_name_falls_back_to_the_file():
    buffer = io.BytesIO(_pptx(logo=False))
    with zipfile.ZipFile(buffer) as archive:
        entries = {n: archive.read(n) for n in archive.namelist() if n != "docProps/core.xml"}
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    result = import_brand_from_pptx(out.getvalue(), "pasta/Marca Nova.pptx")
    assert result["logo"] is None
    assert result["name"] == "Marca Nova"


@pytest.mark.parametrize("content", [b"isto nao e um zip", b""])
def test_rejects_files_that_are_not_pptx(content):
    with pytest.raises(PptxImportError):
        import_brand_from_pptx(content)


def test_rejects_a_zip_without_a_presentation():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("a.txt", "x")
    with pytest.raises(PptxImportError):
        import_brand_from_pptx(buffer.getvalue())


def test_entities_in_the_theme_are_not_expanded():
    evil = THEME.replace("<a:theme", '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a:theme', 1)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("ppt/presentation.xml", "<p/>")
        archive.writestr("ppt/theme/theme1.xml", evil.replace("Acme\">", "&x;\">", 1))
    result = import_brand_from_pptx(buffer.getvalue(), "x.pptx")
    assert "root:" not in str(result)


def test_endpoint_exists_for_pptx_import():
    paths = {route.path for route in kit_endpoint.BRAND_KIT_ROUTER.routes}
    assert any(path.endswith("/import-pptx") for path in paths)


# --- IA-1C, C1: tema padrão do Office, cores dos slides, destaques e logo da capa ---


def _custom_pptx(*, accent1: str, slide_xml: str | None = None, cover_logo: bool = False) -> bytes:
    theme = THEME.replace('<a:accent1><a:srgbClr val="0057B8"/></a:accent1>', f'<a:accent1><a:srgbClr val="{accent1}"/></a:accent1>')
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("ppt/presentation.xml", "<p:presentation xmlns:p='x'/>")
        archive.writestr("ppt/theme/theme1.xml", theme)
        archive.writestr(
            "ppt/slideMasters/_rels/slideMaster1.xml.rels",
            MASTER_RELS.replace('<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>', ""),
        )
        if slide_xml is not None:
            archive.writestr("ppt/slides/slide1.xml", slide_xml)
        if cover_logo:
            archive.writestr(
                "ppt/slides/_rels/slide1.xml.rels",
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/capa.png"/>'
                "</Relationships>",
            )
            archive.writestr("ppt/media/capa.png", _png())
    return buffer.getvalue()


def _slide(*colors: str) -> str:
    fills = "".join(f'<a:solidFill><a:srgbClr val="{c}"/></a:solidFill>' for c in colors)
    return f'<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="x">{fills}</p:sld>'


def test_theme_accents_are_returned_as_the_real_accent_list():
    result = import_brand_from_pptx(_pptx(), "marca.pptx")
    assert result["accents"][:2] == ["#FF6A13", "#2E7D32"]


@pytest.mark.parametrize("office_accent", ["4472C4", "5B9BD5", "156082"])
def test_office_default_theme_is_ignored_in_favor_of_the_colors_used_in_the_slides(office_accent):
    slides = _slide("D3423D", "D3423D", "D3423D", "FDBE4A", "FFFFFF", "000000", "808080")
    result = import_brand_from_pptx(_custom_pptx(accent1=office_accent, slide_xml=slides), "empresa.pptx")
    assert result["colors"]["primary"] == "#D3423D"
    assert result["accents"] == ["#FDBE4A"]
    # O tema do Office não vira cor da marca em nenhum papel.
    assert "#4472C4" not in result["graph"] and "#5B9BD5" not in result["graph"]


def test_office_default_theme_without_brand_colors_in_slides_leaves_the_colors_empty():
    result = import_brand_from_pptx(_custom_pptx(accent1="4472C4", slide_xml=_slide("FFFFFF", "000000")), "x.pptx")
    assert result["colors"] == {} and result["graph"] == [] and result["accents"] == []


def test_logo_falls_back_to_the_cover_slide_image():
    result = import_brand_from_pptx(_custom_pptx(accent1="0057B8", cover_logo=True), "capa.pptx")
    assert result["logo"] and result["logo"]["format"] == "png"
