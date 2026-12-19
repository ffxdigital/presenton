"""IA-1C, C5d: a versão do logo para o outro fundo sai sozinha, sobre uma base de contraste."""

import io

from PIL import Image

from api.v1.ppt.endpoints import brand_kit as endpoint
from utils.brand_logo_plate import plated_logo


def _png(color, size=(200, 80)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGBA", size, color).save(buffer, "PNG")
    return buffer.getvalue()


def _corner_and_center(data: bytes):
    image = Image.open(io.BytesIO(data)).convert("RGBA")
    return image.getpixel((image.width // 2, 4)), image.getpixel((image.width // 2, image.height // 2))


def test_dark_logo_gets_a_light_plate():
    kind, data = plated_logo(_png((0, 40, 120, 255)), "png", art_is_dark=True)
    assert kind == "png"
    edge, center = _corner_and_center(data)
    assert edge[:3] == (255, 255, 255) and center[:3] == (0, 40, 120)


def test_colorful_logo_keeps_its_colors_on_the_plate():
    kind, data = plated_logo(_png((211, 66, 61, 255)), "png", art_is_dark=True)
    _edge, center = _corner_and_center(data)
    assert center[:3] == (211, 66, 61)


def test_light_logo_gets_a_dark_plate():
    _kind, data = plated_logo(_png((250, 250, 250, 255)), "png", art_is_dark=False)
    edge, _center = _corner_and_center(data)
    assert edge[:3] == (16, 20, 24)


def test_svg_logo_is_wrapped_in_a_plate_and_stays_sanitized():
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><rect width="100" height="40" fill="#003"/><script>alert(1)</script></svg>'
    result = plated_logo(svg, "svg", art_is_dark=True)
    assert result and result[0] == "svg"
    assert b"<rect" in result[1] and b"#FFFFFF" in result[1] and b"script" not in result[1]


def test_unreadable_logo_returns_none_instead_of_failing():
    assert plated_logo(b"nao e imagem", "png", art_is_dark=True) is None
    assert plated_logo(b"<svg xmlns='http://www.w3.org/2000/svg'/>", "svg", art_is_dark=True) is None


def test_auto_generated_versions_are_recognized_by_their_file_name():
    assert endpoint._is_auto_logo("/x/brand/logo-dark-auto-abc123.png") is True
    assert endpoint._is_auto_logo("/x/brand/logo-dark-abc123.png") is False
    assert endpoint._is_auto_logo(None) is False
