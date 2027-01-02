"""Garantia do slide de encerramento (IA-1D, item 8).

Capa e encerramento são sempre obrigatórios (IA-1C, D1). Pedir no prompt não bastou, então
o app confere o resultado e, se o encerramento faltar, acrescenta um: prefere-se um slide a
mais a perder conteúdo. Nada aqui inventa contato: só agradecimento e próximo passo.
"""

import html as html_module
import re
from typing import Any, Optional

from models.presentation_outline_model import PresentationOutlineModel, SlideOutlineModel

# Palavras de título de um slide de encerramento, nos idiomas do app.
_CLOSING_TITLE = re.compile(
    r"\b(obrigad[oa]s?|agradecimentos?|encerramento|encerrando|fechamento|considera[cç][õo]es finais|"
    r"conclus[ãa]o|conclus[õo]es|pr[óo]ximos? passos?|vamos conversar|perguntas|d[úu]vidas|contato|"
    r"thank you|thanks|closing|conclusion|next steps|questions|q&a|contact us|let'?s talk|"
    r"gracias|agradecimiento|cierre|conclusi[óo]n|pr[óo]ximos pasos|preguntas|"
    r"merci|remerciements|cl[ôo]ture|conclusion|prochaines [ée]tapes|questions)\b",
    re.IGNORECASE,
)
_MARKDOWN_PREFIX = re.compile(r"^[\s#>*_`\-]+")

_MESSAGES = {
    "pt": ("Obrigado!", "Vamos conversar sobre os próximos passos?"),
    "en": ("Thank you!", "Shall we talk about the next steps?"),
    "es": ("¡Gracias!", "¿Hablamos de los próximos pasos?"),
    "fr": ("Merci !", "Parlons des prochaines étapes ?"),
}


def _language_key(language: Optional[str]) -> str:
    value = (language or "").strip().lower()
    if value.startswith(("pt", "port")):
        return "pt"
    if value.startswith(("es", "span", "espa")):
        return "es"
    if value.startswith(("fr", "fren", "fran")):
        return "fr"
    if value.startswith(("en", "engl")):
        return "en"
    return "pt" if "port" in value else "en"


def closing_message(language: Optional[str]) -> tuple[str, str]:
    """Agradecimento e próximo passo no idioma da apresentação."""
    return _MESSAGES[_language_key(language)]


def looks_like_closing(text: Optional[str]) -> bool:
    """O título (ou a primeira linha) de um slide é de encerramento."""
    if not text:
        return False
    for line in text.splitlines():
        cleaned = _MARKDOWN_PREFIX.sub("", line).strip()
        if cleaned:
            return bool(_CLOSING_TITLE.search(cleaned[:80]))
    return False


def outline_has_closing(outline: PresentationOutlineModel) -> bool:
    return bool(outline.slides) and looks_like_closing(outline.slides[-1].content)


def closing_outline_content(language: Optional[str]) -> str:
    """Esboço do slide de encerramento; a IA escreve o conteúdo final a partir dele."""
    thanks, next_step = closing_message(language)
    return f"# {thanks}\n\n- {next_step}"


def ensure_closing_outline(
    outline: PresentationOutlineModel,
    language: Optional[str],
    *,
    app_adds_closing: bool = False,
    requested: Optional[int] = None,
) -> bool:
    """Garante o encerramento no esboço (modo Padrão). Devolve True quando mexeu.

    - Quando o app acrescenta o encerramento do Kit de marca depois, um encerramento da IA no fim
      seria repetido: ele sai do esboço e o do kit (com o logo) vale.
    - Sem kit, falta o encerramento: acrescenta um no fim (um slide a mais).
    """
    if not outline.slides:
        return False
    has_closing = outline_has_closing(outline)
    # IA-1F, item 1: com quantidade pedida, o total não muda.
    full = requested is not None and len(outline.slides) >= requested
    if app_adds_closing:
        if has_closing and len(outline.slides) > 2:
            outline.slides.pop()
            return True
        if not has_closing and full and len(outline.slides) > 2:
            last = outline.slides.pop()
            outline.slides[-1].content += f"\n\n{last.content}"
            return True
        return False
    if has_closing:
        return False
    if full:
        thanks, next_step = closing_message(language)
        outline.slides[-1].content += f"\n\n**{thanks}** {next_step}"
        return True
    outline.slides.append(SlideOutlineModel(content=closing_outline_content(language)))
    return True


def smart_last_is_closing(slides: list[dict[str, Any]]) -> bool:
    if not slides:
        return True
    last = slides[-1]
    return str(last.get("slide_type", "")).casefold() == "closing" or looks_like_closing(last.get("title"))


def build_smart_closing_slide(theme: Any, language: Optional[str]) -> dict[str, str]:
    """Slide de encerramento do modo Inteligente: texto claro sobre fundo escuro ou colorido.

    Usa a cor principal do tema quando existe e escolhe o texto pelo contraste; o logo do kit
    entra quando há um que contraste com o fundo. Acabamento visual fica para a etapa 2.
    """
    from utils.brand_kit import _theme_colors, _theme_font_name, pick_closing_logo

    from utils.text_contrast import readable_text_on

    colors = _theme_colors(theme)
    background = str(colors.get("primary") or "#0F172A")
    foreground = readable_text_on(background)  # IA-1E, item 4: branco quando passa de 4,5:1
    family = _theme_font_name(theme, "heading") or _theme_font_name(theme) or "inherit"
    thanks, next_step = closing_message(language)

    logo_markup = ""
    if isinstance(theme, dict) and isinstance(theme.get("logo"), dict):
        logo = theme["logo"]
        variant, plate = pick_closing_logo(background, logo.get("light"), logo.get("dark"))
        source = logo.get(variant) if variant else None
        if isinstance(source, str) and source:
            base = "background:#FFFFFF;padding:16px 24px;border-radius:12px;" if plate else ""
            logo_markup = (
                f'<img src="{html_module.escape(source, quote=True)}" alt="" '
                f'style="{base}max-height:96px;max-width:320px;object-fit:contain;margin-bottom:40px">'
            )

    safe_family = family.replace("'", "").replace('"', "").replace(";", "")
    section = (
        '<section data-slide-type="closing" data-layout="statement-center" '
        f'data-slide-title="{html_module.escape(thanks, quote=True)}" '
        'class="relative h-[720px] w-[1280px] overflow-hidden" '
        f'style="background:{html_module.escape(background, quote=True)};'
        f"color:{html_module.escape(foreground, quote=True)};"
        f"font-family:'{safe_family}',sans-serif;display:flex;flex-direction:column;"
        'align-items:center;justify-content:center;text-align:center;padding:96px">'
        f"{logo_markup}"
        f'<h1 style="font-size:72px;line-height:1.1;font-weight:700;margin:0">{html_module.escape(thanks)}</h1>'
        f'<p style="font-size:28px;line-height:1.4;margin:24px 0 0;max-width:820px">{html_module.escape(next_step)}</p>'
        "</section>"
    )
    return {
        "title": thanks,
        "html": section,
        "speaker_note": "",
        "slide_type": "closing",
    }
