import io
import re
import zipfile

from pptx import Presentation

from utils.pptx_theme import apply_brand_theme, brand_palette


def _deck() -> bytes:
    out = io.BytesIO()
    Presentation().save(out)
    return out.getvalue()


def _theme(**overrides):
    colors = {
        "primary": "#0B6E4F", "background": "#FBF7EF", "card": "#F0E9D8", "stroke": "#CFC6B0",
        "background_text": "#1D2B24", "primary_text": "#FFFFFF",
        "graph_0": "#0B6E4F", "graph_1": "#C8963E", "graph_2": "#2F4858",
        "graph_3": "#B5483B", "graph_4": "#10559C", "graph_5": "#2E0C74",
    }
    colors.update(overrides.pop("colors", {}))
    theme = {
        "source": "brand_kit", "brand_name": "Acme Verde", "data": {"colors": colors},
        "slide_fonts": {"heading": {"name": "Playfair Display"}, "body": {"name": "Lato"}},
    }
    theme.update(overrides)
    return theme


def _part(data: bytes, name: str) -> str:
    return zipfile.ZipFile(io.BytesIO(data)).read(name).decode()


def _scheme(xml: str) -> dict[str, str]:
    block = re.search(r"<a:clrScheme.*?</a:clrScheme>", xml, re.S).group(0)
    return dict(re.findall(r"<a:(\w+)><a:srgbClr val=\"([0-9A-F]{6})\"/>", block))


def test_brand_theme_replaces_office_palette_and_fonts():
    out, summary = apply_brand_theme(_deck(), _theme())
    assert summary["applied"] and summary["dark_background"] is False
    xml = _part(out, "ppt/theme/theme1.xml")
    assert 'name="Acme Verde"' in xml and "Office Theme" not in xml
    scheme = _scheme(xml)
    assert scheme == {
        "dk1": "1D2B24", "lt1": "FBF7EF", "dk2": "0B6E4F", "lt2": "F0E9D8",
        "accent1": "0B6E4F", "accent2": "C8963E", "accent3": "2F4858",
        "accent4": "B5483B", "accent5": "10559C", "accent6": "2E0C74",
        "hlink": "0B6E4F", "folHlink": "0B6E4F",
    }
    assert re.search(r'<a:majorFont><a:latin typeface="Playfair Display"/>', xml)
    assert re.search(r'<a:minorFont><a:latin typeface="Lato"/>', xml)
    master = _part(out, "ppt/slideMasters/slideMaster1.xml")
    assert 'bg1="lt1"' in master and 'tx1="dk1"' in master  # fundo claro: mapa padrão
    assert len(Presentation(io.BytesIO(out)).slides) == 0  # continua um PPTX válido


def test_dark_background_swaps_dk1_lt1_and_inverts_the_master_map():
    theme = _theme(colors={"background": "#120730", "background_text": "#FFFFFF"})
    out, summary = apply_brand_theme(_deck(), theme)
    assert summary["dark_background"] is True
    scheme = _scheme(_part(out, "ppt/theme/theme1.xml"))
    assert scheme["dk1"] == "120730" and scheme["lt1"] == "FFFFFF"
    master = _part(out, "ppt/slideMasters/slideMaster1.xml")
    assert 'bg1="dk1"' in master and 'tx1="lt1"' in master and 'bg2="dk2"' in master and 'tx2="lt2"' in master


def test_non_brand_themes_and_incomplete_palettes_leave_the_bytes_untouched():
    deck = _deck()
    for theme in (None, {}, "x", {"source": "preset"}, _theme(source="user"),
                  _theme(colors={"primary": "vermelho"}), _theme(colors={"card": None})):
        out, summary = apply_brand_theme(deck, theme)
        assert out is deck and summary["applied"] is False


def test_hostile_names_and_fonts_never_reach_the_xml():
    theme = _theme(brand_name='"><a:evil/>Marca & Cia', slide_fonts={
        "heading": {"name": 'Lato"/><x:y'}, "body": {"name": "Lato"}})
    deck = _deck()
    out, _ = apply_brand_theme(deck, theme)
    xml = _part(out, "ppt/theme/theme1.xml")
    original_major = re.search(r"<a:majorFont><a:latin typeface=\"([^\"]*)\"", _part(deck, "ppt/theme/theme1.xml")).group(1)
    assert "<a:evil" not in xml and "<x:y" not in xml  # nenhuma marcação injetada
    assert brand_palette(theme)["name"] == "a:evil/Marca  Cia"  # só texto inerte
    assert f'<a:majorFont><a:latin typeface="{original_major}"' in xml  # fonte inválida mantém a anterior


def test_missing_chart_series_keep_the_previous_accent():
    out, _ = apply_brand_theme(_deck(), _theme(colors={"graph_3": None}))
    scheme = _scheme(_part(out, "ppt/theme/theme1.xml"))
    assert scheme["accent4"] == "8064A2"  # accent4 do tema anterior (python-pptx) and scheme["accent3"] == "2F4858"


def test_palette_falls_back_to_the_text_font_when_slide_fonts_are_absent():
    theme = _theme(slide_fonts=None)
    theme["data"]["fonts"] = {"textFont": {"name": "Lato"}}
    palette = brand_palette(theme)
    assert palette["heading"] == "Lato" and palette["body"] == "Lato"


def test_applying_twice_is_idempotent():
    once, _ = apply_brand_theme(_deck(), _theme())
    twice, _ = apply_brand_theme(once, _theme())
    assert _part(once, "ppt/theme/theme1.xml") == _part(twice, "ppt/theme/theme1.xml")
