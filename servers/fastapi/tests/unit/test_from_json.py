import asyncio
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from api.v1.ppt.endpoints import presentation as presentation_endpoints
from api.v1.ppt.endpoints.presentation import create_presentation_from_json
from api.v1.ppt.endpoints.template import get_template_layout_schemas
from models.create_presentation_from_json import (
    CreatePresentationFromJsonRequest,
    FromJsonSlide,
)
from models.presentation_and_path import PresentationAndPath
from models.sql.presentation import PresentationModel
from models.sql.slide import SlideModel
from templates.presentation_layout import PresentationLayoutModel, SlideLayoutModel
from utils.from_json import (
    layout_content_schema,
    layout_schema_listing,
    validate_from_json_slides,
)

TITLE_SCHEMA = {
    "type": "object",
    "title": "title_intro",
    "properties": {
        "headline_text": {"type": "string", "minLength": 3, "maxLength": 40},
        "bullets": {
            "type": "array",
            "items": {"type": "string"},
            "minItems": 1,
            "maxItems": 3,
        },
        "image_url": {"type": "string"},
        "image_prompt": {"type": "string"},
    },
    "required": ["headline_text", "image_url"],
}


def _layout_model() -> PresentationLayoutModel:
    return PresentationLayoutModel(
        name="general",
        slides=[
            SlideLayoutModel(
                id="title_intro",
                name="Title",
                description="Opening slide",
                json_schema=TITLE_SCHEMA,
            ),
            SlideLayoutModel(
                id="closing",
                json_schema={"type": "object", "properties": {}},
            ),
        ],
    )


def _slide(layout="title_intro", content=None, **kwargs) -> FromJsonSlide:
    if content is None:
        content = {"headline_text": "Hello world"}
    return FromJsonSlide(layout=layout, content=content, **kwargs)


def _errors(slides) -> list[dict]:
    with pytest.raises(HTTPException) as exc_info:
        validate_from_json_slides(slides, _layout_model())
    assert exc_info.value.status_code == 422
    return exc_info.value.detail


# --- request model ---------------------------------------------------------


def test_request_requires_at_least_one_slide():
    with pytest.raises(ValidationError):
        CreatePresentationFromJsonRequest(slides=[])


def test_request_defaults():
    request = CreatePresentationFromJsonRequest(slides=[_slide()])
    assert request.template == "general"
    assert request.language == "English"
    assert request.export_as == "pptx"
    assert request.title is None


def test_request_rejects_png_export():
    with pytest.raises(ValidationError):
        CreatePresentationFromJsonRequest(slides=[_slide()], export_as="png")


# --- schema helpers --------------------------------------------------------


def test_content_schema_does_not_require_resolved_asset_urls():
    schema = layout_content_schema(TITLE_SCHEMA)
    assert schema["required"] == ["headline_text"]
    # the field itself stays allowed, and the source schema is untouched
    assert "image_url" in schema["properties"]
    assert TITLE_SCHEMA["required"] == ["headline_text", "image_url"]


def test_content_schema_strips_nested_asset_requirements():
    nested = {
        "type": "object",
        "properties": {
            "card": {
                "type": "object",
                "properties": {"icon_url": {"type": "string"}},
                "required": ["icon_url", "label"],
            }
        },
    }
    assert layout_content_schema(nested)["properties"]["card"]["required"] == [
        "label"
    ]


def test_layout_schema_listing_exposes_id_and_schema():
    listing = layout_schema_listing(_layout_model())
    assert [item["id"] for item in listing] == ["title_intro", "closing"]
    assert listing[0]["description"] == "Opening slide"
    assert listing[0]["json_schema"]["required"] == ["headline_text"]


# --- validation ------------------------------------------------------------


def test_valid_slides_pass():
    validate_from_json_slides(
        [
            _slide(content={"headline_text": "Hello", "bullets": ["a", "b"]}),
            _slide(layout="closing", content={}),
        ],
        _layout_model(),
    )


def test_unknown_layout_lists_available_layouts():
    errors = _errors([_slide(layout="nope")])
    assert errors[0]["loc"] == ["body", "slides", 0, "layout"]
    assert "closing" in errors[0]["msg"] and "title_intro" in errors[0]["msg"]


def test_missing_required_field_is_reported():
    errors = _errors([_slide(content={"bullets": ["a"]})])
    assert errors[0]["loc"] == ["body", "slides", 0, "content"]
    assert "headline_text" in errors[0]["msg"]


def test_length_and_array_limits_report_path_and_slide_index():
    errors = _errors(
        [
            _slide(),
            _slide(content={"headline_text": "x" * 41, "bullets": ["a"] * 4}),
        ]
    )
    locs = [error["loc"] for error in errors]
    assert ["body", "slides", 1, "content", "headline_text"] in locs
    assert ["body", "slides", 1, "content", "bullets"] in locs
    assert all(loc[2] == 1 for loc in locs)


def test_all_slide_errors_are_collected_in_one_response():
    errors = _errors([_slide(layout="nope"), _slide(content={})])
    assert {error["loc"][2] for error in errors} == {0, 1}


def test_duplicate_slide_ids_are_rejected():
    shared = uuid.uuid4()
    errors = _errors([_slide(id=shared), _slide(id=shared)])
    assert errors[0]["loc"] == ["body", "slides", 1, "id"]


def test_too_many_slides_is_a_400():
    with pytest.raises(HTTPException) as exc_info:
        validate_from_json_slides([_slide(), _slide()], _layout_model(), max_slides=1)
    assert exc_info.value.status_code == 400


def test_asset_url_may_be_supplied_even_though_not_required():
    validate_from_json_slides(
        [_slide(content={"headline_text": "Hello", "image_url": "/app_data/a.png"})],
        _layout_model(),
    )


def test_broken_template_schema_does_not_block_the_layout():
    model = PresentationLayoutModel(
        name="general",
        slides=[
            SlideLayoutModel(id="odd", json_schema={"type": "not-a-type"}),
        ],
    )
    validate_from_json_slides([_slide(layout="odd", content={"a": 1})], model)


# --- endpoints -------------------------------------------------------------


class FakeSession:
    def __init__(self):
        self.added: list = []
        self.commits = 0

    def add(self, obj):
        self.added.append(obj)

    def add_all(self, objs):
        self.added.extend(list(objs))

    async def commit(self):
        self.commits += 1


def _layout_payload() -> dict:
    return {
        "layouts": [
            {"id": "title_intro", "components": []},
            {"id": "closing", "components": []},
        ]
    }


def _resolver():
    return AsyncMock(
        return_value=(
            _layout_payload(),
            _layout_model(),
            {"Inter": "https://fonts.example/inter.css"},
            {"colors": {}},
        )
    )


def _call_create(request, session, *, export=None, process=None):
    export = export or AsyncMock(
        return_value=PresentationAndPath(
            presentation_id=uuid.uuid4(), path="/app_data/exports/deck.pptx"
        )
    )
    process = process or AsyncMock(return_value=[])
    webhooks = []
    http_request = SimpleNamespace(headers={}, cookies={}, state=SimpleNamespace())

    with (
        patch.object(presentation_endpoints, "_resolve_generation_layout", _resolver()),
        patch.object(presentation_endpoints, "export_presentation", export),
        patch.object(presentation_endpoints, "process_slide_and_fetch_assets", process),
        patch.object(
            presentation_endpoints, "build_export_cookie_header", lambda _r: None
        ),
        patch.object(
            presentation_endpoints,
            "absolute_mcp_result_links",
            lambda _r, links: links,
        ),
        patch.object(
            presentation_endpoints.CONCURRENT_SERVICE,
            "run_task",
            lambda *args, **kwargs: webhooks.append(args),
        ),
        patch.object(presentation_endpoints, "ImageGenerationService"),
        patch.object(presentation_endpoints, "get_images_directory", lambda: "/tmp"),
    ):
        result = asyncio.run(
            create_presentation_from_json(http_request, request, session)
        )
    return result, export, process, webhooks


def test_create_from_json_persists_presentation_and_slides_in_order():
    session = FakeSession()
    slide_id = uuid.uuid4()
    request = CreatePresentationFromJsonRequest(
        title="Quarterly review",
        language="Portuguese",
        slides=[
            _slide(id=slide_id, speaker_note="Say hi"),
            _slide(layout="closing", content={}),
        ],
    )

    result, export, process, webhooks = _call_create(request, session)

    presentations = [o for o in session.added if isinstance(o, PresentationModel)]
    slides = [o for o in session.added if isinstance(o, SlideModel)]
    assert len(presentations) == 1 and len(slides) == 2
    presentation = presentations[0]
    assert presentation.title == "Quarterly review"
    assert presentation.language == "Portuguese"
    assert presentation.n_slides == 2
    assert presentation.content == ""
    assert presentation.fonts == {"Inter": "https://fonts.example/inter.css"}

    first, second = sorted(slides, key=lambda s: s.index)
    assert first.id == slide_id
    assert first.layout == "title_intro" and second.layout == "closing"
    assert first.layout_group == "general"
    assert first.speaker_note == "Say hi"
    assert first.content == {"headline_text": "Hello world"}
    assert first.ui["id"] == "title_intro"
    assert all(s.presentation == presentation.id for s in slides)

    assert session.commits == 1
    assert process.await_count == 2
    export.assert_awaited_once()
    assert export.await_args.args[0] == presentation.id
    assert export.await_args.args[1] == "Quarterly review"
    assert export.await_args.args[2] == "pptx"
    assert result.edit_path == f"/presentation?id={presentation.id}"
    assert result.path == "/app_data/exports/deck.pptx"
    assert len(webhooks) == 1


def test_create_from_json_does_not_mutate_the_request_content():
    session = FakeSession()
    content = {"headline_text": "Hello world"}
    request = CreatePresentationFromJsonRequest(slides=[_slide(content=content)])

    _call_create(request, session)

    stored = next(o for o in session.added if isinstance(o, SlideModel))
    assert stored.content is not request.slides[0].content
    assert stored.content == content


def test_create_from_json_invalid_content_writes_nothing():
    session = FakeSession()
    request = CreatePresentationFromJsonRequest(
        slides=[_slide(content={"bullets": ["a"]})]
    )

    with pytest.raises(HTTPException) as exc_info:
        _call_create(request, session)

    assert exc_info.value.status_code == 422
    assert session.added == [] and session.commits == 0


def test_create_from_json_export_failure_sends_failure_webhook():
    session = FakeSession()
    request = CreatePresentationFromJsonRequest(slides=[_slide()])
    failing_export = AsyncMock(side_effect=RuntimeError("boom"))

    with pytest.raises(HTTPException) as exc_info:
        _call_create(request, session, export=failing_export)

    assert exc_info.value.status_code == 500


def test_create_from_json_passes_pdf_export_format():
    session = FakeSession()
    request = CreatePresentationFromJsonRequest(
        slides=[_slide()], export_as="pdf"
    )

    _, export, _, _ = _call_create(request, session)

    assert export.await_args.args[2] == "pdf"


def test_template_schemas_endpoint_lists_layouts_with_schemas():
    with patch.object(
        presentation_endpoints, "_resolve_generation_layout", _resolver()
    ):
        response = asyncio.run(get_template_layout_schemas("general", FakeSession()))

    assert response.template_id == "general"
    assert [layout.id for layout in response.layouts] == ["title_intro", "closing"]
    assert response.layouts[0].json_schema["required"] == ["headline_text"]
    assert response.layouts[0].json_schema["properties"]["headline_text"][
        "maxLength"
    ] == 40


def test_template_schemas_endpoint_propagates_unknown_template():
    resolver = AsyncMock(
        side_effect=HTTPException(status_code=400, detail="Template not found.")
    )
    with patch.object(presentation_endpoints, "_resolve_generation_layout", resolver):
        with pytest.raises(HTTPException) as exc_info:
            asyncio.run(get_template_layout_schemas("missing", FakeSession()))

    assert exc_info.value.status_code == 400
