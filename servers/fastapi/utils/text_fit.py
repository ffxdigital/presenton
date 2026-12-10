"""Confere se cada palavra gerada cabe na largura da caixa de texto do layout.

O limite de caracteres do template (``max_length``) não basta em caixas
pequenas: num círculo de 43 px com Montserrat 12,4 px, "R1" cabe e "Adesão"
(46 px) não; o editor quebra a palavra no meio ("Ades" / "ão"). A medida usa o
arquivo de fonte do próprio template quando existe e, sem ele, a mesma
estimativa de largura por caractere dos conversores de template.

Só aponta palavras que não cabem numa linha (e fragmentos hifenizados que o
modelo deixa para "caber"): é o que quebra visualmente. Texto que ocupa mais
linhas do que a caixa comporta fica de fora, porque o editor reduz a fonte.
"""

from __future__ import annotations

import logging
import os
import re
from functools import lru_cache
from typing import Any, Callable, Iterable, Optional

from utils.asset_directory_utils import resolve_app_path_to_filesystem

LOGGER = logging.getLogger(__name__)

REFERENCE_SIZE = 100
# Os templates trazem só o peso regular; o negrito é cerca de 6% mais largo.
BOLD_WIDTH_FACTOR = 1.06
# Mesma estimativa de ``certified_generation._estimated_text_character_width``.
FALLBACK_CHAR_WIDTH = 0.58
FALLBACK_BOLD_CHAR_WIDTH = 0.62
# Folga entre a medida do Pillow e o desenho no editor. Calibrada no slide em
# que o defeito apareceu (círculo de 43,5 px): "Dados" (42 px medidos) coube,
# "Escopo" (48 px) e "Adesão" (49 px) quebraram. Com 4% + 1 px, os textos de
# exemplo dos 60+ templates (87 mil palavras) quase nunca são apontados.
WIDTH_TOLERANCE_RATIO = 1.04
WIDTH_TOLERANCE_PX = 1.0
_HYPHEN_ENDINGS = ("-", "‑", "­")
_WORD_SPLIT_RE = re.compile(r"\s+")


@lru_cache(maxsize=64)
def _load_font(path: str):
    try:
        from PIL import ImageFont

        return ImageFont.truetype(path, REFERENCE_SIZE)
    except Exception:  # fonte ilegível: cai na estimativa
        LOGGER.warning("Could not load template font for text fit: %s", path)
        return None


class FontMeasurer:
    """Mede palavras com as fontes do template (``{família: url}``)."""

    def __init__(self, font_map: Optional[dict[str, str]] = None):
        self._paths: dict[str, str] = {}
        for family, url in (font_map or {}).items():
            if not isinstance(family, str) or not isinstance(url, str):
                continue
            path = resolve_app_path_to_filesystem(url)
            if not path and os.path.isabs(url) and os.path.isfile(url):
                path = url
            if path:
                self._paths[family.casefold()] = path

    def word_width(
        self,
        word: str,
        *,
        family: Optional[str],
        size: float,
        bold: bool,
        letter_spacing: float = 0.0,
    ) -> float:
        path = self._paths.get(family.casefold()) if isinstance(family, str) else None
        font = _load_font(path) if path else None
        if font is not None:
            width = font.getlength(word) * size / REFERENCE_SIZE
            if bold:
                width *= BOLD_WIDTH_FACTOR
        else:
            ratio = FALLBACK_BOLD_CHAR_WIDTH if bold else FALLBACK_CHAR_WIDTH
            width = len(word) * size * ratio
        return max(0.0, width + letter_spacing * len(word))


def _number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if value > 0 else None


def _letter_spacing(value: Any) -> float:
    # Espaçamento negativo (comum em títulos grandes) também conta.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0.0
    return float(value)


def _text_elements(node: Any) -> Iterable[dict[str, Any]]:
    if isinstance(node, dict):
        if node.get("type") == "text":
            yield node
        for value in node.values():
            yield from _text_elements(value)
    elif isinstance(node, list):
        for item in node:
            yield from _text_elements(item)


def _run_text(run: dict[str, Any]) -> str:
    return str(run.get("text") or "")


def _element_errors(element: dict[str, Any], measurer: FontMeasurer) -> list[str]:
    name = element.get("name")
    width = _number((element.get("size") or {}).get("width"))
    runs = [run for run in element.get("runs") or [] if isinstance(run, dict)]
    if element.get("decorative") is not False or not name or width is None or not runs:
        return []

    base_font = element.get("font") or {}
    problems: list[str] = []
    for run in runs:
        font = {**base_font, **(run.get("font") or {})}
        size = _number(font.get("size"))
        # Caixa mais estreita que a própria fonte não é limite de quebra: o
        # editor desenha o texto sem embrulhar (visto em números de 4 px).
        if size is None or width < size:
            continue
        for word in _WORD_SPLIT_RE.split(_run_text(run).strip()):
            if len(word) < 2:  # um caractere só não tem onde quebrar
                continue
            if word.endswith(_HYPHEN_ENDINGS) or "­" in word:
                problems.append(
                    f'{name}: "{word}" is a word fragment broken with a hyphen; '
                    "write whole words that fit the box instead of splitting them"
                )
                continue
            measured = measurer.word_width(
                word,
                family=font.get("family"),
                size=size,
                bold=font.get("bold") is True,
                letter_spacing=_letter_spacing(font.get("letter_spacing")),
            )
            if measured > width * WIDTH_TOLERANCE_RATIO + WIDTH_TOLERANCE_PX:
                problems.append(
                    f'{name}: the word "{word}" is {measured:.0f}px wide but its '
                    f"box is only {width:.0f}px, so it would break in the middle; "
                    "use a shorter word or a common abbreviation with the same meaning"
                )
    return problems


def text_fit_errors(ui: Any, measurer: FontMeasurer) -> list[str]:
    """Erros de encaixe das palavras de um slide já montado (ui com conteúdo)."""

    errors: list[str] = []
    seen: set[str] = set()
    for element in _text_elements(ui):
        for problem in _element_errors(element, measurer):
            if problem not in seen:
                seen.add(problem)
                errors.append(problem)
    return errors


def slide_text_fit_validator(
    build_ui: Callable[[dict], Any],
    font_map: Optional[dict[str, str]],
) -> Callable[[dict], list[str]]:
    """Validador para o laço de correção: monta o slide e mede as palavras."""

    measurer = FontMeasurer(font_map)

    def validate(content: dict) -> list[str]:
        try:
            ui = build_ui(content)
        except Exception:
            LOGGER.warning("Text fit check skipped: could not build slide UI", exc_info=True)
            return []
        return text_fit_errors(ui, measurer) if ui else []

    return validate
