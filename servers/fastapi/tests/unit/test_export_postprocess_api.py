import asyncio
import os
import uuid
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from api.v1.auth import context as auth_context
from api.v1.ppt.endpoints import export_postprocess as endpoint
from api.v1.ppt.router import API_V1_PPT_ROUTER
from services.export_task_service import ExportTaskService


@pytest.fixture
def exports(tmp_path, monkeypatch):
    app_data = tmp_path / "app_data"
    (app_data / "exports" / "users").mkdir(parents=True)
    monkeypatch.setattr(endpoint, "get_app_data_directory_env", lambda: str(app_data))
    return app_data / "exports"


def _file(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"PK")
    return str(path)


def _as_user(user_id, is_admin=False):
    owner = auth_context.set_current_owner_id(user_id)
    admin = auth_context.set_current_owner_is_admin(is_admin)
    return owner, admin


def _reset(tokens):
    auth_context.reset_current_owner_id(tokens[0])
    auth_context.reset_current_owner_is_admin(tokens[1])


def test_aceita_pptx_recem_exportado_na_raiz_de_exports(exports):
    path = _file(exports / "deck.pptx")
    assert endpoint._resolve_export_path(path) == os.path.realpath(path)


@pytest.mark.parametrize("relative", ["../fora.pptx", "../../etc/passwd.pptx"])
def test_recusa_caminho_fora_de_exports(exports, relative):
    path = _file((exports / relative).resolve())
    with pytest.raises(HTTPException) as error:
        endpoint._resolve_export_path(str(exports / relative))
    assert error.value.status_code == 400
    assert path  # o arquivo existe: a recusa vem do local, não da ausência


def test_recusa_symlink_que_escapa_de_exports(exports, tmp_path):
    outside = _file(tmp_path / "secreto.pptx")
    link = exports / "link.pptx"
    link.symlink_to(outside)
    with pytest.raises(HTTPException) as error:
        endpoint._resolve_export_path(str(link))
    assert error.value.status_code == 400


def test_recusa_extensao_diferente_de_pptx(exports):
    with pytest.raises(HTTPException) as error:
        endpoint._resolve_export_path(_file(exports / "deck.pdf"))
    assert error.value.status_code == 400


def test_arquivo_inexistente_devolve_404(exports):
    with pytest.raises(HTTPException) as error:
        endpoint._resolve_export_path(str(exports / "nao-existe.pptx"))
    assert error.value.status_code == 404


def test_pasta_de_outro_usuario_e_recusada_e_a_propria_aceita(exports):
    me, other = uuid.uuid4(), uuid.uuid4()
    mine = _file(exports / "users" / str(me) / "a.pptx")
    theirs = _file(exports / "users" / str(other) / "b.pptx")
    tokens = _as_user(me)
    try:
        assert endpoint._resolve_export_path(mine) == os.path.realpath(mine)
        with pytest.raises(HTTPException) as error:
            endpoint._resolve_export_path(theirs)
        assert error.value.status_code == 403
    finally:
        _reset(tokens)


def test_admin_alcanca_a_pasta_de_qualquer_usuario(exports):
    theirs = _file(exports / "users" / str(uuid.uuid4()) / "b.pptx")
    tokens = _as_user(uuid.uuid4(), is_admin=True)
    try:
        assert endpoint._resolve_export_path(theirs) == os.path.realpath(theirs)
    finally:
        _reset(tokens)


def test_endpoint_repassa_caminho_resolvido_e_payload_ao_servico(exports, monkeypatch):
    path = _file(exports / "deck.pptx")
    payload = {"status": "ok", "charts": [{"slide": 1}]}
    service = AsyncMock(return_value=({"replaced": 1, "skipped": []}, None))
    monkeypatch.setattr(endpoint.EXPORT_TASK_SERVICE, "postprocess_pptx", service)
    response = asyncio.run(
        endpoint.postprocess_pptx(endpoint.PostprocessPptxRequest(path=path, native_charts=payload))
    )
    service.assert_awaited_once_with(os.path.realpath(path), payload, None)
    assert response.native_charts == {"replaced": 1, "skipped": []}
    assert response.embedded_fonts is None


class _Session:
    def __init__(self, presentation):
        self.presentation = presentation

    async def get(self, model, key):
        return self.presentation


def _post_with_presentation(path, theme, monkeypatch):
    service = AsyncMock(return_value=(None, None))
    monkeypatch.setattr(endpoint.EXPORT_TASK_SERVICE, "postprocess_pptx", service)
    presentation = None if theme is False else type("P", (), {"theme": theme})()
    request = endpoint.PostprocessPptxRequest(path=path, presentation_id=uuid.uuid4())
    asyncio.run(endpoint.postprocess_pptx(request, _Session(presentation)))
    return service


def test_endpoint_envia_o_tema_so_quando_a_apresentacao_usa_kit_de_marca(exports, monkeypatch):
    path = _file(exports / "deck.pptx")
    theme = {"source": "brand_kit", "brand_name": "Acme"}
    service = _post_with_presentation(path, theme, monkeypatch)
    assert service.await_args.args[2] == theme
    for other in ({"source": "preset"}, None, False):  # False = apresentação inexistente/de outro dono
        service = _post_with_presentation(path, other, monkeypatch)
        assert service.await_args.args[2] is None


def test_rota_registrada_no_router_ppt_e_protegida_pela_autenticacao():
    paths = {route.path for route in API_V1_PPT_ROUTER.routes}
    assert "/api/v1/ppt/export/postprocess-pptx" in paths
    from api.middlewares import SessionAuthMiddleware  # noqa: WPS433

    assert SessionAuthMiddleware._requires_auth(object.__new__(SessionAuthMiddleware), "/api/v1/ppt/export/postprocess-pptx")


def test_servico_pos_processa_graficos_sempre_e_fontes_so_com_a_flag(tmp_path, monkeypatch):
    service = ExportTaskService()
    charts = AsyncMock(return_value={"replaced": 2, "skipped": []})
    fonts = AsyncMock(return_value={"embedded": {"Inter": ["regular"]}})
    monkeypatch.setattr(service, "_apply_native_charts", charts)
    monkeypatch.setattr(service, "_embed_fonts", fonts)

    monkeypatch.delenv("PRESENTON_EMBED_FONTS", raising=False)
    native, embedded = asyncio.run(service.postprocess_pptx("/x.pptx", {"status": "ok"}))
    assert native == {"replaced": 2, "skipped": []} and embedded is None
    fonts.assert_not_awaited()

    monkeypatch.setenv("PRESENTON_EMBED_FONTS", "1")
    native, embedded = asyncio.run(service.postprocess_pptx("/x.pptx", {"status": "ok"}))
    assert embedded == {"embedded": {"Inter": ["regular"]}}
    fonts.assert_awaited_once_with("/x.pptx")
