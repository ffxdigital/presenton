"""Embute no PPTX exportado as fontes do catálogo local usadas nos slides.

O export só escreve o nome da fonte (`typeface="Poppins"`); quem abre o arquivo sem a
fonte instalada vê uma substituição. Aqui cada fonte usada que existe no catálogo
(`templates/assets/fonts.json`, famílias Google com licença OFL) vira um `.fntdata`
(EOT v2.1 sem compressão) em `ppt/fonts/`,
registrado em `<p:embeddedFontLst>`. Normal e negrito vão sempre; itálico e negrito itálico só
quando os slides os usam. Famílias variáveis ganham instâncias estáticas
(400 e 700) via fontTools, porque o PowerPoint não entende eixos variáveis.

Protótipo: nada aqui foi aberto no PowerPoint. O que não puder ser embutido (fonte
fora do catálogo, arquivo ausente, erro de conversão) fica como estava.
"""
from __future__ import annotations

import io
import re
import struct
import zipfile
from pathlib import Path
from typing import Any, Iterable

from fontTools.ttLib import TTFont
from lxml import etree

NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS_CT = "http://schemas.openxmlformats.org/package/2006/content-types"
NS_REL = "http://schemas.openxmlformats.org/package/2006/relationships"
REL_FONT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font"
FNTDATA_TYPE = "application/x-fontdata"
SLOTS = ("regular", "bold", "italic", "boldItalic")
ALWAYS_EMBEDDED = ("regular", "bold")

_RPR = re.compile(r"<a:rPr\b([^>]*?)(/>|>(.*?)</a:rPr>)", re.S)
_LATIN = re.compile(r'<a:latin\b[^>]*\btypeface="([^"]+)"')
_ATTR = lambda name: re.compile(rf'\b{name}="(1|true)"')  # noqa: E731


def used_variants(pptx_bytes: bytes) -> dict[str, set[str]]:
    """Fontes usadas nos slides e em quais estilos (regular/bold/italic/boldItalic)."""
    result: dict[str, set[str]] = {}
    with zipfile.ZipFile(io.BytesIO(pptx_bytes)) as package:
        for name in package.namelist():
            if not re.fullmatch(r"ppt/slides/slide\d+\.xml", name):
                continue
            xml = package.read(name).decode("utf-8", "replace")
            for match in _RPR.finditer(xml):
                latin = _LATIN.search(match.group(3) or "")
                if not latin or latin.group(1).startswith("+"):
                    continue
                bold = bool(_ATTR("b").search(match.group(1)))
                italic = bool(_ATTR("i").search(match.group(1)))
                slot = ("boldItalic" if italic else "bold") if bold else ("italic" if italic else "regular")
                result.setdefault(latin.group(1), set()).add(slot)
    return result


def _name(font: TTFont, name_id: int) -> str:
    record = font["name"].getName(name_id, 3, 1, 0x409) or font["name"].getName(name_id, 1, 0, 0)
    return str(record) if record else ""


def _utf16(text: str) -> bytes:
    return text.encode("utf-16le") + b"\x00\x00"


def ttf_to_eot(ttf_bytes: bytes) -> bytes:
    """Envolve um TTF em EOT v2.1 sem compressão (cabeçalho igual ao que o PowerPoint grava)."""
    font = TTFont(io.BytesIO(ttf_bytes))
    os2, head = font["OS/2"], font["head"]
    panose = os2.panose
    panose_bytes = bytes(
        getattr(panose, key)
        for key in ("bFamilyType", "bSerifStyle", "bWeight", "bProportion", "bContrast",
                    "bStrokeVariation", "bArmStyle", "bLetterForm", "bMidline", "bXHeight")
    )
    italic = 0xFF if (os2.fsSelection & 1) else 0
    family, style = _name(font, 1), _name(font, 2)
    version, full = _name(font, 5), _name(font, 4)

    body = bytearray()
    body += panose_bytes
    body += struct.pack("<BB", 1, italic)  # Charset DEFAULT_CHARSET, Italic
    body += struct.pack("<I", os2.usWeightClass)
    body += struct.pack("<HH", os2.fsType, 0x504C)
    body += struct.pack("<IIII", os2.ulUnicodeRange1, os2.ulUnicodeRange2, os2.ulUnicodeRange3, os2.ulUnicodeRange4)
    body += struct.pack("<II", getattr(os2, "ulCodePageRange1", 0), getattr(os2, "ulCodePageRange2", 0))
    body += struct.pack("<I", head.checkSumAdjustment)
    body += b"\x00" * 16  # Reserved1..4
    for text in (family, style, version, full):
        encoded = _utf16(text)
        body += b"\x00\x00" + struct.pack("<H", len(encoded)) + encoded
    body += b"\x00\x00" + struct.pack("<H", 0)  # RootString vazio
    # 2.1 (receita que a Ana testou no PowerPoint): termina no RootString, sem os campos da 2.2.
    fixed = struct.pack("<I", 0x00020001) + struct.pack("<I", 0)  # flags 0 = sem compressão
    total = 8 + len(fixed) + len(body) + len(ttf_bytes)
    return struct.pack("<II", total, len(ttf_bytes)) + fixed + bytes(body) + ttf_bytes


def parse_eot_header(data: bytes) -> dict[str, Any]:
    """Lê os campos principais de um EOT (usado nos testes e para conferir arquivos)."""
    total, data_size, version, flags = struct.unpack_from("<IIII", data, 0)
    offset = 16 + 10 + 2
    weight, = struct.unpack_from("<I", data, offset)
    offset += 4
    fs_type, magic = struct.unpack_from("<HH", data, offset)
    offset += 4 + 16 + 8 + 4 + 16
    names = []
    for _ in range(4):
        offset += 2
        size, = struct.unpack_from("<H", data, offset)
        offset += 2
        names.append(data[offset:offset + size].decode("utf-16le").rstrip("\x00"))
        offset += size
    return {"total": total, "font_data_size": data_size, "version": version, "flags": flags,
            "weight": weight, "fs_type": fs_type, "magic": magic, "names": names,
            "font_data": data[total - data_size:]}


def _instance(variable_bytes: bytes, weight: int) -> bytes:
    from fontTools.varLib import instancer

    font = TTFont(io.BytesIO(variable_bytes))
    limits: dict[str, float] = {"wght": weight}
    if "fvar" in font:
        for axis in font["fvar"].axes:
            if axis.axisTag != "wght":
                limits[axis.axisTag] = axis.defaultValue
    static = instancer.instantiateVariableFont(font, limits, inplace=False, updateFontNames=False)
    family = _name(font, 1) or "Font"
    style = "Bold" if weight >= 600 else "Regular"
    # Nomes coerentes com o slot: o PowerPoint casa pela família e pelo estilo.
    for name_id, text in ((2, style), (4, f"{family} {style}".replace(" Regular", "")), (17, style)):
        static["name"].setName(text, name_id, 3, 1, 0x409)
    static["OS/2"].usWeightClass = weight
    static["OS/2"].fsSelection = (static["OS/2"].fsSelection & ~0x61) | (0x20 if weight >= 600 else 0x40)
    static["head"].macStyle = (static["head"].macStyle & ~0x1) | (1 if weight >= 600 else 0)
    buffer = io.BytesIO()
    static.save(buffer)
    return buffer.getvalue()


def _family_files(catalog_url: str, public_dir: Path) -> dict[str, bytes]:
    """Bytes de TTF estático por slot (regular/bold/italic/boldItalic) para uma família."""
    source = public_dir / catalog_url.lstrip("/")
    folder = source.parent
    if not source.is_file():
        return {}
    stem = source.name
    files: dict[str, bytes] = {}
    if "[" in stem:  # família variável: instâncias estáticas 400 e 700
        base = stem.split("[")[0]
        axes = "[" + stem.split("[", 1)[1]
        upright = folder / f"{base}{axes}"
        italic = folder / f"{base}-Italic{axes}"
        for slot, path, weight in (("regular", upright, 400), ("bold", upright, 700),
                                   ("italic", italic, 400), ("boldItalic", italic, 700)):
            if path.is_file():
                files[slot] = _instance(path.read_bytes(), weight)
        return files
    prefix = stem.rsplit("-", 1)[0]
    for slot, suffix in (("regular", "Regular"), ("bold", "Bold"), ("italic", "Italic"), ("boldItalic", "BoldItalic")):
        path = folder / f"{prefix}-{suffix}.ttf"
        if path.is_file():
            files[slot] = path.read_bytes()
    if not files:
        files["regular"] = source.read_bytes()
    return files


def _cannot_embed(data: bytes) -> str | None:
    """Só TrueType cuja licença (OS/2 fsType) deixa incorporar."""
    font = TTFont(io.BytesIO(data))
    if "glyf" not in font:
        return "not-truetype"
    # 0x0002: licença restrita; 0x0200: só bitmap.
    if font["OS/2"].fsType & 0x0202:
        return "license-forbids-embedding"
    return None


def embed_fonts(
    pptx_bytes: bytes,
    catalog: dict[str, tuple[str, str]],
    public_dir: Path,
) -> tuple[bytes, dict[str, Any]]:
    """Devolve (novo_pptx, resumo). Sem nada a embutir, devolve os bytes originais.

    `catalog`: nome normalizado em minúsculas -> (família, url), como em
    `get_static_font_catalog()`.
    """
    used = used_variants(pptx_bytes)
    embedded: dict[str, list[str]] = {}
    skipped: list[dict[str, str]] = []
    payloads: dict[str, dict[str, bytes]] = {}
    for typeface, slots in sorted(used.items()):
        entry = catalog.get(typeface.casefold())
        if entry is None:
            skipped.append({"font": typeface, "reason": "not-in-catalog"})
            continue
        try:
            files = _family_files(entry[1], public_dir)
        except Exception as error:  # fonte ruim não pode derrubar o export
            skipped.append({"font": typeface, "reason": f"error:{type(error).__name__}"})
            continue
        reason = next(filter(None, map(_cannot_embed, files.values())), None)
        if reason:
            skipped.append({"font": typeface, "reason": reason})
            continue
        # Normal e negrito entram sempre, mesmo sem uso nos slides: quem negritar um
        # texto no PowerPoint recebe o negrito real da família, não um simulado.
        # Um estilo usado sem arquivo próprio cai no mais próximo disponível.
        wanted = {slot: files.get(slot) or files.get("bold" if "bold" in slot.lower() else "regular")
                  for slot in SLOTS if slot in slots or slot in ALWAYS_EMBEDDED}
        wanted = {slot: data for slot, data in wanted.items() if data}
        if not wanted:
            skipped.append({"font": typeface, "reason": "file-not-found"})
            continue
        payloads[typeface] = wanted
        embedded[typeface] = sorted(wanted)
    if not payloads:
        return pptx_bytes, {"embedded": {}, "skipped": skipped}

    source = zipfile.ZipFile(io.BytesIO(pptx_bytes))
    entries = {name: source.read(name) for name in source.namelist()}
    order = source.namelist()
    infos = {name: source.getinfo(name) for name in order}

    rels = etree.fromstring(entries["ppt/_rels/presentation.xml.rels"])
    used_ids = {el.get("Id") for el in rels}
    next_id = max([int(re.sub(r"\D", "", i) or 0) for i in used_ids] + [0])
    presentation = etree.fromstring(entries["ppt/presentation.xml"])
    for existing in presentation.findall(f"{{{NS_P}}}embeddedFontLst"):
        presentation.remove(existing)
    font_list = etree.Element(f"{{{NS_P}}}embeddedFontLst", nsmap={"p": NS_P, "r": NS_R})
    counter = 0
    for typeface, slots in payloads.items():
        holder = etree.SubElement(font_list, f"{{{NS_P}}}embeddedFont")
        etree.SubElement(holder, f"{{{NS_P}}}font", typeface=typeface)
        for slot in SLOTS:
            if slot not in slots:
                continue
            counter += 1
            next_id += 1
            part = f"ppt/fonts/font{counter}.fntdata"
            while part in entries:
                counter += 1
                part = f"ppt/fonts/font{counter}.fntdata"
            entries[part] = ttf_to_eot(slots[slot])
            order.append(part)
            rid = f"rId{next_id}"
            etree.SubElement(rels, f"{{{NS_REL}}}Relationship", Id=rid, Type=REL_FONT,
                             Target=f"fonts/font{counter}.fntdata")
            etree.SubElement(holder, f"{{{NS_P}}}{slot}", {f"{{{NS_R}}}id": rid})
    # Posição do esquema: depois de notesSz (e smartTags), antes de custShowLst/defaultTextStyle.
    anchor = None
    for tag in ("smartTags", "notesSz", "sldSz"):
        found = presentation.find(f"{{{NS_P}}}{tag}")
        if found is not None:
            anchor = found
            break
    if anchor is None:
        presentation.insert(0, font_list)
    else:
        anchor.addnext(font_list)
    presentation.set("embedTrueTypeFonts", "1")
    presentation.set("saveSubsetFonts", "0")

    types = etree.fromstring(entries["[Content_Types].xml"])
    if not any(el.get("Extension", "").lower() == "fntdata" for el in types):
        default = etree.Element(f"{{{NS_CT}}}Default", Extension="fntdata", ContentType=FNTDATA_TYPE)
        types.insert(0, default)

    def dump(element) -> bytes:
        return etree.tostring(element, xml_declaration=True, encoding="UTF-8", standalone=True)

    entries["ppt/presentation.xml"] = dump(presentation)
    entries["ppt/_rels/presentation.xml.rels"] = dump(rels)
    entries["[Content_Types].xml"] = dump(types)
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as target:
        for name in order:
            info = infos.get(name)
            target.writestr(name, entries[name], compress_type=(info.compress_type if info else zipfile.ZIP_DEFLATED))
    return output.getvalue(), {"embedded": embedded, "skipped": skipped}


def format_summary(summary: dict[str, Any]) -> dict[str, Any]:
    return {
        "embedded": {font: slots for font, slots in summary["embedded"].items()},
        "skipped": [{"font": item["font"], "reason": item["reason"]} for item in summary["skipped"]],
    }
