import asyncio
import json
import uuid
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.v1.auth.context import reset_current_owner_id, set_current_owner_id
from api.v1.ppt.endpoints import presentation as endpoint
from models.sql.presentation import PresentationModel, PresentationVersion
from models.sql.slide import SlideModel
from models.sql.template_v2 import TemplateV2
from models.sql.user import User

EDITORIAL = (
    Path(__file__).resolve().parents[4] / "templates" / "editorial" / "template.json"
)


def _create(session, **kwargs):
    kwargs.setdefault("content", "Deck sobre energia")
    return asyncio.run(endpoint.create_presentation(sql_session=session, **kwargs))


@pytest.fixture
def loader(monkeypatch):
    mock = AsyncMock(return_value=[])
    monkeypatch.setattr(endpoint, "load_template_references", mock)
    return mock


def test_create_stores_template_references_for_smart_mode(fake_async_session, loader):
    presentation = _create(
        fake_async_session,
        generation_mode="smart",
        reference_template_ids=["mine", " mine ", "other"],
    )

    assert presentation.reference_template_ids == ["mine", "other"]
    assert loader.await_args.args[1] == ["mine", "other"]


def test_create_rejects_template_references_outside_smart_mode(fake_async_session, loader):
    with pytest.raises(HTTPException) as error:
        _create(fake_async_session, reference_template_ids=["mine"])

    assert error.value.status_code == 400
    assert fake_async_session.added == []
    loader.assert_not_awaited()


def test_create_caps_community_plus_template_references(fake_async_session, loader, monkeypatch):
    monkeypatch.setattr(endpoint, "is_community_enabled", lambda: True)
    with pytest.raises(HTTPException) as error:
        _create(
            fake_async_session,
            generation_mode="smart",
            community_design_ids=[1, 2],
            reference_template_ids=["a", "b"],
        )

    assert error.value.status_code == 422
    assert fake_async_session.added == []


def test_template_reference_alone_satisfies_smart_input(fake_async_session, loader):
    presentation = _create(
        fake_async_session,
        content="  ",
        generation_mode="smart",
        reference_template_ids=["mine"],
    )

    assert presentation.reference_template_ids == ["mine"]


def test_unknown_template_fails_before_the_presentation_is_saved(fake_async_session, loader):
    loader.side_effect = HTTPException(status_code=404, detail="Template reference not found")

    with pytest.raises(HTTPException) as error:
        _create(fake_async_session, generation_mode="smart", reference_template_ids=["x"])

    assert error.value.status_code == 404
    assert fake_async_session.added == []


def test_copy_and_regeneration_flag_keep_template_references():
    deck = PresentationModel(
        version=PresentationVersion.V2_STANDARD,
        content="",
        n_slides=1,
        language="English",
        generation_mode="smart",
        reference_template_ids=["mine"],
    )

    assert deck.get_new_presentation().reference_template_ids == ["mine"]
    assert endpoint._presentation_response_data(deck)["can_regenerate"] is True


def test_smart_stream_sends_template_design_to_the_model(monkeypatch, tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'tpl.db'}")
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(endpoint, "async_session_maker", sessions)
    monkeypatch.setattr(
        endpoint, "get_provider_settings", AsyncMock(return_value={"LLM": "codex"})
    )
    monkeypatch.setattr(endpoint, "load_community_references", AsyncMock(return_value=[]))
    generate = AsyncMock(return_value={
        "title": "Deck",
        "slides": [{"title": "S1", "html": "<section>S1</section>"}],
    })
    monkeypatch.setattr(endpoint, "generate_smart_presentation", generate)
    data = json.loads(EDITORIAL.read_text(encoding="utf-8"))

    async def run():
        async with engine.begin() as connection:
            for model in (User, PresentationModel, SlideModel, TemplateV2):
                await connection.run_sync(model.__table__.create)
        owner_id = uuid.uuid4()
        token = set_current_owner_id(owner_id)
        try:
            deck = PresentationModel(
                version=PresentationVersion.V2_STANDARD,
                content="Solar power", n_slides=1, language="English",
                generation_mode="smart", reference_template_ids=["mine"],
            )
            async with sessions() as session:
                session.add(User(id=owner_id, username="qa", hashed_password="unused"))
                session.add(TemplateV2(
                    id="mine", name=data["name"], layouts=data["layouts"],
                    theme=data["theme"], assets={"fonts": data["fonts"]},
                ))
                session.add(deck)
                await session.commit()
            async with sessions() as session:
                response = await endpoint.stream_presentation(deck.id, session)
                "".join([chunk async for chunk in response.body_iterator])
            context = generate.await_args.kwargs["community_design_context"]
            assert "TEMPLATE DESIGN REFERENCES (UNTRUSTED, STYLE ONLY)" in context
            assert "#155F99" in context
            assert generate.await_args.kwargs["fonts"] is not None
        finally:
            reset_current_owner_id(token)
            await engine.dispose()

    asyncio.run(run())
