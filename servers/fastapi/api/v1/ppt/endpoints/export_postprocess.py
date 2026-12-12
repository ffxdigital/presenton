import asyncio
import os
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from api.v1.auth.context import get_current_owner_id, get_current_owner_is_admin
from models.sql.presentation import PresentationModel
from services.database import get_async_session
from services.export_task_service import EXPORT_TASK_SERVICE
from utils.get_env import get_app_data_directory_env
from utils.pptx_font_report import font_report

EXPORT_POSTPROCESS_ROUTER = APIRouter(prefix="/export", tags=["export"])


class PostprocessPptxRequest(BaseModel):
    path: str
    native_charts: dict[str, Any] | None = None
    # Quando informado, o tema do Kit de Marca da apresentação vai para o tema do PPTX.
    presentation_id: uuid.UUID | None = None


class PostprocessPptxResponse(BaseModel):
    native_charts: dict[str, Any] | None = None
    embedded_fonts: dict[str, Any] | None = None


def _resolve_export_path(path: str) -> str:
    """Aceita só um .pptx dentro de `<app_data>/exports` que o chamador pode alterar.

    O endpoint reescreve o arquivo no lugar, então o caminho é validado como em
    `_move_export_to_owner`: raiz de exports (arquivo recém-gerado, ainda sem dono)
    ou a pasta do próprio usuário. Pasta de outro usuário e fora de exports são recusadas.
    """
    app_data = get_app_data_directory_env()
    if not app_data:
        raise HTTPException(status_code=500, detail="APP_DATA_DIRECTORY is required")
    exports_root = os.path.realpath(os.path.join(app_data, "exports"))
    resolved = os.path.realpath(path)
    if not resolved.lower().endswith(".pptx"):
        raise HTTPException(status_code=400, detail="Only .pptx exports can be post-processed")
    try:
        inside = os.path.commonpath([resolved, exports_root]) == exports_root
    except ValueError:
        inside = False
    if not inside or resolved == exports_root:
        raise HTTPException(status_code=400, detail="Path is outside the exports directory")
    parts = os.path.relpath(resolved, exports_root).split(os.sep)
    if parts[0] == "users":
        owner_id = get_current_owner_id()
        allowed = get_current_owner_is_admin() or (
            owner_id is not None and len(parts) > 2 and parts[1] == str(owner_id)
        )
        if not allowed:
            raise HTTPException(status_code=403, detail="Export belongs to another user")
    if not os.path.isfile(resolved):
        raise HTTPException(status_code=404, detail="Export file not found")
    return resolved


@EXPORT_POSTPROCESS_ROUTER.post("/postprocess-pptx", response_model=PostprocessPptxResponse)
async def postprocess_pptx(
    body: PostprocessPptxRequest, sql_session: AsyncSession = Depends(get_async_session)
) -> PostprocessPptxResponse:
    """Pós-processa um PPTX gerado pelo runner do Next.js (gráficos, tema da marca e fontes)."""
    resolved = _resolve_export_path(body.path)
    brand_theme = None
    if body.presentation_id is not None:
        # O listener de escopo por dono já esconde apresentação de outro usuário.
        presentation = await sql_session.get(PresentationModel, body.presentation_id)
        theme = presentation.theme if presentation else None
        brand_theme = theme if isinstance(theme, dict) and theme.get("source") == "brand_kit" else None
    native_charts, embedded_fonts = await EXPORT_TASK_SERVICE.postprocess_pptx(
        resolved, body.native_charts, brand_theme
    )
    return PostprocessPptxResponse(native_charts=native_charts, embedded_fonts=embedded_fonts)


class PptxFontsRequest(BaseModel):
    path: str


class PptxFontsResponse(BaseModel):
    fonts: list[dict[str, Any]]
    # Fontes que o PowerPoint não vai achar sozinho: usadas, não embutidas.
    missing: list[dict[str, Any]]


@EXPORT_POSTPROCESS_ROUTER.post("/pptx-fonts", response_model=PptxFontsResponse)
async def pptx_fonts(body: PptxFontsRequest) -> PptxFontsResponse:
    """Lista as fontes do PPTX exportado e quais precisam estar instaladas (só leitura)."""
    resolved = _resolve_export_path(body.path)

    def read() -> list[dict[str, Any]]:
        with open(resolved, "rb") as source:
            return font_report(source.read())

    fonts = await asyncio.to_thread(read)
    return PptxFontsResponse(fonts=fonts, missing=[f for f in fonts if not f["embedded"]])
