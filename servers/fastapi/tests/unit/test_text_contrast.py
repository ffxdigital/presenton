"""IA-1E, item 4: a cor do texto vem da cor do bloco."""

import re

from templates.v2.theme import contrast_ratio
from utils.closing_slide import build_smart_closing_slide
from utils.text_contrast import ensure_text_contrast


def _text_color(html: str, needle: str) -> str:
    tag = re.search(rf"<[^>]*>[^<]*{needle}", html)
    assert tag, html
    match = re.search(r"(?<![\w-])color:\s*(#[0-9A-Fa-f]{6})", tag.group(0))
    return match.group(1) if match else "#000000"


def _card(background: str, inner: str = "Aplicações") -> str:
    return f'<section style="background:#FFFFFF"><div style="background:{background}"><p>{inner}</p></div></section>'


def test_blue_block_gets_light_text():
    out = ensure_text_contrast(_card("#0078D4"))
    assert _text_color(out, "Aplicações") == "#FFFFFF"
    assert contrast_ratio("#FFFFFF", "#0078D4") >= 4.5


def test_red_block_gets_light_text():
    out = ensure_text_contrast(_card("#D3423D"))
    assert _text_color(out, "Aplicações") == "#FFFFFF"


def test_yellow_block_gets_dark_text():
    out = ensure_text_contrast(_card("#FDBE4A").replace("<p>", '<p style="color:#FFFFFF">'))
    color = _text_color(out, "Aplicações")
    assert color != "#FFFFFF"
    assert contrast_ratio(color, "#FDBE4A") >= 4.5


def test_yellow_block_keeps_dark_text_untouched():
    html = _card("#FDBE4A").replace("<p>", '<p style="color:#111111">')
    assert ensure_text_contrast(html) == html


def test_dark_text_on_blue_flips_even_when_it_barely_passes():
    out = ensure_text_contrast(_card("#0078D4").replace("<p>", '<p style="color:#000000">'))
    assert _text_color(out, "Aplicações") == "#FFFFFF"


def test_tailwind_classes_and_inheritance():
    html = '<section class="bg-white"><div class="bg-[#0078D4] p-4"><h2>Título</h2><p class="text-[#111111]">Corpo</p></div></section>'
    out = ensure_text_contrast(html)
    assert _text_color(out, "Título") == "#FFFFFF"
    assert _text_color(out, "Corpo") == "#FFFFFF"
    assert "text-[#111111]" in out  # a classe fica; só o style novo vence


def test_unknown_background_and_scripts_are_left_alone():
    html = (
        '<section style="background:linear-gradient(#0078D4,#000)"><p>x</p></section>'
        '<div style="background:var(--brand)"><p>y</p></div>'
        '<div style="background:#0078D4"><script>const a = "texto";</script></div>'
    )
    assert ensure_text_contrast(html) == html


def test_malformed_html_does_not_raise():
    assert ensure_text_contrast("<div style='background:#000'><p>oi</div></p></b>") is not None
    assert ensure_text_contrast("") == ""


def test_closing_slide_has_light_text_on_blue_primary():
    slide = build_smart_closing_slide({"source": "brand_kit", "colors": {"primary": "#0078D4"}}, "pt")
    assert "color:#FFFFFF" in slide["html"]
