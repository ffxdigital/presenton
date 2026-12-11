"""Regressão: nome da marca diferente em cada slide gerado.

Em 2026-12-10, com o template "Status Report De Projeto Índigo", cada slide
saiu com uma marca inventada diferente ("Cooperativa Agrícola", "Obra em
Foco", "Construção em Foco", "Gestão de Obras"), porque cada slide é gerado
por uma chamada separada ao LLM. Agora o nome do Kit de Marca vale para
todos e, sem kit, o primeiro valor escrito é repetido nos slides seguintes.
"""

from utils.brand_identity import BrandIdentity, brand_identity_from_theme
from utils.brand_kit import BRAND_NAME_KEY


def _slide(name, tagline=None, footer="Rodapé"):
    content = {
        "background_canvas": {"brand_name": name, "footer_text": footer},
        "hero": {"title": "Título"},
    }
    if tagline is not None:
        content["background_canvas"]["brand_tagline"] = tagline
    return content


def test_first_generated_brand_name_is_repeated_on_later_slides():
    identity = BrandIdentity()

    first = identity.apply(_slide("Cooperativa Agrícola", footer="A"))
    second = identity.apply(_slide("Obra em Foco", footer="B"))
    third = identity.apply(_slide("Gestão de Obras", footer="C"))

    names = [s["background_canvas"]["brand_name"] for s in (first, second, third)]
    assert names == ["Cooperativa Agrícola"] * 3
    # Rodapé e demais campos continuam próprios de cada slide.
    footers = [s["background_canvas"]["footer_text"] for s in (first, second, third)]
    assert footers == ["A", "B", "C"]


def test_brand_kit_name_wins_over_generated_names():
    theme = {"source": "brand_kit", BRAND_NAME_KEY: "Acme Cooperativa", "data": {}}
    identity = BrandIdentity(theme)

    first = identity.apply(_slide("Obra em Foco", tagline="Construindo juntos"))
    second = identity.apply(_slide("Gestão de Obras", tagline="Outro slogan"))

    for slide in (first, second):
        assert slide["background_canvas"]["brand_name"] == "Acme Cooperativa"
        # O kit não tem slogan: vale o primeiro gerado.
        assert slide["background_canvas"]["brand_tagline"] == "Construindo juntos"


def test_slide_without_brand_fields_is_unchanged_and_does_not_reset_identity():
    identity = BrandIdentity()
    identity.apply(_slide("Marca Um"))

    plain = {"hero": {"title": "Sem marca"}, "__speaker_note__": "Nota"}
    assert identity.apply(plain) == plain
    assert identity.apply(_slide("Marca Dois"))["background_canvas"]["brand_name"] == "Marca Um"


def test_brand_fields_inside_lists_are_unified():
    identity = BrandIdentity()
    identity.apply({"cards": [{"brand_name": "Primeira"}]})

    result = identity.apply({"cards": [{"brand_name": "Outra"}, {"brand_name": "Mais"}]})

    assert [card["brand_name"] for card in result["cards"]] == ["Primeira", "Primeira"]


def test_theme_without_kit_name_falls_back_to_generated_name():
    assert brand_identity_from_theme({"source": "brand_kit", "data": {}}) == {}
    assert brand_identity_from_theme({"source": "template", BRAND_NAME_KEY: "X"}) == {}
    assert brand_identity_from_theme(None) == {}


def test_brand_theme_payload_carries_the_kit_name():
    from utils.brand_kit import brand_theme_payload, build_brand_theme, BrandColors

    theme, _ = build_brand_theme(BrandColors(primary="#123456"), None)

    assert brand_theme_payload(theme, "  Acme  ")[BRAND_NAME_KEY] == "Acme"
    assert BRAND_NAME_KEY not in brand_theme_payload(theme, "")


# --- limite do campo (2026-12-11) -----------------------------------------------

from utils.brand_identity import brand_field_limits, fit_to_limit

LAYOUT_SCHEMA = {
    "type": "object",
    "properties": {
        "background_canvas": {
            "type": "object",
            "properties": {
                "brand_name": {"type": "string", "maxLength": 16},
                "footer_text": {"type": "string", "maxLength": 80},
            },
        }
    },
}


def test_field_limits_come_from_the_layout_schema():
    assert brand_field_limits(LAYOUT_SCHEMA) == {"brand_name": 16}
    assert brand_field_limits(None) == {}


def test_long_brand_name_is_shortened_at_a_word_boundary():
    assert fit_to_limit("Cooperativa Agrícola Vale Verde", 16) == "Cooperativa"
    assert fit_to_limit("Cooperativa Agrícola", 20) == "Cooperativa Agrícola"
    assert fit_to_limit("Supercalifragilístico", 10) == "Supercalif"
    assert fit_to_limit("Acme Corp", None) == "Acme Corp"


def test_brand_kit_name_longer_than_the_field_is_shortened_per_layout():
    theme = {"source": "brand_kit", BRAND_NAME_KEY: "Cooperativa Agrícola Vale Verde", "data": {}}
    identity = BrandIdentity(theme)

    short = identity.apply(_slide("x"), LAYOUT_SCHEMA)
    roomy = identity.apply(_slide("x"))

    assert short["background_canvas"]["brand_name"] == "Cooperativa"
    # Sem esquema (ou campo maior), o nome do kit vai inteiro.
    assert roomy["background_canvas"]["brand_name"] == "Cooperativa Agrícola Vale Verde"
