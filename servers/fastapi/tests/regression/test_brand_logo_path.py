"""O caminho do logo gravado nunca vem do texto recebido (alerta CodeQL de path injection)."""

import os

import pytest

from api.v1.ppt.endpoints import brand_kit


@pytest.fixture
def images_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(brand_kit, "get_images_directory", lambda: str(tmp_path))
    return tmp_path


@pytest.mark.parametrize("variant", ["light", "dark", "auto"])
def test_write_logo_stays_inside_brand_directory(images_dir, variant):
    path = brand_kit._write_logo(variant, "png", b"x", auto=False)
    brand_dir = os.path.realpath(images_dir / "brand")
    assert os.path.commonpath([brand_dir, path]) == brand_dir
    assert os.path.basename(path).startswith(f"logo-{variant}-")


@pytest.mark.parametrize("variant", ["../../etc/x", "light/../../x", "", "LIGHT"])
def test_write_logo_rejects_unknown_variant(images_dir, variant):
    with pytest.raises(ValueError):
        brand_kit._write_logo(variant, "png", b"x", auto=False)
    assert not list(images_dir.rglob("logo-*"))


def test_write_logo_rejects_unknown_format(images_dir):
    with pytest.raises(ValueError):
        brand_kit._write_logo("light", "exe", b"x", auto=False)
