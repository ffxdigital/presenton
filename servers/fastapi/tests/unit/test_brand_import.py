import asyncio
import base64
import io

import httpx
import pytest
from PIL import Image

from services.brand_import_service import import_brand_from_url, logo_variant, validated_logo
from utils.brand_import import (
    logo_candidates,
    parse_page,
    suggest_colors,
    suggest_fonts,
    suggest_name,
    to_hex,
)
from utils.safe_fetch import FetchError, UnsafeUrlError

BASE = "https://www.acme.com.br/"

PAGE = """<!doctype html><html><head>
<title>Início | Acme Consultoria</title>
<meta name="theme-color" content="#0057B8">
<link rel="stylesheet" href="/css/site.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700&family=Lora&display=swap">
<link rel="icon" href="/favicon.ico">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
  :root { --brand-primary: #0057b8; --gray: #f4f4f4; }
  body { background: #FFFFFF; color: rgb(31, 29, 42); font-family: 'Lora', Georgia, serif; }
  h1, h2 { font-family: "Montserrat", sans-serif; }
</style>
</head><body>
<header><a href="/"><img src="/img/acme-logo.svg" alt="Acme"></a></header>
<main><img src="/img/foto-equipe.jpg" alt="Equipe"></main>
</body></html>"""

SITE_CSS = """
/* comentário com #ff0000 que não conta */
.btn-primary { background-color: #0057B8; color: #fff; }
.card { border: 1px solid #E1E1E5; font: 600 14px/1.4 "Lora", serif; }
.hero-title { font-family: 'Playfair Display', serif; }
.badge { font-family: "Fonte Proprietária Acme", sans-serif; }
"""

SVG_LOGO = (
    b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'
    b'<script>alert(1)</script><rect width="10" height="10" fill="#0057B8"/></svg>'
)


def _png(color, size=16, mode="RGB"):
    buffer = io.BytesIO()
    Image.new(mode, (size, size), color=color).save(buffer, format="PNG")
    return buffer.getvalue()


def test_to_hex_normalizes_and_skips_transparent_colors():
    assert to_hex("#0af") == "#00AAFF"
    assert to_hex("rgb(31, 29, 42)") == "#1F1D2A"
    assert to_hex("rgba(0,0,0,0.2)") is None
    assert to_hex("rgb(300, 0, 0)") is None


def test_colors_fonts_name_and_logo_from_page_and_stylesheet():
    page = parse_page(PAGE, BASE)
    assert page.stylesheets == ["https://www.acme.com.br/css/site.css"]

    colors = suggest_colors(page, [SITE_CSS])
    assert {k: colors[k] for k in ("primary", "background", "text")} == {
        "primary": "#0057B8",
        "background": "#FFFFFF",
        "text": "#1F1D2A",
    }

    fonts = suggest_fonts(page, [SITE_CSS])
    assert fonts["body"]["name"] == "Lora"
    assert fonts["body"]["url"].startswith("/vendor/fonts/")
    assert fonts["heading"]["name"] == "Montserrat"
    assert fonts["unmatched"] == ["Fonte Proprietária Acme"]

    assert suggest_name(page, BASE) == "Acme Consultoria"
    # Logo no cabeçalho primeiro; .ico e foto do conteúdo ficam de fora.
    assert logo_candidates(page) == [
        "https://www.acme.com.br/img/acme-logo.svg",
        "https://www.acme.com.br/apple-touch-icon.png",
    ]


def test_name_prefers_site_name_and_falls_back_to_domain():
    assert suggest_name(parse_page('<meta property="og:site_name" content=" Acme  S.A. ">', BASE), BASE) == "Acme S.A."
    assert suggest_name(parse_page("<title>Home - Página inicial</title>", "https://super-loja.com/"), "https://super-loja.com/") == "Super Loja"


def test_grey_only_site_has_no_primary_and_heading_equal_to_body_is_dropped():
    page = parse_page("<style>body{color:#333;background:#fafafa;font-family:Inter}h1{font-family:Inter}</style>", BASE)
    assert "primary" not in suggest_colors(page, [])
    fonts = suggest_fonts(page, [])
    assert fonts["body"]["name"] == "Inter" and fonts["heading"] is None


def test_logo_variant_and_validation():
    assert logo_variant(_png((20, 20, 20)), "png") == "light"
    assert logo_variant(_png((250, 250, 250)), "png") == "dark"
    # Pixels transparentes não contam.
    assert logo_variant(_png((255, 255, 255, 0), mode="RGBA"), "png") == "light"
    assert logo_variant(b'<svg><path fill="#FFFFFF"/></svg>', "svg") == "dark"
    kind, cleaned = validated_logo(SVG_LOGO)
    assert kind == "svg" and b"<script" not in cleaned
    assert validated_logo(b"GIF89a....") is None


def _site(responses):
    async def resolve(host, port):
        return ["93.184.216.34"]

    def handler(request):
        key = f"{request.headers['host']}{request.url.raw_path.decode()}"
        if key not in responses:
            return httpx.Response(404)
        content_type, body = responses[key]
        return httpx.Response(200, headers={"content-type": content_type}, content=body)

    return {"resolver": resolve, "transport": httpx.MockTransport(handler)}


def test_import_builds_the_suggestion_with_a_validated_logo():
    site = _site({
        "www.acme.com.br/": ("text/html; charset=utf-8", PAGE.encode()),
        "www.acme.com.br/css/site.css": ("text/css", SITE_CSS.encode()),
        "www.acme.com.br/img/acme-logo.svg": ("image/svg+xml", SVG_LOGO),
    })
    result = asyncio.run(import_brand_from_url("www.acme.com.br", **site))
    assert result["source_url"] == BASE
    assert result["name"] == "Acme Consultoria"
    assert result["colors"]["primary"] == "#0057B8"
    assert result["body_font"]["name"] == "Lora"
    assert result["stylesheets_read"] == 1
    logo = result["logo"]
    assert logo["format"] == "svg" and logo["variant"] == "light"
    assert b"<script" not in base64.b64decode(logo["data_base64"])


def test_import_skips_broken_logo_and_stylesheet_and_tries_the_next_candidate():
    site = _site({
        "www.acme.com.br/": ("text/html", PAGE.encode()),
        "www.acme.com.br/img/acme-logo.svg": ("text/html", b"<html>404</html>"),
        "www.acme.com.br/apple-touch-icon.png": ("image/png", _png((240, 240, 240))),
    })
    result = asyncio.run(import_brand_from_url(BASE, **site))
    assert result["stylesheets_read"] == 0
    assert result["logo"]["format"] == "png" and result["logo"]["variant"] == "dark"


def test_import_fails_for_non_html_page_and_internal_address():
    site = _site({"www.acme.com.br/": ("application/pdf", b"%PDF")})
    with pytest.raises(FetchError):
        asyncio.run(import_brand_from_url(BASE, **site))
    with pytest.raises(UnsafeUrlError):
        asyncio.run(import_brand_from_url("http://169.254.169.254/latest/meta-data/"))


SUMMARY_PAGE = """<!doctype html><html><head><title>Acme</title>
<meta name="description" content="Consultoria em  logística para indústrias."></head><body>
<nav><a>Início</a><li>Menu que não descreve a empresa nenhuma vez</li></nav>
<script>var texto = "não deve aparecer";</script>
<h1>Logística que entrega</h1>
<p>Há vinte anos ajudamos indústrias a reduzir o custo do transporte entre fábricas.</p>
<p>Curto.</p>
<h2>Serviços</h2>
<ul><li>Planejamento de rotas e armazenagem para operações de grande porte.</li></ul>
<footer><p>Rodapé com endereço e telefone que não entram no resumo da empresa.</p></footer>
</body></html>"""


def test_site_summary_keeps_what_the_page_says_about_the_company():
    from utils.brand_import import summarize_page

    page = parse_page(SUMMARY_PAGE, BASE)
    summary = summarize_page(page, "Acme")

    assert summary.splitlines()[0] == "Empresa: Acme"
    assert "Consultoria em logística para indústrias." in summary
    assert "Logística que entrega" in summary
    assert "reduzir o custo do transporte" in summary
    assert "Planejamento de rotas" in summary
    # Menu, rodapé, script e frases curtas ficam de fora.
    for ruido in ("Menu que não", "não deve aparecer", "Rodapé", "Curto."):
        assert ruido not in summary


def test_site_summary_is_capped_and_empty_page_has_none():
    from utils.brand_import import SUMMARY_MAX_CHARS, summarize_page

    long_page = "<html><body>" + "".join(
        f"<p>Parágrafo número {i} com texto corrido suficiente para entrar.</p>" for i in range(400)
    )
    assert len(summarize_page(parse_page(long_page, BASE))) <= SUMMARY_MAX_CHARS
    assert summarize_page(parse_page("<html><body></body></html>", BASE)) is None


# --- IA-1B: fontes limpas, paleta completa e fonte mais parecida ----------------

from utils.brand_import import (  # noqa: E402
    match_catalog_font,
    clean_family,
    closest_catalog_font,
    complete_colors,
    footer_suggestion,
    prioritize_stylesheets,
)
from utils.brand_kit import MIN_TEXT_CONTRAST  # noqa: E402
from templates.v2.theme import contrast_ratio  # noqa: E402


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("tutor!important", "tutor"),
        ("tutor !important", "tutor"),
        ("Sora !important", "Sora"),
        ("'Manrope'", "Manrope"),
        ("inherit", None),
        ("sans-serif", None),
        ("system-ui", None),
        ("var(--font)", None),
        ("-apple-system", None),
    ],
)
def test_clean_family_drops_css_garbage(raw, expected):
    assert clean_family(raw) == expected


def test_important_marker_and_icon_fonts_never_become_the_detected_font():
    page = parse_page("<style>.i{font-family:tutor !important, tutor}.j{font-family:'Font Awesome 5 Free'}body{font-family:Sora}</style>", BASE)
    fonts = suggest_fonts(page, [])
    assert fonts["body"]["name"] == "Sora"
    assert not any("important" in name or name == "tutor" for name in fonts["unmatched"])


def test_site_tokens_resolve_to_the_full_palette_and_ignore_dark_theme():
    css = """
    :root{--rp-blue-500:#0078d4;--rp-paper:#fbfcfd;--rp-ink-900:#0e1116;--rp-ink-200:#e3e6eb;--rp-red-500:#d3423d;
      --bg-page:var(--rp-paper);--fg-1:var(--rp-ink-900);--border-subtle:var(--rp-ink-200);--bs-body-bg:#fff;--bs-primary:#0d6efd}
    :root[data-bs-theme="dark"]{--bg-page:#0d1117;--fg-1:#e6edf3}
    body{background-color:var(--bg-page);color:var(--fg-1)}
    .btn{background:var(--rp-blue-500)}.btn2{background:var(--rp-blue-500)}.x{color:var(--rp-red-500)}.y{color:var(--rp-red-500)}.z{color:var(--rp-red-500)}
    """
    found = suggest_colors(parse_page("", BASE), [css])
    assert found["primary"] == "#0078D4"
    assert found["background"] == "#FBFCFD" and found["text"] == "#0E1116"
    assert found["stroke"] == "#E3E6EB"
    assert "#0D6EFD" not in found["accents"]
    assert "#D3423D" in found["accents"]
    full = complete_colors(found)
    assert set(full) == {"primary", "background", "text", "card", "stroke", "graph"}
    assert 4 <= len(full["graph"]) <= 6 and full["graph"][0] == "#0078D4"


def test_one_color_derives_everything_with_readable_text():
    for primary in ("#0057B8", "#FDBE4A", "#D3423D", "#222222"):
        full = complete_colors({"primary": primary})
        assert full["primary"] == primary
        assert all(full[key] for key in ("background", "text", "card", "stroke"))
        assert contrast_ratio(full["text"], full["background"]) >= MIN_TEXT_CONTRAST
        assert 4 <= len(full["graph"]) <= 6


def test_low_contrast_text_is_replaced_and_dark_background_gets_light_text():
    weak = complete_colors({"primary": "#0057B8", "background": "#FFFFFF", "text": "#CCCCCC"})
    assert contrast_ratio(weak["text"], "#FFFFFF") >= MIN_TEXT_CONTRAST
    dark = complete_colors({"primary": "#0057B8", "background": "#0D1117"})
    assert contrast_ratio(dark["text"], "#0D1117") >= MIN_TEXT_CONTRAST


def test_unknown_font_gets_the_closest_catalog_font_and_the_swap_is_reported():
    assert closest_catalog_font("Garamond Premier")["name"] == "EB Garamond"
    assert closest_catalog_font("Consolas")["name"] == "Roboto Mono"
    assert closest_catalog_font("Fonte Proprietária Acme") is not None
    page = parse_page("<style>body{font-family:Futura}h1{font-family:Georgia}</style>", BASE)
    fonts = suggest_fonts(page, [])
    assert fonts["body"] and fonts["heading"]
    assert {item["detected"] for item in fonts["substitutions"]} == {"Futura", "Georgia"}


def test_sora_and_manrope_are_in_the_app_catalog():
    assert match_catalog_font("Sora")["url"].endswith("Sora[wght].ttf")
    assert match_catalog_font("Manrope")


def test_own_theme_stylesheets_come_before_plugin_ones():
    urls = [
        "https://x.com/wp-content/plugins/tutor/assets/css/tutor.min.css",
        "https://x.com/wp-content/plugins/woocommerce/a.css",
        "https://x.com/wp-content/themes/child/assets/css/main.css",
        "https://cdn.other.com/lib.css",
    ]
    ordered = prioritize_stylesheets(urls, "https://x.com/")
    assert ordered[0].endswith("themes/child/assets/css/main.css")
    assert ordered[-1].endswith("tutor.min.css") or ordered[-1].endswith("a.css")


def test_footer_and_contact_come_from_the_page():
    page = parse_page('<a href="mailto:oi@acme.com.br?subject=x">e</a><a href="tel:+551133334444">t</a>', BASE)
    suggestion = footer_suggestion(page, "https://www.acme.com.br/")
    assert suggestion["footer"] == "acme.com.br"
    assert suggestion["contact"] == "oi@acme.com.br\n+551133334444"


def test_composite_site_name_keeps_only_the_brand_segment():
    page = parse_page('<meta property="og:site_name" content="Rainha do PPT - PowerPoint além de apresentações!">', BASE)
    assert suggest_name(page, "https://rainhadoppt.com.br/") == "Rainha do PPT"
    plain = parse_page('<meta property="og:site_name" content="Acme S.A.">', BASE)
    assert suggest_name(plain, "https://acme.com.br/") == "Acme S.A."


# --- IA-1E, item 3: logo principal do cabeçalho, com as cores originais ---------

RAINHA_PAGE = """<html><head>
<link rel="icon" href="/favicon-32x32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
</head><body>
<header><a href="/"><img class="d-none d-lg-block" src="/img/logo/logo.svg" alt="Rainha do PPT Logo">
<img class="d-lg-none" src="/img/logo/logo-sm.svg" alt="Rainha do PPT"></a>
<img src="/img/logo/logo-white.svg" alt="logo branco"></header>
<footer><img src="/img/logo/logo-footer-preto.svg" alt="Logo rodapé"></footer>
</body></html>"""

CLASS_SVG = (
    b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><defs><style>.cls-1{fill:#d3423d;}'
    b".cls-2{fill:#fdbe4a;}</style></defs><path d=\"M0 0h5v5H0z\"/>"
    b'<path class="cls-1" d="M6 0h5v5H6z"/><path class="cls-2" d="M12 0h5v5h-5z"/></svg>'
)


def test_logo_candidates_prefer_color_header_logo_over_footer_icons_and_mono():
    page = parse_page(RAINHA_PAGE, "https://www.rainha.com.br/")
    found = logo_candidates(page, limit=5)
    assert found[0] == "https://www.rainha.com.br/img/logo/logo.svg"
    assert not any("footer" in url for url in found)  # logo de rodapé fora quando há logo de cabeçalho
    assert found[:3] == [  # icones só atrás dos logos do cabeçalho
        "https://www.rainha.com.br/img/logo/logo.svg",
        "https://www.rainha.com.br/img/logo/logo-sm.svg",
        "https://www.rainha.com.br/img/logo/logo-white.svg",
    ]
    assert found.index("https://www.rainha.com.br/img/logo/logo-white.svg") > found.index(
        "https://www.rainha.com.br/img/logo/logo-sm.svg"
    )


def test_svg_with_css_classes_keeps_original_colors():
    kind, content = validated_logo(CLASS_SVG)
    text = content.decode()
    assert kind == "svg"
    assert "<style" not in text
    assert "#d3423d" in text.lower() and "#fdbe4a" in text.lower()
    assert logo_variant(content, kind) == "light"
