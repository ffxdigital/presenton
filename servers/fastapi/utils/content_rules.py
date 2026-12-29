"""Regras de conteúdo dos slides (IA-1F): o que vale para qualquer modo de geração."""

import html as html_module
import math
import re
from typing import Optional

SLIDE_CONTENT_RULES = """Content rules (mandatory):
- Each slide brings a new idea. An indicator or figure appears on only one slide (a final summary may recap it). With little material, say less per slide instead of repeating data.
- Internal notices, page headers, footers and file labels from the source documents (for example "fictitious company", "test data", "confidential draft") never go on the cover or on any slide.
- Chart category names contain only the category name. Variations such as "+31,5%" go in their own card or label beside the chart.
- Value axes of charts with positive data start at zero, with round steps.
- In Portuguese, write every number in Brazilian format: dot for thousands (1.920) and comma for decimals (10,1).
- A headline number (for example "R$ 4,82 mi") always fits on a single line; reduce its font size if needed."""


def closing_rule(n_slides: int, include_title_slide: bool) -> str:
    """O número pedido é o total: capa e encerramento entram na conta."""
    if n_slides < 3 or not include_title_slide:
        return ""
    return (
        f"The total of {n_slides} slides includes cover and closing: slide {n_slides} is the closing slide "
        '(data-slide-type="closing" when writing HTML, a thank-you or next-steps title otherwise). '
        "Never add or drop slides."
    )


WORDS_PER_SLIDE = 250
MIN_AUTO_SLIDES = 5
MAX_AUTO_SLIDES = 20


def slide_count_for_content(content: Optional[str], source_context: Optional[str]) -> int:
    """Sem quantidade pedida, o total acompanha o tamanho do material."""
    words = len((content or "").split()) + len((source_context or "").split())
    return max(MIN_AUTO_SLIDES, min(MAX_AUTO_SLIDES, MIN_AUTO_SLIDES + math.ceil(words / WORDS_PER_SLIDE)))


_HEADLINE_NUMBER = re.compile(
    r"(>)(\s*[+\-−]?(?:(?:R|US)\$|€)?\s*\d[\d.,]*\s*(?:%|mil|mi|bi|milh(?:ão|ões)|k|M)?\s*)(<)"
)
_SCRIPT_BLOCK = re.compile(r"(<script\b.*?</script\b[^>]*>)", re.IGNORECASE | re.DOTALL)


def keep_numbers_on_one_line(html: str) -> str:
    """Troca os espaços de um número de destaque ("R$ 4,82 mi") por espaços que não quebram."""

    def glue(match: re.Match[str]) -> str:
        text = html_module.unescape(match.group(2)).strip()
        if len(text) > 16:
            return match.group(0)
        return match.group(1) + re.sub(r"\s+", "&nbsp;", match.group(2).strip()) + match.group(3)

    parts = _SCRIPT_BLOCK.split(html)
    return "".join(part if index % 2 else _HEADLINE_NUMBER.sub(glue, part) for index, part in enumerate(parts))
