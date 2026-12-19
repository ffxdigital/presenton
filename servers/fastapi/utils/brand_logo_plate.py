"""Versão do logo para o fundo oposto, quando a empresa só tem um logo (IA-1C, C5d).

Em vez de recolorir (que estraga logos coloridos), o logo vai sobre uma base
arredondada que contrasta com o fundo do slide: base clara atrás de um logo
escuro e base escura atrás de um logo claro. Serve para logo escuro e para
colorido, em PNG, JPG ou SVG, e o resto do app trata o resultado como um logo
qualquer do kit.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from io import BytesIO
from typing import Optional

from utils.brand_kit import MAX_RASTER_LOGO_BYTES, MAX_SVG_LOGO_BYTES, sanitize_svg

LIGHT_PLATE = (255, 255, 255)
DARK_PLATE = (16, 20, 24)
PLATE_PADDING = 0.14
PLATE_RADIUS = 0.18
MAX_SIDE = 1200
_SVG_NS = "http://www.w3.org/2000/svg"
_LENGTH_RE = re.compile(r"^\s*([0-9]*\.?[0-9]+)")


def _hex(color: tuple[int, int, int]) -> str:
    return "#%02X%02X%02X" % color


def _raster_plate(content: bytes, plate: tuple[int, int, int]) -> Optional[bytes]:
    from PIL import Image, ImageDraw

    with Image.open(BytesIO(content)) as source:
        logo = source.convert("RGBA")
    logo.thumbnail((MAX_SIDE, MAX_SIDE))
    pad = int(max(logo.width, logo.height) * PLATE_PADDING)
    canvas = Image.new("RGBA", (logo.width + 2 * pad, logo.height + 2 * pad), (0, 0, 0, 0))
    radius = int(min(canvas.size) * PLATE_RADIUS)
    ImageDraw.Draw(canvas).rounded_rectangle(
        (0, 0, canvas.width - 1, canvas.height - 1), radius=radius, fill=plate + (255,)
    )
    canvas.alpha_composite(logo, (pad, pad))
    out = BytesIO()
    canvas.save(out, "PNG", optimize=True)
    data = out.getvalue()
    return data if len(data) <= MAX_RASTER_LOGO_BYTES else None


def _length(value: Optional[str]) -> Optional[float]:
    match = _LENGTH_RE.match(value or "")
    return float(match.group(1)) if match else None


def _svg_plate(content: bytes, plate: tuple[int, int, int]) -> Optional[bytes]:
    try:
        root = ET.fromstring(content)
    except ET.ParseError:
        return None
    view_box = root.get("viewBox")
    if view_box:
        parts = [float(p) for p in re.split(r"[\s,]+", view_box.strip()) if p]
        if len(parts) != 4 or parts[2] <= 0 or parts[3] <= 0:
            return None
        _x, _y, width, height = parts
    else:
        width, height = _length(root.get("width")), _length(root.get("height"))
        if not width or not height:
            return None
        root.set("viewBox", f"0 0 {width:g} {height:g}")
    pad = max(width, height) * PLATE_PADDING
    total_w, total_h = width + 2 * pad, height + 2 * pad
    ET.register_namespace("", _SVG_NS)
    outer = ET.Element(f"{{{_SVG_NS}}}svg", {"viewBox": f"0 0 {total_w:g} {total_h:g}"})
    ET.SubElement(
        outer,
        f"{{{_SVG_NS}}}rect",
        {
            "width": f"{total_w:g}",
            "height": f"{total_h:g}",
            "rx": f"{min(total_w, total_h) * PLATE_RADIUS:g}",
            "fill": _hex(plate),
        },
    )
    for attr in ("x", "y", "width", "height"):
        root.attrib.pop(attr, None)
    root.set("x", f"{pad:g}")
    root.set("y", f"{pad:g}")
    root.set("width", f"{width:g}")
    root.set("height", f"{height:g}")
    outer.append(root)
    data = ET.tostring(outer, encoding="utf-8")
    if len(data) > MAX_SVG_LOGO_BYTES:
        return None
    return sanitize_svg(data)


def plated_logo(content: bytes, kind: str, art_is_dark: bool) -> Optional[tuple[str, bytes]]:
    """``(formato, bytes)`` do logo sobre a base de contraste, ou None se não for possível."""
    plate = LIGHT_PLATE if art_is_dark else DARK_PLATE
    try:
        if kind == "svg":
            data = _svg_plate(content, plate)
            return ("svg", data) if data else None
        data = _raster_plate(content, plate)
        return ("png", data) if data else None
    except Exception:  # imagem que o Pillow não consegue recompor: segue só com o logo original
        return None
