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
    assert colors == {"primary": "#0057B8", "background": "#FFFFFF", "text": "#1F1D2A"}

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
