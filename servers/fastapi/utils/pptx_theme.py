"""Escreve a identidade do Kit de Marca no tema do PPTX exportado.

O export deixa o tema padrão do Office (`Office Theme`, Calibri, accent1 4472C4): as cores
dos slides são `srgbClr` fixas e a marca não existe no arquivo. Aqui `ppt/theme/theme1.xml`
passa a carregar a paleta e as fontes do kit, para que Design > Variantes > Cores e Fontes
mostrem a marca no PowerPoint. As cores dos slides não mudam (continuam fixas).

Mapeamento: dk1/lt1 = a mais escura e a mais clara entre texto e fundo; dk2 = primária;
lt2 = cartão; accent1 = primária; accent2..6 = séries 1..5 do gráfico; hlink = primária.
Fundo escuro inverte o `clrMap` do master (bg1=dk1, tx1=lt1), para o PowerPoint continuar
tratando o fundo como fundo.

Só age em tema com `source == "brand_kit"`; qualquer outro devolve os bytes originais.
"""
from __future__ import annotations

import io
import re
import zipfile
from typing import Any

from lxml import etree

NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
THEME_PART = "ppt/theme/theme1.xml"
MASTER_PART = "ppt/slideMasters/slideMaster1.xml"
_HEX = re.compile(r"^#?([0-9A-Fa-f]{6})$")
_FONT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _\-.]{0,63}$")


def _hex(value: Any) -> str | None:
    match = _HEX.match(value.strip()) if isinstance(value, str) else None
    return match.group(1).upper() if match else None


def _luminance(color: str) -> float:
    def channel(index: int) -> float:
        c = int(color[index:index + 2], 16) / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)


def _font(value: Any) -> str | None:
    name = value.get("name") if isinstance(value, dict) else None
    return name.strip() if isinstance(name, str) and _FONT.match(name.strip()) else None


def brand_palette(theme: Any) -> dict[str, Any] | None:
    """Extrai do `presentation.theme` o que vai para o tema do PPTX; None sem kit válido."""
    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return None
    colors = (theme.get("data") or {}).get("colors") or {}
    primary, background = _hex(colors.get("primary")), _hex(colors.get("background"))
    text, card = _hex(colors.get("background_text")), _hex(colors.get("card"))
    if not (primary and background and text and card):
        return None
    charts = [_hex(colors.get(f"graph_{index}")) for index in range(1, 6)]
    fonts = theme.get("slide_fonts") or {}
    heading = _font(fonts.get("heading")) or _font(((theme.get("data") or {}).get("fonts") or {}).get("textFont"))
    body = _font(fonts.get("body")) or _font(((theme.get("data") or {}).get("fonts") or {}).get("textFont"))
    name = theme.get("brand_name") if isinstance(theme.get("brand_name"), str) else ""
    return {
        "name": re.sub(r"[\x00-\x1f<>&\"']", "", name).strip()[:64] or "Kit de Marca",
        "primary": primary, "background": background, "text": text, "card": card,
        "charts": charts, "heading": heading, "body": body,
    }


def _srgb(parent: etree._Element, tag: str, value: str) -> None:
    holder = parent.find(f"{{{NS_A}}}{tag}")
    if holder is None:
        holder = etree.SubElement(parent, f"{{{NS_A}}}{tag}")
    for child in list(holder):
        holder.remove(child)
    etree.SubElement(holder, f"{{{NS_A}}}srgbClr", val=value)


def apply_brand_theme(pptx_bytes: bytes, theme: Any) -> tuple[bytes, dict[str, Any]]:
    """Devolve (novo_pptx, resumo). Sem kit ou sem `theme1.xml`, devolve os bytes originais."""
    palette = brand_palette(theme)
    if palette is None:
        return pptx_bytes, {"applied": False, "reason": "no-brand-theme"}
    source = zipfile.ZipFile(io.BytesIO(pptx_bytes))
    names = source.namelist()
    if THEME_PART not in names:
        return pptx_bytes, {"applied": False, "reason": "no-theme-part"}
    entries = {name: source.read(name) for name in names}
    infos = {name: source.getinfo(name) for name in names}

    root = etree.fromstring(entries[THEME_PART])
    scheme = root.find(f".//{{{NS_A}}}clrScheme")
    if scheme is None:
        return pptx_bytes, {"applied": False, "reason": "no-color-scheme"}
    text, background = palette["text"], palette["background"]
    dark_background = _luminance(background) < _luminance(text)
    darkest, lightest = (background, text) if dark_background else (text, background)
    root.set("name", palette["name"])
    scheme.set("name", palette["name"])
    _srgb(scheme, "dk1", darkest)
    _srgb(scheme, "lt1", lightest)
    _srgb(scheme, "dk2", palette["primary"])
    _srgb(scheme, "lt2", palette["card"])
    _srgb(scheme, "accent1", palette["primary"])
    # Série ausente mantém a cor que o tema já tinha naquela posição.
    for position, color in enumerate(palette["charts"], start=2):
        if color:
            _srgb(scheme, f"accent{position}", color)
    _srgb(scheme, "hlink", palette["primary"])
    _srgb(scheme, "folHlink", palette["primary"])

    fonts = root.find(f".//{{{NS_A}}}fontScheme")
    if fonts is not None:
        fonts.set("name", palette["name"])
        for tag, family in (("majorFont", palette["heading"]), ("minorFont", palette["body"])):
            latin = fonts.find(f"{{{NS_A}}}{tag}/{{{NS_A}}}latin")
            if family and latin is not None:
                latin.set("typeface", family)
                latin.attrib.pop("panose", None)
    entries[THEME_PART] = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)

    if dark_background and MASTER_PART in entries:
        master = etree.fromstring(entries[MASTER_PART])
        clr_map = master.find(f"{{{NS_P}}}clrMap")
        if clr_map is not None:
            clr_map.set("bg1", "dk1")
            clr_map.set("tx1", "lt1")
            clr_map.set("bg2", "dk2")
            clr_map.set("tx2", "lt2")
            entries[MASTER_PART] = etree.tostring(master, xml_declaration=True, encoding="UTF-8", standalone=True)

    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as target:
        for name in names:
            target.writestr(name, entries[name], compress_type=infos[name].compress_type)
    return output.getvalue(), {
        "applied": True, "name": palette["name"], "dark_background": dark_background,
        "heading": palette["heading"], "body": palette["body"],
    }
