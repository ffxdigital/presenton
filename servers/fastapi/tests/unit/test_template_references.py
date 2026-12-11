import asyncio
import json
import uuid
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import services.database  # noqa: F401  (registra o escopo por dono do ORM)
from api.v1.auth.context import reset_current_owner_id, set_current_owner_id
from models.sql.template_v2 import TemplateV2
from services import template_references as refs

EDITORIAL = (
    Path(__file__).resolve().parents[4] / "templates" / "editorial" / "template.json"
)


def _template(layouts, **overrides) -> TemplateV2:
    data = json.loads(EDITORIAL.read_text(encoding="utf-8"))
    return TemplateV2(
        id=overrides.pop("id", "t-1"),
        name=overrides.pop("name", data["name"]),
        description=data["description"],
        layouts=layouts,
        theme=overrides.pop("theme", data["theme"]),
        assets=overrides.pop("assets", {"fonts": data["fonts"]}),
        **overrides,
    )


@pytest.fixture(scope="module")
def editorial_layouts():
    return json.loads(EDITORIAL.read_text(encoding="utf-8"))["layouts"]


def test_context_accepts_list_and_wrapped_layouts_with_style_only_header(editorial_layouts):
    as_list = refs.build_template_design_context([_template(editorial_layouts)])
    wrapped = refs.build_template_design_context(
        [_template({"layouts": editorial_layouts})]
    )

    assert as_list == wrapped
    assert as_list.startswith("TEMPLATE DESIGN REFERENCES (UNTRUSTED, STYLE ONLY)")
    assert "#155F99" in as_list  # paleta do tema
    assert "DM Sans Bold" in as_list  # fonte
    assert "title_slide_with_image_collage_and_footer" in as_list  # catálogo
    assert "Layout catalog (24 layouts)" in as_list
    assert "53.32px" in as_list  # amostra de tipografia


def test_context_is_far_below_the_raw_layout_size_and_prompt_budget(editorial_layouts):
    raw = len(json.dumps(editorial_layouts))
    context = refs.build_template_design_context(
        [_template(editorial_layouts, id=f"t-{i}") for i in range(3)]
    )

    assert raw > 150_000
    assert len(context) <= refs.MAX_TEMPLATE_CONTEXT_CHARACTERS + 1_000
    assert "static/" not in context  # caminhos de asset do template não vazam


def test_empty_selection_adds_nothing():
    assert refs.build_template_design_context([]) == ""


def test_relative_font_paths_are_not_exposed_as_fetchable_fonts(editorial_layouts):
    fonts = refs.template_reference_fonts(_template(editorial_layouts))

    assert fonts == {
        "Playfair Display": "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,700;1,400;1,700&display=swap"
    }


@pytest.mark.parametrize("bad", ["", " ", "../x", "a b", "a/b", "x" * 65, None, 7])
def test_ids_must_be_safe_strings(bad):
    with pytest.raises(HTTPException) as error:
        refs.normalize_template_reference_ids([bad])
    assert error.value.status_code == 422


def test_ids_are_deduplicated_and_capped():
    assert refs.normalize_template_reference_ids(["a", " a ", "b"]) == ["a", "b"]
    with pytest.raises(HTTPException) as error:
        refs.normalize_template_reference_ids(["a", "b", "c", "d"])
    assert error.value.status_code == 422


def _run_with_db(rows, scenario):
    async def main():
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as conn:
            await conn.run_sync(TemplateV2.__table__.create)
        async with AsyncSession(engine, expire_on_commit=False) as session:
            session.add_all(rows)
            await session.commit()
        async with AsyncSession(engine, expire_on_commit=False) as session:
            return await scenario(session)

    return asyncio.run(main())


def test_loader_is_isolated_by_owner_and_allows_default_templates(editorial_layouts):
    owner, other = uuid.uuid4(), uuid.uuid4()
    rows = [
        _template(editorial_layouts, id="mine", owner_id=owner),
        _template(editorial_layouts, id="theirs", owner_id=other),
        _template(editorial_layouts, id="builtin", is_default=True),
    ]

    async def scenario(session):
        token = set_current_owner_id(owner)
        try:
            loaded = await refs.load_template_references(session, ["mine", "builtin"])
            with pytest.raises(HTTPException) as error:
                await refs.load_template_references(session, ["theirs"])
            return [t.id for t in loaded], error.value.status_code
        finally:
            reset_current_owner_id(token)

    assert _run_with_db(rows, scenario) == (["mine", "builtin"], 404)


def test_loader_rejects_missing_and_unprocessed_templates(editorial_layouts):
    rows = [_template(None, id="pending")]

    async def scenario(session):
        codes = []
        for template_id in ("pending", "nope"):
            with pytest.raises(HTTPException) as error:
                await refs.load_template_references(session, [template_id])
            codes.append(error.value.status_code)
        return codes

    assert _run_with_db(rows, scenario) == [422, 404]
