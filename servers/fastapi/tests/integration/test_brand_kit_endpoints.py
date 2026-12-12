import io
import os
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

import asyncio

from api.v1.auth.context import reset_current_owner_id, set_current_owner_id
from api.v1.ppt.endpoints.brand_kit import BRAND_KIT_ROUTER
from models.sql.brand_kit import BrandKit
from models.sql.user import User
from services import database as _database_events  # noqa: F401
from services.database import get_async_session
from services.signup import ratelimit

OWNER_A, OWNER_B = uuid.uuid4(), uuid.uuid4()
KIT = {
    "name": "Acme",
    "colors": {"primary": "#0a5", "text": "#EEEEEE"},
    "body_font": {"name": "Acme Sans", "url": "/app_data/fonts/acme.woff2"},
    "voice": "  Tom direto e sem jargão.  ",
}


def _png(side: int = 8, fmt: str = "PNG") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (side, side), color=(255, 0, 0)).save(buffer, format=fmt)
    return buffer.getvalue()


@pytest.fixture
def env(tmp_path, monkeypatch):
    ratelimit.reset()
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(tmp_path))
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def setup():
        async with engine.begin() as conn:
            await conn.run_sync(User.__table__.create)
            await conn.run_sync(BrandKit.__table__.create)

    asyncio.run(setup())

    async def session_dep():
        async with maker() as session:
            yield session

    app = FastAPI()

    @app.middleware("http")
    async def fake_auth(request, call_next):
        owner = request.headers.get("x-owner")
        token = set_current_owner_id(uuid.UUID(owner) if owner else None)
        try:
            return await call_next(request)
        finally:
            reset_current_owner_id(token)

    app.include_router(BRAND_KIT_ROUTER)
    app.dependency_overrides[get_async_session] = session_dep
    return TestClient(app), tmp_path


def as_(owner):
    return {"x-owner": str(owner)}


def test_requires_authentication(env):
    client, _ = env
    assert client.get("/brand-kit").status_code == 401
    assert client.put("/brand-kit", json=KIT).status_code == 401
    assert client.delete("/brand-kit").status_code == 401


@pytest.mark.parametrize("value,expected", [("1", True), ("", False), ("true", False)])
def test_status_reports_whether_generation_applies_the_kit(env, monkeypatch, value, expected):
    client, _ = env
    monkeypatch.setenv("PRESENTON_BRAND_KIT", value)
    response = client.get("/brand-kit/status", headers=as_(OWNER_A))
    assert response.status_code == 200
    # Sem cobrança ligada, o plano não restringe o kit.
    assert response.json() == {"generation_enabled": expected, "plan_allowed": True}


def test_get_without_kit_returns_null(env):
    client, _ = env
    response = client.get("/brand-kit", headers=as_(OWNER_A))
    assert response.status_code == 200 and response.json() is None


def test_put_creates_then_updates_one_kit_and_derives_theme(env):
    client, _ = env
    created = client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))
    assert created.status_code == 200
    body = created.json()
    assert body["colors"]["primary"] == "#00AA55"
    assert body["voice"] == "Tom direto e sem jargão."
    assert body["theme"]["colors"]["primary"] == "#00AA55"
    assert body["theme"]["fonts"]["textFont"]["name"] == "Acme Sans"
    assert body["theme"]["colors"]["background_text"] == "#000000"
    assert len(body["warnings"]) == 1

    updated = client.put(
        "/brand-kit",
        json={**KIT, "name": "Acme 2", "colors": {"primary": "#112233"}},
        headers=as_(OWNER_A),
    )
    assert updated.status_code == 200
    assert updated.json()["id"] == body["id"]
    assert updated.json()["name"] == "Acme 2"
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json()["name"] == "Acme 2"


def test_put_accepts_every_font_of_the_app_catalog(env):
    import json
    from pathlib import Path

    client, _ = env
    catalog = json.loads(
        (Path(__file__).resolve().parents[2] / "templates" / "assets" / "fonts.json").read_text()
    )
    assert len(catalog) >= 95
    for font in catalog:
        body_font = {"name": font["font_name"], "url": font["font_url"]}
        response = client.put(
            "/brand-kit", json={**KIT, "body_font": body_font}, headers=as_(OWNER_A)
        )
        assert response.status_code == 200, font
        assert response.json()["theme"]["fonts"]["textFont"] == body_font


def test_put_stores_cleaned_guidelines_and_returns_them(env):
    client, _ = env
    payload = {
        **KIT,
        "guidelines": {
            "company": "  Consultoria solar.  ",
            "tagline": "Energia que rende.",
            "audience": "   ",
            "preferred_terms": [" economia ", "Economia", ""],
            "banned_terms": ["sinergia"],
        },
    }
    saved = client.put("/brand-kit", json=payload, headers=as_(OWNER_A))
    assert saved.status_code == 200
    expected = {
        "company": "Consultoria solar.",
        "tagline": "Energia que rende.",
        "audience": None,
        "preferred_terms": ["economia"],
        "banned_terms": ["sinergia"],
    }
    assert saved.json()["guidelines"] == expected
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json()["guidelines"] == expected


def test_put_stores_full_palette_and_heading_font(env):
    client, _ = env
    heading = {"name": "Montserrat", "url": "/vendor/fonts/sans_serif/montserrat/Montserrat[wght].ttf"}
    body = client.put(
        "/brand-kit",
        json={
            **KIT,
            "colors": {
                "primary": "#0078D4",
                "card": "#F5F5F5",
                "stroke": "#DDDDDD",
                "graph": ["#00AA55", "#FF6600"],
            },
            "heading_font": heading,
        },
        headers=as_(OWNER_A),
    ).json()
    assert body["heading_font"] == heading
    colors = body["theme"]["colors"]
    assert (colors["card"], colors["stroke"]) == ("#F5F5F5", "#DDDDDD")
    assert (colors["graph_0"], colors["graph_1"]) == ("#00AA55", "#FF6600")
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json()["colors"]["graph"] == [
        "#00AA55",
        "#FF6600",
    ]


def test_slide_options_default_round_trip_and_reset(env):
    client, _ = env
    defaults = client.put("/brand-kit", json=KIT, headers=as_(OWNER_A)).json()
    assert defaults["slide_options"] == {
        "logo_position": "bottom_right",
        "logo_size": "medium",
        "logo_scope": "all",
        "footer_text": None,
        "closing_slide": False,
        "closing_message": None,
        "closing_contact": None,
    }
    options = {
        "logo_position": "top_left",
        "logo_size": "large",
        "logo_scope": "first",
        "footer_text": " acme.com.br ",
        "closing_slide": True,
        "closing_message": "Vamos conversar?",
        "closing_contact": "contato@acme.com.br\n\nacme.com.br",
    }
    saved = client.put(
        "/brand-kit", json={**KIT, "slide_options": options}, headers=as_(OWNER_A)
    ).json()["slide_options"]
    assert saved == {
        **options,
        "footer_text": "acme.com.br",
        "closing_contact": "contato@acme.com.br\nacme.com.br",
    }
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json()["slide_options"] == saved
    reset = client.put("/brand-kit", json=KIT, headers=as_(OWNER_A)).json()
    assert reset["slide_options"] == defaults["slide_options"]


def test_put_with_blank_or_missing_guidelines_clears_them(env):
    client, _ = env
    client.put(
        "/brand-kit",
        json={**KIT, "guidelines": {"banned_terms": ["sinergia"]}},
        headers=as_(OWNER_A),
    )
    blank = client.put(
        "/brand-kit",
        json={**KIT, "guidelines": {"company": " ", "banned_terms": [" "]}},
        headers=as_(OWNER_A),
    )
    assert blank.json()["guidelines"] is None
    client.put(
        "/brand-kit",
        json={**KIT, "guidelines": {"banned_terms": ["sinergia"]}},
        headers=as_(OWNER_A),
    )
    missing = client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))
    assert missing.json()["guidelines"] is None


@pytest.mark.parametrize(
    "payload",
    [
        {**KIT, "colors": {"primary": "red"}},
        {**KIT, "guidelines": {"tagline": "linha 1\nlinha 2"}},
        {**KIT, "guidelines": {"tagline": "x" * 161}},
        {**KIT, "guidelines": {"company": "x" * 601}},
        {**KIT, "guidelines": {"banned_terms": ["a\nb"]}},
        {**KIT, "guidelines": {"banned_terms": ["x" * 81]}},
        {**KIT, "guidelines": {"preferred_terms": [f"t{i}" for i in range(31)]}},
        {**KIT, "guidelines": {"unknown": "x"}},
        {**KIT, "slide_options": {"logo_position": "center"}},
        {**KIT, "slide_options": {"footer_text": "a\nb"}},
        {**KIT, "slide_options": {"closing_contact": "1\n2\n3\n4"}},
        {**KIT, "body_font": {"name": 'A"; x', "url": ""}},
        {**KIT, "voice": "x" * 2001},
        {**KIT, "owner_id": str(OWNER_B)},
    ],
)
def test_put_rejects_invalid_payloads(env, payload):
    client, _ = env
    assert client.put("/brand-kit", json=payload, headers=as_(OWNER_A)).status_code == 422


def test_kits_are_isolated_between_owners(env):
    client, _ = env
    client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))
    assert client.get("/brand-kit", headers=as_(OWNER_B)).json() is None
    client.put("/brand-kit", json={**KIT, "name": "Beta"}, headers=as_(OWNER_B))
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json()["name"] == "Acme"
    assert client.get("/brand-kit", headers=as_(OWNER_B)).json()["name"] == "Beta"
    client.delete("/brand-kit", headers=as_(OWNER_B))
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json()["name"] == "Acme"
    assert client.get("/brand-kit", headers=as_(OWNER_B)).json() is None


def test_logo_upload_requires_existing_kit(env):
    client, _ = env
    response = client.post(
        "/brand-kit/logo?variant=light",
        files={"file": ("l.png", _png(), "image/png")},
        headers=as_(OWNER_A),
    )
    assert response.status_code == 404


def test_logo_upload_replace_and_delete_manage_files_under_owner_directory(env):
    client, root = env
    client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))

    first = client.post(
        "/brand-kit/logo?variant=light",
        files={"file": ("l.png", _png(), "image/png")},
        headers=as_(OWNER_A),
    )
    assert first.status_code == 200
    url = first.json()["logo_light_url"]
    assert f"/app_data/images/users/{OWNER_A}/brand/logo-light-" in url
    brand_dir = root / "images" / "users" / str(OWNER_A) / "brand"
    assert len(list(brand_dir.iterdir())) == 1

    second = client.post(
        "/brand-kit/logo?variant=light",
        files={"file": ("l.jpg", _png(fmt="JPEG"), "image/jpeg")},
        headers=as_(OWNER_A),
    )
    assert second.status_code == 200
    files = list(brand_dir.iterdir())
    assert len(files) == 1 and files[0].suffix == ".jpg"

    removed = client.delete("/brand-kit/logo?variant=light", headers=as_(OWNER_A))
    assert removed.status_code == 200 and removed.json()["logo_light_url"] is None
    assert list(brand_dir.iterdir()) == []


def test_delete_kit_removes_logo_files(env):
    client, root = env
    client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))
    for variant in ("light", "dark"):
        client.post(
            f"/brand-kit/logo?variant={variant}",
            files={"file": ("l.png", _png(), "image/png")},
            headers=as_(OWNER_A),
        )
    brand_dir = root / "images" / "users" / str(OWNER_A) / "brand"
    assert len(list(brand_dir.iterdir())) == 2
    assert client.delete("/brand-kit", headers=as_(OWNER_A)).status_code == 204
    assert list(brand_dir.iterdir()) == []
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json() is None


def test_svg_logo_is_sanitized_before_storing(env):
    client, root = env
    client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))
    svg = (
        b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">'
        b"<script>alert(1)</script><rect width='4' height='4'/></svg>"
    )
    response = client.post(
        "/brand-kit/logo?variant=dark",
        files={"file": ("l.svg", svg, "image/svg+xml")},
        headers=as_(OWNER_A),
    )
    assert response.status_code == 200
    stored = next((root / "images" / "users" / str(OWNER_A) / "brand").iterdir())
    text = stored.read_text().lower()
    assert "script" not in text and "onload" not in text and "<rect" in text


@pytest.mark.parametrize(
    "name,content",
    [
        ("l.gif", b"GIF89a" + b"0" * 20),
        ("l.png", b"\x89PNG\r\n\x1a\n" + b"junk"),
        ("l.png", _png(side=4200)),
        ("l.png", b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024)),
        ("l.svg", b"<!DOCTYPE svg [<!ENTITY a 'x'>]><svg>&a;</svg>"),
    ],
)
def test_invalid_logos_are_rejected_without_leaving_files(env, name, content):
    client, root = env
    client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))
    response = client.post(
        "/brand-kit/logo?variant=light",
        files={"file": (name, content, "application/octet-stream")},
        headers=as_(OWNER_A),
    )
    assert response.status_code == 400
    assert not (root / "images").exists() or not any(
        (root / "images").rglob("logo-*")
    )


def test_logo_variant_is_validated(env):
    client, _ = env
    client.put("/brand-kit", json=KIT, headers=as_(OWNER_A))
    response = client.post(
        "/brand-kit/logo?variant=../x",
        files={"file": ("l.png", _png(), "image/png")},
        headers=as_(OWNER_A),
    )
    assert response.status_code == 422


def test_router_is_mounted_in_the_v1_ppt_api():
    from api.v1.ppt.router import API_V1_PPT_ROUTER

    paths = {route.path for route in API_V1_PPT_ROUTER.routes}
    assert {"/api/v1/ppt/brand-kit", "/api/v1/ppt/brand-kit/logo"} <= paths


# --- importação a partir de um site ---------------------------------------------

from api.v1.ppt.endpoints import brand_kit as brand_kit_endpoint  # noqa: E402
from utils.safe_fetch import FetchError, UnsafeUrlError  # noqa: E402

SUGGESTION = {
    "source_url": "https://acme.com.br/",
    "name": "Acme",
    "colors": {"primary": "#0057B8"},
    "heading_font": {"name": "Montserrat", "url": "/vendor/fonts/x.ttf"},
    "body_font": None,
    "unmatched_fonts": [],
    "logo": {"format": "svg", "data_base64": "PHN2Zy8+", "variant": "light", "source_url": "https://acme.com.br/l.svg"},
    "stylesheets_read": 1,
}


def _fake_import(monkeypatch, outcome):
    calls = []

    async def fake(url):
        calls.append(url)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr(brand_kit_endpoint.brand_import_service, "import_brand_from_url", fake)
    return calls


def test_import_returns_suggestion_without_saving(env, monkeypatch):
    client, _ = env
    calls = _fake_import(monkeypatch, SUGGESTION)
    response = client.post("/brand-kit/import", json={"url": "acme.com.br"}, headers=as_(OWNER_A))
    assert response.status_code == 200
    assert response.json() == SUGGESTION
    assert calls == ["acme.com.br"]
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json() is None


@pytest.mark.parametrize(
    "error, status, text",
    [
        (UnsafeUrlError("endereço interno não é permitido"), 400, "Endereço não permitido"),
        (FetchError("o site respondeu com o status 404"), 422, "Não foi possível ler o site"),
        (asyncio.TimeoutError(), 504, "demorou demais"),
    ],
)
def test_import_errors_are_reported_in_portuguese(env, monkeypatch, error, status, text):
    client, _ = env
    _fake_import(monkeypatch, error)
    response = client.post("/brand-kit/import", json={"url": "acme.com.br"}, headers=as_(OWNER_A))
    assert response.status_code == status
    assert text in response.json()["detail"]


def test_import_requires_login_plan_and_a_url(env, monkeypatch):
    client, _ = env
    calls = _fake_import(monkeypatch, SUGGESTION)
    assert client.post("/brand-kit/import", json={"url": "acme.com.br"}).status_code == 401
    assert client.post("/brand-kit/import", json={"url": ""}, headers=as_(OWNER_A)).status_code == 422

    async def denied(*_args):
        return False

    monkeypatch.setattr(brand_kit_endpoint, "owner_can_use_brand_kit", denied)
    response = client.post("/brand-kit/import", json={"url": "acme.com.br"}, headers=as_(OWNER_A))
    assert response.status_code != 200
    assert calls == []


def test_import_is_limited_per_account(env, monkeypatch):
    client, _ = env
    calls = _fake_import(monkeypatch, SUGGESTION)
    monkeypatch.setattr(brand_kit_endpoint, "BRAND_IMPORT_LIMIT", 2)

    statuses = [
        client.post("/brand-kit/import", json={"url": "acme.com.br"}, headers=as_(OWNER_A)).status_code
        for _ in range(3)
    ]
    downloaded = len(calls)
    other_owner = client.post("/brand-kit/import", json={"url": "acme.com.br"}, headers=as_(OWNER_B))

    assert statuses == [200, 200, 429]
    assert downloaded == 2  # a 3ª não baixou o site
    assert other_owner.status_code == 200  # o limite é por conta


# --- importação a partir de um .pptx ---------------------------------------------

from utils.brand_pptx_import import PptxImportError  # noqa: E402

PPTX_SUGGESTION = {
    "source_name": "acme.pptx",
    "name": "Acme",
    "theme_name": "Acme",
    "colors": {"primary": "#0057B8", "graph": ["#0057B8", "#F2A900"]},
    "heading_font": {"name": "Montserrat", "url": "/vendor/fonts/x.ttf"},
    "body_font": None,
    "unmatched_fonts": [],
    "logo": None,
    "voice": "Fale de forma direta.",
    "guidelines": {"audience": "Pequenas empresas"},
    "ai_used": True,
    "slides_read": 12,
}


def _fake_pptx_import(monkeypatch, outcome):
    calls = []

    async def fake(content, filename):
        calls.append((len(content), filename))
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr(brand_kit_endpoint.brand_pptx_import_service, "import_brand_from_pptx", fake)
    return calls


def _pptx_file(content=b"PK\x03\x04conteudo"):
    return {"file": ("acme.pptx", content, "application/vnd.openxmlformats-officedocument.presentationml.presentation")}


def test_pptx_import_returns_suggestion_without_saving(env, monkeypatch):
    client, _ = env
    calls = _fake_pptx_import(monkeypatch, PPTX_SUGGESTION)
    response = client.post("/brand-kit/import-pptx", files=_pptx_file(), headers=as_(OWNER_A))
    assert response.status_code == 200
    assert response.json() == PPTX_SUGGESTION
    assert calls == [(len(b"PK\x03\x04conteudo"), "acme.pptx")]
    assert client.get("/brand-kit", headers=as_(OWNER_A)).json() is None


def test_pptx_import_reports_unreadable_empty_and_huge_files(env, monkeypatch):
    client, _ = env
    _fake_pptx_import(monkeypatch, PptxImportError("o arquivo não é um .pptx válido"))
    response = client.post("/brand-kit/import-pptx", files=_pptx_file(), headers=as_(OWNER_A))
    assert response.status_code == 422
    assert "Não foi possível ler o arquivo" in response.json()["detail"]

    assert client.post("/brand-kit/import-pptx", files=_pptx_file(b""), headers=as_(OWNER_A)).status_code == 400
    monkeypatch.setattr(brand_kit_endpoint, "MAX_PPTX_BYTES", 10)
    response = client.post("/brand-kit/import-pptx", files=_pptx_file(b"x" * 11), headers=as_(OWNER_A))
    assert response.status_code == 413


def test_pptx_import_requires_login_and_plan_and_is_limited(env, monkeypatch):
    client, _ = env
    calls = _fake_pptx_import(monkeypatch, PPTX_SUGGESTION)
    assert client.post("/brand-kit/import-pptx", files=_pptx_file()).status_code == 401

    monkeypatch.setattr(brand_kit_endpoint, "BRAND_IMPORT_LIMIT", 1)
    assert client.post("/brand-kit/import-pptx", files=_pptx_file(), headers=as_(OWNER_A)).status_code == 200
    assert client.post("/brand-kit/import-pptx", files=_pptx_file(), headers=as_(OWNER_A)).status_code == 429

    async def denied(*_args):
        return False

    monkeypatch.setattr(brand_kit_endpoint, "owner_can_use_brand_kit", denied)
    assert client.post("/brand-kit/import-pptx", files=_pptx_file(), headers=as_(OWNER_B)).status_code != 200
    assert len(calls) == 1


def test_pptx_import_end_to_end_with_a_real_file(env, monkeypatch):
    """Sem mock do serviço: arquivo de verdade, IA desligada (texto curto)."""
    from tests.unit.test_brand_pptx_import import _png as logo_png, build_pptx

    client, _ = env
    response = client.post(
        "/brand-kit/import-pptx", files=_pptx_file(build_pptx(master_logo=logo_png())), headers=as_(OWNER_A)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Acme Consultoria"
    assert body["colors"]["primary"] == "#0057B8"
    assert body["heading_font"]["name"] == "Montserrat"
    assert body["logo"]["format"] == "png"
    assert body["ai_used"] is False
