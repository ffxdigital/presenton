"""Cor do texto pela cor do bloco (IA-1E, item 4).

O modelo às vezes escreve texto escuro sobre cartão azul ou vermelho (e o contrário). Depois
que o HTML do slide chega, este passo confere cada trecho de texto contra a cor do bloco onde
ele está e, quando o contraste fica abaixo de 4,5:1, troca só a cor do texto: branco quando o
branco passa, escuro quando não passa. Não é redesenho: layout, fonte e fundo ficam como vieram.

Só entram fundos que dá para conhecer sem renderizar: cor sólida em ``style`` (``background``,
``background-color``) e as classes ``bg-[#hex]``, ``bg-white`` e ``bg-black``. Degradê, imagem,
variável CSS e transparência são ignorados (o fundo vale como desconhecido e nada muda).
"""

import re
from html.parser import HTMLParser
from typing import Optional

from templates.v2.theme import contrast_ratio

MIN_TEXT_CONTRAST = 4.5
LIGHT_TEXT = "#FFFFFF"
DARK_TEXT = "#0F172A"

_VOID_TAGS = frozenset(
    {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
)
_SKIP_TEXT_TAGS = frozenset({"script", "style", "svg", "canvas", "noscript", "template"})
_NAMED = {"white": "#FFFFFF", "black": "#000000"}
_HEX = re.compile(r"#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")
_RGB = re.compile(r"rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)", re.I)
_STYLE_ATTR = re.compile(r"""\bstyle\s*=\s*(["'])(.*?)\1""", re.I | re.S)
_CLASS_ATTR = re.compile(r"""\bclass\s*=\s*(["'])(.*?)\1""", re.I | re.S)
_COLOR_DECL = re.compile(r"(?<![\w-])color\s*:[^;]*;?", re.I)
_BG_CLASS = re.compile(r"^bg-(?:\[(#[0-9a-fA-F]{3,8})\]|(white|black))$")
_TEXT_CLASS = re.compile(r"^text-(?:\[(#[0-9a-fA-F]{3,8})\]|(white|black))$")


def _opaque_hex(value: str) -> Optional[str]:
    """``#RRGGBB`` de uma cor opaca (hex, rgb() ou white/black); None se for outra coisa."""
    value = value.strip()
    if value.lower() in _NAMED:
        return _NAMED[value.lower()]
    match = _HEX.fullmatch(value)
    if match:
        digits = match.group(1)
        if len(digits) == 3:
            return "#" + "".join(ch * 2 for ch in digits).upper()
        if len(digits) == 8:
            if int(digits[6:], 16) < 250:
                return None
            digits = digits[:6]
        return "#" + digits.upper()
    match = _RGB.fullmatch(value)
    if match:
        alpha = match.group(4)
        if alpha is not None:
            number = float(alpha.rstrip("%")) / (100 if alpha.endswith("%") else 1)
            if number < 0.98:
                return None
        red, green, blue = (int(match.group(i)) for i in (1, 2, 3))
        if max(red, green, blue) > 255:
            return None
        return f"#{red:02X}{green:02X}{blue:02X}"
    return None


def _declarations(style: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for part in style.split(";"):
        name, sep, value = part.partition(":")
        if sep:
            result[name.strip().lower()] = value.strip()
    return result


def _own_colors(attributes: str) -> tuple[Optional[str], Optional[str]]:
    """``(fundo, texto)`` declarados no próprio elemento; o ``style`` vence as classes."""
    background: Optional[str] = None
    text: Optional[str] = None
    classes = _CLASS_ATTR.search(attributes)
    for name in (classes.group(2).split() if classes else []):
        if ":" in name:  # variantes (md:, hover:) não valem para o slide parado
            continue
        bg = _BG_CLASS.match(name)
        if bg:
            background = _opaque_hex(bg.group(1) or bg.group(2))
        fg = _TEXT_CLASS.match(name)
        if fg:
            text = _opaque_hex(fg.group(1) or fg.group(2))
    style = _STYLE_ATTR.search(attributes)
    if style:
        declared = _declarations(style.group(2))
        if "color" in declared:
            text = _opaque_hex(declared["color"]) or text
        for key in ("background-color", "background"):
            value = declared.get(key)
            if value is None:
                continue
            if "gradient" in value.lower() or "url(" in value.lower():
                background = None
            else:
                token = value.split()[0] if value.split() else ""
                background = _opaque_hex(value) or _opaque_hex(token)
    return background, text


def readable_text_on(background: str) -> str:
    """Branco quando passa de 4,5:1; senão o escuro (ou o que tiver mais contraste)."""
    if contrast_ratio(LIGHT_TEXT, background) >= MIN_TEXT_CONTRAST:
        return LIGHT_TEXT
    if contrast_ratio(DARK_TEXT, background) >= MIN_TEXT_CONTRAST:
        return DARK_TEXT
    return max((LIGHT_TEXT, DARK_TEXT), key=lambda color: contrast_ratio(color, background))


def _dark_on_dark_block(color: str, background: str) -> bool:
    """Texto mais escuro que o bloco quando o branco já passa de 4,5:1: o bloco é escuro ou saturado
    (azul ou vermelho de marca) e a regra é texto claro, mesmo que o escuro também passe raspando."""
    if contrast_ratio(LIGHT_TEXT, background) < MIN_TEXT_CONTRAST:
        return False
    return contrast_ratio(color, LIGHT_TEXT) > contrast_ratio(background, LIGHT_TEXT)


class _Frame:
    __slots__ = ("tag", "background", "color", "start", "text", "fixed")

    def __init__(self, tag: str, background: Optional[str], color: Optional[str], start: int, text: str):
        self.tag = tag
        self.background = background
        self.color = color
        self.start = start
        self.text = text
        self.fixed = False


class _Scanner(HTMLParser):
    def __init__(self, source: str):
        super().__init__(convert_charrefs=False)
        self.source = source
        self._lines = [0]
        for index, char in enumerate(source):
            if char == "\n":
                self._lines.append(index + 1)
        self.stack: list[_Frame] = []
        self.edits: list[tuple[int, str, str]] = []  # (início, texto da tag, cor nova)
        self._skip = 0

    def _offset(self) -> int:
        line, column = self.getpos()
        return self._lines[line - 1] + column

    def handle_starttag(self, tag, attrs):
        text = self.get_starttag_text() or ""
        if tag in _VOID_TAGS:
            return
        background, color = _own_colors(text)
        self.stack.append(_Frame(tag, background, color, self._offset(), text))
        if tag in _SKIP_TEXT_TAGS:
            self._skip += 1

    def handle_startendtag(self, tag, attrs):
        return

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index].tag == tag:
                for frame in self.stack[index:]:
                    if frame.tag in _SKIP_TEXT_TAGS:
                        self._skip -= 1
                del self.stack[index:]
                return

    def handle_data(self, data):
        if self._skip or not data.strip() or not self.stack:
            return
        frame = self.stack[-1]
        if frame.fixed:
            return
        background = next((f.background for f in reversed(self.stack) if f.background), None)
        if background is None:
            return
        color = next((f.color for f in reversed(self.stack) if f.color), "#000000")
        fixed = readable_text_on(background)
        if contrast_ratio(color, background) >= MIN_TEXT_CONTRAST and not _dark_on_dark_block(color, background):
            return
        frame.fixed = True
        frame.color = fixed
        self.edits.append((frame.start, frame.text, fixed))


def _with_color(tag_text: str, color: str) -> str:
    style = _STYLE_ATTR.search(tag_text)
    if style:
        body = _COLOR_DECL.sub("", style.group(2)).strip().rstrip(";")
        merged = f"{body};color:{color}" if body else f"color:{color}"
        quote = style.group(1)
        return tag_text[: style.start()] + f"style={quote}{merged}{quote}" + tag_text[style.end():]
    closing = "/>" if tag_text.endswith("/>") else ">"
    head = tag_text[: -len(closing)].rstrip()
    return f'{head} style="color:{color}"{closing}'


def ensure_text_contrast(html: str) -> str:
    """Corrige a cor do texto que não tem 4,5:1 contra o bloco onde está; o resto fica igual."""
    if not html or "<" not in html:
        return html
    scanner = _Scanner(html)
    try:
        scanner.feed(html)
        scanner.close()
    except Exception:  # HTML quebrado do modelo nunca pode derrubar a geração
        return html
    result = html
    for start, tag_text, color in sorted(scanner.edits, reverse=True):
        if result[start : start + len(tag_text)] != tag_text:
            continue
        result = result[:start] + _with_color(tag_text, color) + result[start + len(tag_text):]
    return result
