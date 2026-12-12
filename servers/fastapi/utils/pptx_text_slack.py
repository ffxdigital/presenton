"""Folga nas caixas de texto do PPTX exportado.

O export mede o texto com a fonte do navegador. No PowerPoint, com outra fonte ou outro
motor de quebra, a mesma linha pode ficar um pouco mais larga e quebrar, ou encostar no
cartão ao lado. Aqui as caixas de título e de rótulo ganham largura extra e os rótulos de
uma linha passam a `wrap="none"`.

Regras (só caixas de texto simples, para não deformar cartões e formas):
- caixa sem preenchimento nem contorno, geometria retangular, sem rotação, com `wrap="square"`;
- título = fonte de 24 pt ou mais; rótulo = uma linha só (um parágrafo, sem `<a:br>`, altura
  que cabe uma linha) e abaixo de 24 pt;
- título e rótulo ganham `SLACK` (9%) de largura, para o lado de onde o texto cresce
  (centralizado: dois lados; à direita: esquerda; senão: direita), sem sair do slide;
- rótulo ganha `wrap="none"`.

O espaçamento entre letras (`spc`) já sai do export a partir do CSS; esta etapa não o toca.
Corpo de texto com várias linhas não é alterado. Não é idempotente: roda uma vez por export.
"""
from __future__ import annotations

import io
import re
import zipfile
from typing import Any

from lxml import etree

NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
_NS = {"a": NS_A, "p": NS_P}
SLACK = 0.09
TITLE_MIN_SIZE = 2400  # centésimos de ponto
DEFAULT_SIZE = 1800
LINE_FACTOR = 1.2
_SLIDE = re.compile(r"^ppt/slides/slide\d+\.xml$")
_FILLS = ("solidFill", "gradFill", "blipFill", "pattFill", "grpFill")


def _int(value: str | None, default: int) -> int:
    try:
        return int(value) if value is not None else default
    except ValueError:
        return default


def _is_plain_textbox(sp: etree._Element) -> bool:
    sp_pr = sp.find("p:spPr", _NS)
    if sp_pr is None:
        return False
    xfrm = sp_pr.find("a:xfrm", _NS)
    if xfrm is None or xfrm.get("rot") not in (None, "0"):
        return False
    if xfrm.get("flipH") == "1" or xfrm.get("flipV") == "1":
        return False
    geom = sp_pr.find("a:prstGeom", _NS)
    if geom is not None and geom.get("prst") != "rect":
        return False
    if sp_pr.find("a:custGeom", _NS) is not None:
        return False
    if any(sp_pr.find(f"a:{name}", _NS) is not None for name in _FILLS):
        return False
    line = sp_pr.find("a:ln", _NS)
    if line is not None and line.find("a:noFill", _NS) is None and len(line) > 0:
        return False
    return True


def _classify(sp: etree._Element) -> str | None:
    """'title', 'label' ou None (caixa que não se mexe)."""
    body = sp.find("p:txBody", _NS)
    if body is None:
        return None
    body_pr = body.find("a:bodyPr", _NS)
    if body_pr is None or body_pr.get("wrap", "square") != "square":
        return None
    paragraphs = body.findall("a:p", _NS)
    texts = [t.text or "" for t in body.iter(f"{{{NS_A}}}t")]
    if not paragraphs or not "".join(texts).strip():
        return None
    sizes = [_int(r.get("sz"), DEFAULT_SIZE) for r in body.iter(f"{{{NS_A}}}rPr")]
    size = max(sizes) if sizes else DEFAULT_SIZE
    if size >= TITLE_MIN_SIZE:
        return "title"
    if len(paragraphs) != 1 or body.find(".//a:br", _NS) is not None:
        return None
    ext = sp.find("p:spPr/a:xfrm/a:ext", _NS)
    height = _int(ext.get("cy") if ext is not None else None, 0)
    insets = _int(body_pr.get("tIns"), 45720) + _int(body_pr.get("bIns"), 45720)
    line_height = size / 100 * 12700 * LINE_FACTOR
    if height <= 0 or height - insets > line_height * 1.5:
        return None
    return "label"


def _widen(sp: etree._Element, slide_width: int) -> bool:
    xfrm = sp.find("p:spPr/a:xfrm", _NS)
    off, ext = xfrm.find("a:off", _NS), xfrm.find("a:ext", _NS)
    if off is None or ext is None:
        return False
    x, width = _int(off.get("x"), 0), _int(ext.get("cx"), 0)
    if width <= 0:
        return False
    extra = round(width * SLACK)
    align = sp.find("p:txBody/a:p/a:pPr", _NS)
    align = align.get("algn") if align is not None else None
    if align == "ctr":
        new_x, new_width = x - extra // 2, width + extra
    elif align == "r":
        new_x, new_width = x - extra, width + extra
    else:
        new_x, new_width = x, width + extra
    if slide_width > 0:
        new_x = max(0, new_x)
        new_width = min(new_width, slide_width - new_x)
    if new_width <= width and new_x == x:
        return False
    off.set("x", str(new_x))
    ext.set("cx", str(new_width))
    return True


def apply_text_slack(pptx_bytes: bytes) -> tuple[bytes, dict[str, Any]]:
    """Devolve (pptx, resumo). Sem nada a mudar, devolve os bytes originais."""
    summary: dict[str, Any] = {"applied": False, "widened": 0, "nowrap": 0}
    source = zipfile.ZipFile(io.BytesIO(pptx_bytes))
    infos = {info.filename: info for info in source.infolist()}
    entries = {name: source.read(name) for name in infos}
    slide_width = 0
    presentation = entries.get("ppt/presentation.xml")
    if presentation:
        size = etree.fromstring(presentation).find("p:sldSz", _NS)
        slide_width = _int(size.get("cx") if size is not None else None, 0)

    changed = False
    for name in sorted(entries):
        if not _SLIDE.match(name):
            continue
        parser = etree.XMLParser(resolve_entities=False, no_network=True)
        root = etree.fromstring(entries[name], parser)
        touched = False
        for sp in root.iter(f"{{{NS_P}}}sp"):
            if not _is_plain_textbox(sp):
                continue
            kind = _classify(sp)
            if kind is None:
                continue
            if _widen(sp, slide_width):
                summary["widened"] += 1
                touched = True
            if kind == "label":
                sp.find("p:txBody/a:bodyPr", _NS).set("wrap", "none")
                summary["nowrap"] += 1
                touched = True
        if touched:
            entries[name] = etree.tostring(
                root, xml_declaration=True, encoding="UTF-8", standalone=True
            )
            changed = True
    if not changed:
        return pptx_bytes, summary

    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as target:
        for name in infos:
            target.writestr(name, entries[name], compress_type=infos[name].compress_type)
    summary["applied"] = True
    return output.getvalue(), summary
