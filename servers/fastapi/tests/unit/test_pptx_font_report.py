import asyncio
import io
import zipfile

import pytest
from pptx import Presentation
from pptx.util import Pt

from api.v1.ppt.endpoints import export_postprocess as endpoint
from utils.pptx_font_report import font_report


def _deck(*fonts: str, embedded: tuple[str, ...] = ()) -> bytes:
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for index, font in enumerate(fonts):
        box = slide.shapes.add_textbox(0, index * 500000, 3000000, 400000)
        run = box.text_frame.paragraphs[0].add_run()
        run.text = "texto"
        run.font.size = Pt(14)
        run.font.name = font
    out = io.BytesIO()
    prs.save(out)
    data = out.getvalue()
    if not embedded:
        return data
    source = zipfile.ZipFile(io.BytesIO(data))
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w") as target:
        for name in source.namelist():
            content = source.read(name)
            if name == "ppt/presentation.xml":
                lst = "<p:embeddedFontLst>" + "".join(
                    f'<p:embeddedFont><p:font typeface="{f}"/></p:embeddedFont>' for f in embedded
                ) + "</p:embeddedFontLst>"
                content = content.decode().replace("<p:defaultTextStyle>", lst + "<p:defaultTextStyle>").encode()
            target.writestr(name, content)
    return result.getvalue()


def test_fonte_do_catalogo_sem_embutir_pede_instalacao_com_link_do_google_fonts():
    report = font_report(_deck("Inter"))
    assert report == [
        {"family": "Inter", "embedded": False, "install_url": "https://fonts.google.com/specimen/Inter"}
    ]


def test_fonte_embutida_nao_conta_como_faltando():
    report = font_report(_deck("Playfair Display", embedded=("Playfair Display",)))
    assert report[0]["embedded"] is True


def test_fonte_de_sistema_nao_entra_no_relatorio():
    assert font_report(_deck("Arial", "Calibri", "Times New Roman")) == []


def test_fonte_fora_do_catalogo_vem_sem_link():
    report = font_report(_deck("Minha Fonte Interna"))
    assert report == [{"family": "Minha Fonte Interna", "embedded": False, "install_url": None}]


def test_endpoint_devolve_so_as_faltantes_em_missing(tmp_path, monkeypatch):
    app_data = tmp_path / "app_data"
    (app_data / "exports").mkdir(parents=True)
    monkeypatch.setattr(endpoint, "get_app_data_directory_env", lambda: str(app_data))
    path = app_data / "exports" / "deck.pptx"
    path.write_bytes(_deck("Inter", "Manrope", embedded=("Manrope",)))
    response = asyncio.run(endpoint.pptx_fonts(endpoint.PptxFontsRequest(path=str(path))))
    assert [f["family"] for f in response.fonts] == ["Inter", "Manrope"]
    assert [f["family"] for f in response.missing] == ["Inter"]


def test_endpoint_recusa_arquivo_fora_de_exports(tmp_path, monkeypatch):
    from fastapi import HTTPException

    app_data = tmp_path / "app_data"
    (app_data / "exports").mkdir(parents=True)
    monkeypatch.setattr(endpoint, "get_app_data_directory_env", lambda: str(app_data))
    outside = tmp_path / "fora.pptx"
    outside.write_bytes(_deck("Inter"))
    with pytest.raises(HTTPException) as error:
        asyncio.run(endpoint.pptx_fonts(endpoint.PptxFontsRequest(path=str(outside))))
    assert error.value.status_code == 400
