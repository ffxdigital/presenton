"""Validation helpers for building a presentation from caller-supplied JSON.

The "from JSON" flow skips the LLM: the caller picks a layout per slide and
sends the slide ``content`` itself. Each ``content`` must satisfy the layout's
JSON schema, the same schema the generation flow asks the LLM to follow.
"""

from copy import deepcopy
from typing import Any, Iterable, Optional

from fastapi import HTTPException
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

from models.create_presentation_from_json import FromJsonSlide
from templates.presentation_layout import PresentationLayoutModel

# Resolved asset URLs are produced by the server (from ``image_prompt`` /
# ``icon_query``), so a caller must not be forced to supply them. Only the
# ``required`` list is relaxed: a layout that does not list the field (most
# bundled templates set ``additionalProperties: false``) still rejects it.
ASSET_URL_FIELDS = ("image_url", "icon_url", "__image_url__", "__icon_url__")


def _drop_asset_url_requirements(node: Any) -> None:
    if isinstance(node, dict):
        required = node.get("required")
        if isinstance(required, list):
            node["required"] = [
                field for field in required if field not in ASSET_URL_FIELDS
            ]
        for value in node.values():
            _drop_asset_url_requirements(value)
    elif isinstance(node, list):
        for item in node:
            _drop_asset_url_requirements(item)


def layout_content_schema(json_schema: dict) -> dict:
    """Schema a caller's slide content is validated against."""
    schema = deepcopy(json_schema)
    _drop_asset_url_requirements(schema)
    return schema


def layout_schema_listing(layout_model: PresentationLayoutModel) -> list[dict]:
    """Per-layout ``{id, name, description, json_schema}`` for API clients."""
    return [
        {
            "id": layout.id,
            "name": layout.name,
            "description": layout.description,
            "json_schema": layout_content_schema(layout.json_schema),
        }
        for layout in layout_model.slides
    ]


def _error(loc: Iterable[Any], msg: str, error_type: str) -> dict:
    return {"loc": list(loc), "msg": msg, "type": error_type}


def validate_from_json_slides(
    slides: list[FromJsonSlide],
    layout_model: PresentationLayoutModel,
    *,
    max_slides: Optional[int] = None,
) -> None:
    """Raise a 422 (FastAPI validation shape) listing every problem found."""
    if max_slides is not None and len(slides) > max_slides:
        raise HTTPException(
            status_code=400,
            detail=f"Number of slides cannot be greater than {max_slides}",
        )

    layouts = {layout.id: layout for layout in layout_model.slides}
    errors: list[dict] = []
    seen_ids: dict[str, int] = {}

    for index, slide in enumerate(slides):
        base = ["body", "slides", index]

        if slide.id is not None:
            key = str(slide.id)
            if key in seen_ids:
                errors.append(
                    _error(
                        [*base, "id"],
                        f"Duplicate slide id (also used by slide {seen_ids[key]})",
                        "value_error.duplicate",
                    )
                )
            seen_ids[key] = index

        layout = layouts.get(slide.layout)
        if layout is None:
            errors.append(
                _error(
                    [*base, "layout"],
                    f"Unknown layout '{slide.layout}'. "
                    f"Available layouts: {', '.join(sorted(layouts))}",
                    "value_error.unknown_layout",
                )
            )
            continue

        schema = layout_content_schema(layout.json_schema)
        try:
            Draft202012Validator.check_schema(schema)
        except SchemaError:
            # A template whose own schema is broken cannot be checked; the
            # layout stays usable rather than failing every caller.
            continue
        validator = Draft202012Validator(schema)

        for violation in sorted(
            validator.iter_errors(slide.content), key=lambda e: list(e.path)
        ):
            errors.append(
                _error(
                    [*base, "content", *violation.absolute_path],
                    violation.message,
                    f"schema_error.{violation.validator}",
                )
            )

    if errors:
        raise HTTPException(status_code=422, detail=errors)
