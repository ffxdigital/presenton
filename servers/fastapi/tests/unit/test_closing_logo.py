"""IA-1J: o logo do encerramento contrasta com o fundo."""

import pytest

from utils.brand_kit import pick_closing_logo
from utils.closing_slide import build_smart_closing_slide


@pytest.mark.parametrize(
    "background,light,dark,expected",
    [
        ("#00B9C6", "escuro.png", "branco.png", ("dark", False)),
        ("#0B2742", "escuro.png", None, ("light", True)),
        ("#F6F8FC", "escuro.png", "branco.png", ("light", False)),
        ("#0B2742", None, None, (None, False)),
    ],
)
def test_pick_closing_logo(background, light, dark, expected):
    assert pick_closing_logo(background, light, dark) == expected


def test_smart_closing_puts_dark_only_logo_on_a_light_base():
    theme = {"data": {"colors": {"primary": "#00B9C6"}}, "logo": {"light": "/l.png"}}
    html = build_smart_closing_slide(theme, "Portuguese")["html"]
    assert "background:#FFFFFF" in html
