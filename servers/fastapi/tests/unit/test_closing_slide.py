"""IA-1D, item 8: o encerramento é obrigatório, com ou sem Kit de marca, no modo Padrão e no Inteligente."""

from models.presentation_outline_model import PresentationOutlineModel, SlideOutlineModel
from services.brand_kit_service import generation_rules_block
from utils.closing_slide import (
    build_smart_closing_slide,
    closing_message,
    ensure_closing_outline,
    looks_like_closing,
    smart_last_is_closing,
)


def _outline(*contents: str) -> PresentationOutlineModel:
    return PresentationOutlineModel(slides=[SlideOutlineModel(content=text) for text in contents])


def test_reconhece_titulos_de_encerramento_nos_idiomas_do_app():
    for text in ("# Obrigado!", "## Próximos passos", "# Thank you", "# Gracias", "# Merci !", "- Perguntas?"):
        assert looks_like_closing(text), text
    for text in ("# Aplicações possíveis", "# Resultados do trimestre", "", None):
        assert not looks_like_closing(text), text


def test_sem_encerramento_e_sem_kit_o_app_acrescenta_um_no_fim():
    outline = _outline("# Capa", "# Metas", "# Aplicações possíveis")
    assert ensure_closing_outline(outline, "Portuguese (Brazil)") is True
    assert len(outline.slides) == 4
    assert outline.slides[-1].content.startswith("# Obrigado!")
    assert "@" not in outline.slides[-1].content  # nunca inventa contato


def test_com_encerramento_da_ia_nada_muda_sem_kit():
    outline = _outline("# Capa", "# Metas", "# Obrigado!")
    assert ensure_closing_outline(outline, "Portuguese") is False
    assert len(outline.slides) == 3


def test_com_kit_o_encerramento_da_ia_sai_para_nao_repetir_o_do_kit():
    outline = _outline("# Capa", "# Metas", "# Obrigado!")
    assert ensure_closing_outline(outline, "Portuguese", app_adds_closing=True) is True
    assert [slide.content for slide in outline.slides] == ["# Capa", "# Metas"]
    # Sem encerramento da IA, o do kit entra depois e nada sai do esboço.
    outline = _outline("# Capa", "# Metas", "# Aplicações possíveis")
    assert ensure_closing_outline(outline, "Portuguese", app_adds_closing=True) is False
    assert len(outline.slides) == 3


def test_idioma_do_encerramento():
    assert closing_message("English")[0] == "Thank you!"
    assert closing_message("Spanish")[0] == "¡Gracias!"
    assert closing_message("French")[0] == "Merci !"
    assert closing_message("Portuguese (Brazil)")[0] == "Obrigado!"


def test_modo_inteligente_detecta_se_o_ultimo_e_encerramento():
    assert smart_last_is_closing([{"slide_type": "title"}, {"slide_type": "closing", "title": "x"}])
    assert smart_last_is_closing([{"slide_type": "content", "title": "Obrigado!"}])
    assert not smart_last_is_closing([{"slide_type": "title"}, {"slide_type": "content", "title": "Aplicações possíveis"}])


def test_encerramento_do_modo_inteligente_tem_texto_claro_sobre_fundo_escuro_e_logo_do_kit():
    theme = {
        "source": "brand_kit",
        "data": {"colors": {"primary": "#0A2540"}},
        "logo": {"light": "data:image/png;base64,AAAA", "dark": None},
    }
    slide = build_smart_closing_slide(theme, "Portuguese")
    assert slide["slide_type"] == "closing"
    html = slide["html"]
    assert 'data-slide-type="closing"' in html
    assert "background:#0A2540" in html
    assert "color:#FFFFFF" in html.upper() or "color:#fff" in html.lower()
    assert "Obrigado!" in html
    assert "data:image/png;base64,AAAA" in html
    assert "@" not in html


def test_encerramento_sem_tema_ainda_e_legivel():
    html = build_smart_closing_slide(None, "English")["html"]
    assert "background:#0F172A" in html and "Thank you!" in html


def test_regras_de_geracao_pedem_encerramento_dentro_da_contagem():
    for application in (None,):
        block = generation_rules_block(application)
        assert "includes both" in block
        assert "appends the brand closing slide" not in block


def test_requested_count_is_kept_when_the_closing_is_missing():
    """IA-1F, item 1: com 6 pedidos, saem 6; o agradecimento entra no último slide."""
    outline = PresentationOutlineModel(
        slides=[SlideOutlineModel(content=f"# Tema {n}") for n in range(6)]
    )
    ensure_closing_outline(outline, "Portuguese", requested=6)
    assert len(outline.slides) == 6
    assert outline.slides[-1].content.startswith("# Tema 5")
    assert "Obrigado!" in outline.slides[-1].content

    with_kit = PresentationOutlineModel(
        slides=[SlideOutlineModel(content=f"# Tema {n}") for n in range(6)]
    )
    ensure_closing_outline(with_kit, "Portuguese", app_adds_closing=True, requested=6)
    assert len(with_kit.slides) == 5
    assert "Tema 5" in with_kit.slides[-1].content
