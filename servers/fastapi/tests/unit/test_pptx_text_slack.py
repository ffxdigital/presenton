import io
import re
import zipfile

from pptx import Presentation
from pptx.util import Emu, Pt

from utils.pptx_text_slack import apply_text_slack

SLIDE_W = 12192000


def _build(builder) -> bytes:
    prs = Presentation()
    prs.slide_width = Emu(SLIDE_W)
    prs.slide_height = Emu(6858000)
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    builder(slide)
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def _box(slide, x, y, w, h, text, size, align=None, fill=None):
    shape = slide.shapes.add_textbox(Emu(x), Emu(y), Emu(w), Emu(h))
    frame = shape.text_frame
    frame.word_wrap = True
    paragraph = frame.paragraphs[0]
    run = paragraph.add_run()
    run.text = text
    run.font.size = Pt(size)
    if align:
        paragraph.alignment = align
    if fill:
        shape.fill.solid()
    return shape


def _shapes(data: bytes):
    prs = Presentation(io.BytesIO(data))
    return list(prs.slides[0].shapes)


def test_titulo_ganha_largura_sem_virar_wrap_none():
    data = _build(lambda s: _box(s, 1000000, 1000000, 4000000, 900000, "Título grande", 40))
    out, summary = apply_text_slack(data)
    shape = _shapes(out)[0]
    assert summary["applied"] and summary["widened"] == 1 and summary["nowrap"] == 0
    assert shape.width == 4000000 + round(4000000 * 0.09)
    assert shape.left == 1000000
    assert shape.text_frame._txBody.bodyPr.get("wrap") == "square"


def test_rotulo_de_uma_linha_ganha_largura_e_wrap_none():
    data = _build(lambda s: _box(s, 1000000, 1000000, 2000000, 260000, "CREME E CORAL", 11))
    out, summary = apply_text_slack(data)
    shape = _shapes(out)[0]
    assert summary["nowrap"] == 1
    assert shape.width == 2000000 + round(2000000 * 0.09)
    assert shape.text_frame._txBody.bodyPr.get("wrap") == "none"


def test_centralizado_cresce_dos_dois_lados_e_a_direita_cresce_para_a_esquerda():
    from pptx.enum.text import PP_ALIGN

    def build(s):
        _box(s, 2000000, 1000000, 2000000, 260000, "centro", 11, PP_ALIGN.CENTER)
        _box(s, 6000000, 2000000, 2000000, 260000, "direita", 11, PP_ALIGN.RIGHT)

    shapes = _shapes(apply_text_slack(_build(build))[0])
    extra = round(2000000 * 0.09)
    assert (shapes[0].left, shapes[0].width) == (2000000 - extra // 2, 2000000 + extra)
    assert (shapes[1].left, shapes[1].width) == (6000000 - extra, 2000000 + extra)


def test_nao_sai_do_slide():
    data = _build(lambda s: _box(s, SLIDE_W - 2000000, 1000000, 2000000, 260000, "no canto", 11))
    shape = _shapes(apply_text_slack(data)[0])[0]
    assert shape.left + shape.width <= SLIDE_W


def test_corpo_de_varias_linhas_nao_muda():
    def build(s):
        shape = _box(s, 1000000, 1000000, 3000000, 1200000, "texto " * 40, 12)
        assert shape

    data = _build(build)
    out, summary = apply_text_slack(data)
    assert not summary["applied"] and out is data


def test_caixa_com_preenchimento_nao_muda():
    data = _build(lambda s: _box(s, 1000000, 1000000, 2000000, 260000, "cartão", 11, fill=True))
    out, summary = apply_text_slack(data)
    assert not summary["applied"]
    assert _shapes(out)[0].width == 2000000


def test_nao_toca_nos_outros_arquivos_do_pacote():
    data = _build(lambda s: _box(s, 1000000, 1000000, 2000000, 260000, "rótulo", 11))
    out, _ = apply_text_slack(data)
    before, after = zipfile.ZipFile(io.BytesIO(data)), zipfile.ZipFile(io.BytesIO(out))
    assert before.namelist() == after.namelist()
    changed = [n for n in before.namelist() if before.read(n) != after.read(n)]
    assert changed == ["ppt/slides/slide1.xml"]
    assert not re.search(r"<!ENTITY", after.read("ppt/slides/slide1.xml").decode())


def test_sem_nada_a_mudar_devolve_os_bytes_originais():
    data = _build(lambda s: None)
    out, summary = apply_text_slack(data)
    assert out is data and not summary["applied"]


def _run_postprocess(tmp_path, monkeypatch, flag):
    import asyncio

    from services import export_task_service

    if flag is None:
        monkeypatch.delenv("PRESENTON_TEXT_SLACK", raising=False)
    else:
        monkeypatch.setenv("PRESENTON_TEXT_SLACK", flag)
    monkeypatch.delenv("PRESENTON_EMBED_FONTS", raising=False)
    path = tmp_path / "deck.pptx"
    path.write_bytes(_build(lambda s: _box(s, 1000000, 1000000, 2000000, 260000, "rótulo", 11)))
    service = object.__new__(export_task_service.ExportTaskService)
    asyncio.run(service.postprocess_pptx(str(path), None))
    return Presentation(str(path)).slides[0].shapes[0].width


def test_postprocess_so_aplica_a_folga_com_a_flag_ligada(tmp_path, monkeypatch):
    assert _run_postprocess(tmp_path, monkeypatch, None) == 2000000
    assert _run_postprocess(tmp_path, monkeypatch, "1") == 2000000 + round(2000000 * 0.09)
