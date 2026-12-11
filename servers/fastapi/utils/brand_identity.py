"""Mantém o nome e o slogan da marca iguais em todos os slides gerados.

Templates como os da Rainha do PPT têm campos ``brand_name`` e
``brand_tagline`` em todo layout. Cada slide é gerado por uma chamada
separada ao LLM, então sem coordenação a marca mudaria de slide para slide
("Obra em Foco", "Gestão de Obras"…). O nome do Kit de Marca, quando há,
vale para todos; o que não vier do kit é fixado pelo primeiro slide que o
escrever e repetido nos seguintes.
"""

from __future__ import annotations

from typing import Any, Optional

from utils.brand_kit import BRAND_NAME_KEY

BRAND_IDENTITY_FIELDS = ("brand_name", "brand_tagline")


def brand_identity_from_theme(theme: Any) -> dict[str, str]:
    """Valores fixados pelo Kit de Marca (hoje, só o nome)."""

    if not isinstance(theme, dict) or theme.get("source") != "brand_kit":
        return {}
    name = theme.get(BRAND_NAME_KEY)
    if isinstance(name, str) and name.strip():
        return {"brand_name": name.strip()}
    return {}


def _first_values(node: Any, found: dict[str, str]) -> None:
    if isinstance(node, dict):
        for key, value in node.items():
            if (
                key in BRAND_IDENTITY_FIELDS
                and key not in found
                and isinstance(value, str)
                and value.strip()
            ):
                found[key] = value
            else:
                _first_values(value, found)
    elif isinstance(node, list):
        for item in node:
            _first_values(item, found)


def brand_field_limits(schema: Any) -> dict[str, int]:
    """``maxLength`` de cada campo de marca no esquema do layout (o menor achado)."""

    limits: dict[str, int] = {}

    def visit(node: Any) -> None:
        if isinstance(node, dict):
            properties = node.get("properties")
            if isinstance(properties, dict):
                for key in BRAND_IDENTITY_FIELDS:
                    spec = properties.get(key)
                    limit = spec.get("maxLength") if isinstance(spec, dict) else None
                    if isinstance(limit, int) and not isinstance(limit, bool) and limit > 0:
                        limits[key] = min(limit, limits.get(key, limit))
            for value in node.values():
                visit(value)
        elif isinstance(node, list):
            for item in node:
                visit(item)

    visit(schema)
    return limits


def fit_to_limit(value: str, limit: Optional[int]) -> str:
    """Encurta no limite da caixa, de preferência numa fronteira de palavra."""

    if not limit or len(value) <= limit:
        return value
    cut = value[:limit].rstrip()
    if value[limit].isspace():
        return cut
    boundary = cut.rfind(" ")
    if boundary > 0:
        cut = cut[:boundary]
    return cut.rstrip(" ,;:-–—") or value[:limit]


def _replace_values(
    node: Any, identity: dict[str, str], limits: dict[str, int]
) -> Any:
    if isinstance(node, dict):
        return {
            key: (
                fit_to_limit(identity[key], limits.get(key))
                if key in identity and isinstance(value, str)
                else _replace_values(value, identity, limits)
            )
            for key, value in node.items()
        }
    if isinstance(node, list):
        return [_replace_values(item, identity, limits) for item in node]
    return node


class BrandIdentity:
    """Aplica, em ordem de slide, a mesma marca a todo conteúdo gerado."""

    def __init__(self, theme: Any = None, initial: Optional[dict[str, str]] = None):
        self.values: dict[str, str] = dict(brand_identity_from_theme(theme))
        for key, value in (initial or {}).items():
            self.values.setdefault(key, value)

    def apply(self, content: Any, schema: Any = None) -> Any:
        """Fixa os valores ainda não conhecidos e repete os conhecidos.

        Com o ``schema`` do layout, o valor repetido é encurtado ao ``maxLength``
        do campo: o nome do kit (ou o do primeiro slide) pode ser maior que a
        caixa de outro layout.
        """

        first: dict[str, str] = {}
        _first_values(content, first)
        for key, value in first.items():
            self.values.setdefault(key, value)
        if not self.values:
            return content
        return _replace_values(content, self.values, brand_field_limits(schema))
