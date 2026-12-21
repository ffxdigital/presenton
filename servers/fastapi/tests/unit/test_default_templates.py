import asyncio
import json
import re
import shutil
from pathlib import Path
from typing import Any

import pytest

from models.sql.template_v2 import TemplateV2
from templates import default_templates


def _component() -> dict[str, Any]:
    return {
        "id": "photo_component",
        "description": "Reusable photo component for a default template.",
        "position": {"x": 10, "y": 20},
        "size": {"width": 320, "height": 180},
        "elements": [
            {
                "type": "image",
                "position": {"x": 0, "y": 0},
                "size": {"width": 320, "height": 180},
                "data": "static/image.png",
                "decorative": False,
                "name": "photo",
                "is_icon": False,
            }
        ],
    }


def _raw_layout() -> dict[str, Any]:
    return {
        "id": "slide_1",
        "description": "Raw slide layout that should not be stored for defaults.",
        "elements": [
            {
                "type": "image",
                "position": {"x": 10, "y": 20},
                "size": {"width": 320, "height": 180},
                "data": "static/image.png",
                "decorative": False,
                "name": "raw_photo",
                "is_icon": False,
            }
        ],
    }


def _write_template_bundle(root: Path, *, include_raw_layouts: bool = False) -> Path:
    template_dir = root / "general"
    static_dir = template_dir / "static"
    static_dir.mkdir(parents=True)
    (static_dir / "image.png").write_bytes(b"image")
    (static_dir / "thumbnail.png").write_bytes(b"thumbnail")
    (template_dir / "template.json").write_text(
        json.dumps(
            {
                "id": "general",
                "name": "General",
                "description": "General purpose default template.",
                "thumbnail": "static/thumbnail.png",
                "fonts": {"Inter": "static/inter.ttf"},
                "theme": {
                    "colors": {
                        "primary": "#3B82F6",
                        "background": "#FFFFFF",
                    },
                    "fonts": {
                        "textFont": {
                            "name": "Inter",
                            "url": "static/inter.ttf",
                        }
                    },
                },
                "layouts": [
                    {
                        "id": "slide_1",
                        "description": "A valid slide layout for default import.",
                        "components": [_component()],
                    }
                ],
                "merged_components": [
                    {
                        "id": "photo_component",
                        "description": "Merged reusable photo component.",
                        "variants": [_component()],
                    }
                ],
                **(
                    {"raw_layouts": {"layouts": [_raw_layout()]}}
                    if include_raw_layouts
                    else {}
                ),
            }
        ),
        encoding="utf-8",
    )
    return template_dir


class _FakeSession:
    def __init__(
        self,
        existing: TemplateV2 | None = None,
        default_templates: list[TemplateV2] | None = None,
    ):
        self.existing = existing
        self.default_templates = default_templates or []
        self.added: list[TemplateV2] = []
        self.deleted: list[TemplateV2] = []
        self.commit_count = 0

    async def get(self, _model: Any, _key: str):
        return self.existing

    def add(self, template: TemplateV2) -> None:
        self.added.append(template)

    async def commit(self) -> None:
        self.commit_count += 1

    async def delete(self, template: TemplateV2) -> None:
        self.deleted.append(template)

    async def execute(self, *_args: Any, **_kwargs: Any):
        templates = self.default_templates

        class _Result:
            def scalars(self):
                return self

            def all(self):
                return templates

        return _Result()


class _SessionContext:
    def __init__(self, session: _FakeSession):
        self.session = session

    async def __aenter__(self):
        return self.session

    async def __aexit__(self, *_args):
        return None


def test_default_template_import_normalizes_shapes_and_copies_static(
    tmp_path,
    monkeypatch,
):
    templates_root = tmp_path / "templates"
    _write_template_bundle(templates_root)
    app_data_dir = tmp_path / "app_data"
    session = _FakeSession()
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(app_data_dir))
    monkeypatch.setattr(
        default_templates,
        "async_session_maker",
        lambda: _SessionContext(session),
    )

    asyncio.run(default_templates.import_default_templates_on_startup(templates_root))

    assert session.commit_count == 1
    assert len(session.added) == 1
    template = session.added[0]
    assert template.id == "general"
    assert template.is_default is True
    assert template.raw_layouts is None
    assert list(template.layouts) == ["layouts"]
    assert list(template.merged_components) == ["components"]
    assert (
        template.layouts["layouts"][0]["components"][0]["elements"][0]["data"]
        == "/app_data/templates/general/static/image.png"
    )
    assert (
        template.merged_components["components"][0]["variants"][0]["elements"][0][
            "data"
        ]
        == "/app_data/templates/general/static/image.png"
    )
    assert template.assets["thumbnail"] == (
        "/app_data/templates/general/static/thumbnail.png"
    )
    assert template.assets["fonts"] == {
        "Inter": "/app_data/templates/general/static/inter.ttf"
    }
    assert template.theme == {
        "colors": {"primary": "#3B82F6", "background": "#FFFFFF"},
        "fonts": {
            "textFont": {
                "name": "Inter",
                "url": "/app_data/templates/general/static/inter.ttf",
            }
        },
    }
    assert template.assets["images"] == ["/app_data/templates/general/static/image.png"]
    assert (
        app_data_dir / "templates/general/static/image.png"
    ).read_bytes() == b"image"


def test_default_template_import_force_replaces_static_assets(tmp_path, monkeypatch):
    templates_root = tmp_path / "templates"
    _write_template_bundle(templates_root)
    app_data_dir = tmp_path / "app_data"
    old_static_dir = app_data_dir / "templates/general/static"
    old_static_dir.mkdir(parents=True)
    (old_static_dir / "removed-from-bundle.png").write_bytes(b"stale")
    (old_static_dir / "image.png").write_bytes(b"old")
    session = _FakeSession()
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(app_data_dir))
    monkeypatch.setattr(
        default_templates,
        "async_session_maker",
        lambda: _SessionContext(session),
    )

    asyncio.run(default_templates.import_default_templates_on_startup(templates_root))

    assert (old_static_dir / "image.png").read_bytes() == b"image"
    assert not (old_static_dir / "removed-from-bundle.png").exists()


def test_default_template_import_removes_static_directory_removed_from_bundle(
    tmp_path,
    monkeypatch,
):
    templates_root = tmp_path / "templates"
    template_dir = _write_template_bundle(templates_root)
    shutil.rmtree(template_dir / "static")
    app_data_dir = tmp_path / "app_data"
    old_static_dir = app_data_dir / "templates/general/static"
    old_static_dir.mkdir(parents=True)
    (old_static_dir / "removed-from-bundle.png").write_bytes(b"stale")
    session = _FakeSession()
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(app_data_dir))
    monkeypatch.setattr(
        default_templates,
        "async_session_maker",
        lambda: _SessionContext(session),
    )

    asyncio.run(default_templates.import_default_templates_on_startup(templates_root))

    assert not old_static_dir.exists()


def test_default_template_import_updates_existing_database_row(tmp_path, monkeypatch):
    templates_root = tmp_path / "templates"
    _write_template_bundle(templates_root, include_raw_layouts=True)
    app_data_dir = tmp_path / "app_data"
    existing = TemplateV2(
        id="general",
        name="Old name",
        description="Old description",
        raw_layouts={"layouts": [_raw_layout()]},
        layouts={"layouts": []},
        merged_components={"components": []},
        theme={"colors": {"primary": "#000000"}},
        assets={"thumbnail": "/old.png"},
        is_default=False,
    )
    session = _FakeSession(existing=existing)
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(app_data_dir))
    monkeypatch.setattr(
        default_templates,
        "async_session_maker",
        lambda: _SessionContext(session),
    )

    asyncio.run(default_templates.import_default_templates_on_startup(templates_root))

    assert session.commit_count == 1
    assert session.added == [existing]
    assert existing.name == "General"
    assert existing.description == "General purpose default template."
    assert existing.is_default is True
    assert existing.raw_layouts is None
    assert list(existing.layouts) == ["layouts"]
    assert list(existing.merged_components) == ["components"]
    assert existing.theme == {
        "colors": {"primary": "#3B82F6", "background": "#FFFFFF"},
        "fonts": {
            "textFont": {
                "name": "Inter",
                "url": "/app_data/templates/general/static/inter.ttf",
            }
        },
    }
    assert existing.assets["thumbnail"] == (
        "/app_data/templates/general/static/thumbnail.png"
    )
    assert (app_data_dir / "templates/general/static/image.png").exists()


def test_default_template_import_removes_stale_default_database_rows(
    tmp_path,
    monkeypatch,
):
    templates_root = tmp_path / "templates"
    _write_template_bundle(templates_root)
    app_data_dir = tmp_path / "app_data"
    stale_template_dir = app_data_dir / "templates/legacy-default/static"
    stale_template_dir.mkdir(parents=True)
    (stale_template_dir / "old.png").write_bytes(b"stale")
    stale_template = TemplateV2(
        id="legacy-default",
        name="Legacy Default",
        layouts={"layouts": []},
        is_default=True,
    )
    session = _FakeSession(default_templates=[stale_template])
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(app_data_dir))
    monkeypatch.setattr(
        default_templates,
        "async_session_maker",
        lambda: _SessionContext(session),
    )

    asyncio.run(default_templates.import_default_templates_on_startup(templates_root))

    assert session.commit_count == 2
    assert session.deleted == [stale_template]
    assert not (app_data_dir / "templates/legacy-default").exists()
    assert (app_data_dir / "templates/general/static/image.png").exists()


def test_default_template_import_removes_all_defaults_when_bundle_is_empty(
    tmp_path,
    monkeypatch,
):
    templates_root = tmp_path / "templates"
    templates_root.mkdir()
    app_data_dir = tmp_path / "app_data"
    stale_template_dir = app_data_dir / "templates/legacy-default/static"
    stale_template_dir.mkdir(parents=True)
    (stale_template_dir / "old.png").write_bytes(b"stale")
    stale_template = TemplateV2(
        id="legacy-default",
        name="Legacy Default",
        layouts={"layouts": []},
        is_default=True,
    )
    session = _FakeSession(default_templates=[stale_template])
    monkeypatch.setenv("APP_DATA_DIRECTORY", str(app_data_dir))
    monkeypatch.setattr(
        default_templates,
        "async_session_maker",
        lambda: _SessionContext(session),
    )

    asyncio.run(default_templates.import_default_templates_on_startup(templates_root))

    assert session.commit_count == 1
    assert session.added == []
    assert session.deleted == [stale_template]
    assert not (app_data_dir / "templates/legacy-default").exists()


def test_bundled_general_template_json_matches_template_v2_shapes():
    template_dir = Path(__file__).resolve().parents[4] / "templates" / "general"

    template = default_templates._load_default_template(template_dir)

    template_id = "general"
    assert template.id == template_id
    assert template.is_default is True
    assert list(template.layouts) == ["layouts"]
    assert len(template.layouts["layouts"]) > 0
    assert list(template.merged_components) == ["components"]
    assert len(template.merged_components["components"]) > 0
    assert template.theme is not None
    assert template.theme["colors"]["primary"] == "#3B82F6"
    assert template.assets["thumbnail"] == (
        f"/app_data/templates/{template_id}/static/thumbnail.png"
    )


def test_new_bundled_templates_load_with_layouts_and_assets():
    templates_root = Path(__file__).resolve().parents[4] / "templates"
    expected_layout_counts = {"landmark": 27, "nova": 28, "signal": 24}

    for name, layout_count in expected_layout_counts.items():
        template = default_templates._load_default_template(templates_root / name)
        assert template.id == name
        assert template.is_default is True
        assert len(template.layouts["layouts"]) == layout_count
        assert template.assets["thumbnail"] == (
            f"/app_data/templates/{name}/static/thumbnail.png"
        )


def test_every_bundled_template_passes_template_v2_validation():
    # Um template inválido derruba a importação de todos na inicialização.
    templates_root = Path(__file__).resolve().parents[4] / "templates"
    template_dirs = [
        path
        for path in sorted(templates_root.iterdir())
        if (path / "template.json").is_file()
    ]
    assert template_dirs

    for template_dir in template_dirs:
        template = default_templates._load_default_template(template_dir)
        assert template.layouts["layouts"], template_dir.name
        # O nome pode ser versionado (thumbnail-v2.png) para furar o cache de 1 ano.
        thumbnail = template.assets["thumbnail"]
        assert thumbnail.startswith(f"/app_data/templates/{template_dir.name}/static/thumbnail")
        assert thumbnail.endswith(".png")


TEMPLATES_ROOT = Path(__file__).resolve().parents[4] / "templates"
RAINHA_TEMPLATES = sorted(
    path.name
    for path in TEMPLATES_ROOT.glob("rainha-*")
    if (path / "template.json").is_file()
)
# Polígonos superamostrados já levaram um template.json a 48 MB; o JSON é
# validado e gravado no banco a cada inicialização.
MAX_TEMPLATE_JSON_BYTES = 12 * 1024 * 1024


def test_rainha_template_pack_is_bundled():
    assert len(RAINHA_TEMPLATES) == 60


@pytest.mark.parametrize("template_name", RAINHA_TEMPLATES)
def test_rainha_templates_use_bundled_template_conventions(template_name):
    template_dir = TEMPLATES_ROOT / template_name
    template_json = template_dir / "template.json"
    assert template_json.stat().st_size <= MAX_TEMPLATE_JSON_BYTES
    raw = json.loads(template_json.read_text(encoding="utf-8"))

    template = default_templates._load_default_template(template_dir)
    assert template.id == template_name
    assert template.name.startswith("Rainha do PPT - ")
    assert (template_dir / raw["thumbnail"]).is_file()
    layouts = template.layouts["layouts"]
    assert len(layouts) >= 8
    for layout in layouts:
        # Descrições geradas por regra ("... with N text blocks") não orientam
        # a escolha de layout.
        assert not re.search(r"\bwith \d+ text blocks\b", layout["description"]), (
            layout["id"]
        )
    assert raw["fonts"]
    for font_path in raw["fonts"].values():
        assert (template_dir / font_path).is_file(), font_path

    images: list[dict[str, Any]] = []

    def visit(value: Any) -> None:
        if isinstance(value, dict):
            if value.get("type") == "image":
                images.append(value)
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(raw["layouts"])
    editable = [image for image in images if image.get("decorative") is False]
    for image in editable:
        expected = (
            "/static/icons/placeholder.svg"
            if image.get("is_icon")
            else "/static/images/replaceable_template_image.png"
        )
        assert image["data"] == expected, image.get("name")
        if not image.get("is_icon"):
            # Pictogramas minúsculos trocados por foto gerada quebram o slide.
            assert max(image["size"].values()) >= 40, image.get("name")
    logos = [image for image in images if image.get("name") == "logo"]
    assert all(image["decorative"] is True for image in logos)
    for image in images:
        if str(image.get("data", "")).startswith("static/"):
            assert (template_dir / image["data"]).is_file(), image["data"]

    def has_editable(value: Any) -> bool:
        if isinstance(value, dict):
            if value.get("decorative") is False:
                return True
            return any(has_editable(child) for child in value.values())
        if isinstance(value, list):
            return any(has_editable(child) for child in value)
        return False

    for layout in raw["layouts"]:
        assert has_editable(layout["components"]), layout["id"]
        # Abaixo de 0,8 as linhas de um título com quebra se encavalam no
        # editor (era o caso dos títulos do TCC, com 0,7).
        for text in _layout_texts(layout).values():
            assert (text["font"].get("line_height") or 1) >= 0.8, (
                layout["id"],
                text.get("name"),
            )


def _layout_texts(layout: dict[str, Any]) -> dict[str, dict[str, Any]]:
    texts = {}
    for component in layout["components"]:
        for element in component.get("elements", []):
            if element.get("type") == "text":
                texts[element.get("name")] = element
    return texts


def _first_layout_texts(template_name: str) -> dict[str, dict[str, Any]]:
    raw = json.loads(
        (TEMPLATES_ROOT / template_name / "template.json").read_text(encoding="utf-8")
    )
    return _layout_texts(raw["layouts"][0])


def test_rainha_midia_kit_02_cover_name_fits_on_one_line():
    # O nome quebrava em duas linhas numa caixa de 327 px e, centralizado na
    # vertical, subia sobre "Mídia Kit". Estimativa conservadora: 0,6 em/caractere.
    texts = _first_layout_texts("rainha-midia-kit-02")
    name = texts["heading"]
    text = "".join(run["text"] for run in name["runs"])
    assert len(text) * name["font"]["size"] * 0.6 <= name["size"]["width"]


def test_rainha_portfolio_03_cover_subtitle_starts_below_the_name():
    texts = _first_layout_texts("rainha-portfolio-03")
    title, subtitle = texts["title"], texts["heading"]
    title_bottom = title["position"]["y"] + title["size"]["height"]
    assert subtitle["position"]["y"] >= title_bottom


def test_resolve_default_template_id_maps_public_name_to_json_id():
    templates_root = Path(__file__).resolve().parents[4] / "templates"

    assert default_templates.resolve_default_template_id(
        "general", templates_root
    ) == "general"


def test_resolve_default_template_id_rejects_paths(tmp_path):
    assert default_templates.resolve_default_template_id("../general", tmp_path) is None
