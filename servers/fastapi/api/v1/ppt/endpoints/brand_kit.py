import asyncio
import logging
import os
import uuid
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from api.v1.auth.context import get_current_owner_id
from models.sql.brand_kit import BrandKit
from services.billing.enforcement import feature_denied_response
from services import brand_import_service, brand_pptx_import_service
from services.brand_kit_service import (
    brand_kit_enabled,
    get_owner_brand_kit,
    owner_can_use_brand_kit,
)
from services.database import get_async_session
from services.signup import ratelimit
from utils.asset_directory_utils import (
    filesystem_image_path_to_app_data_url,
    get_images_directory,
)
from utils.datetime_utils import get_current_utc_datetime
from utils.safe_fetch import MAX_URL_LENGTH, FetchError, UnsafeUrlError
from utils.brand_pptx_import import MAX_PPTX_BYTES, PptxImportError
from utils.brand_kit import (
    MAX_RASTER_LOGO_BYTES,
    MAX_SVG_LOGO_BYTES,
    BrandColors,
    BrandFont,
    BrandKitInput,
    BrandSlideOptions,
    LogoValidationError,
    build_brand_theme,
    detect_logo_format,
    sanitize_svg,
    validate_raster_logo,
)

LOGGER = logging.getLogger(__name__)

# Cada importação faz o servidor baixar um site: limita por conta (em memória,
# por processo, como o limite do cadastro).
BRAND_IMPORT_LIMIT = 20
BRAND_IMPORT_WINDOW_SECONDS = 3600

BRAND_KIT_ROUTER = APIRouter(prefix="/brand-kit", tags=["Brand Kit"])

_LOGO_EXTENSIONS = {"png": ".png", "jpeg": ".jpg", "svg": ".svg"}
_LOGO_FIELDS = {"light": "logo_light_path", "dark": "logo_dark_path"}

LogoVariant = Literal["light", "dark"]


class BrandKitResponse(BaseModel):
    id: uuid.UUID
    name: str
    enabled: bool
    colors: dict[str, Any]
    heading_font: Optional[dict[str, Any]] = None
    body_font: Optional[dict[str, Any]] = None
    voice: Optional[str] = None
    guidelines: Optional[dict[str, Any]] = None
    slide_options: dict[str, Any]
    logo_light_url: Optional[str] = None
    logo_dark_url: Optional[str] = None
    theme: dict[str, Any]
    warnings: list[str]


def _require_owner_id() -> uuid.UUID:
    owner_id = get_current_owner_id()
    if owner_id is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    return owner_id


_get_kit = get_owner_brand_kit


def _to_response(kit: BrandKit) -> BrandKitResponse:
    body_font = BrandFont(**kit.body_font) if kit.body_font else None
    theme, warnings = build_brand_theme(BrandColors(**kit.colors), body_font)

    def url(path: Optional[str]) -> Optional[str]:
        return filesystem_image_path_to_app_data_url(path) if path else None

    return BrandKitResponse(
        id=kit.id,
        name=kit.name,
        enabled=kit.enabled,
        colors=kit.colors,
        heading_font=kit.heading_font,
        body_font=kit.body_font,
        voice=kit.voice,
        guidelines=kit.guidelines,
        slide_options=BrandSlideOptions(**(kit.slide_options or {})).model_dump(),
        logo_light_url=url(kit.logo_light_path),
        logo_dark_url=url(kit.logo_dark_path),
        theme=theme.model_dump(),
        warnings=warnings,
    )


def _remove_file(path: Optional[str]) -> None:
    if not path:
        return
    try:
        os.remove(path)
    except FileNotFoundError:
        pass
    except OSError:
        LOGGER.warning("Could not remove brand logo file %s", path)


_validate_raster = validate_raster_logo


class BrandKitStatusResponse(BaseModel):
    generation_enabled: bool
    # False quando o plano da conta não inclui o Kit de Marca.
    plan_allowed: bool = True


@BRAND_KIT_ROUTER.get("/status", response_model=BrandKitStatusResponse)
async def get_brand_kit_status(sql_session: AsyncSession = Depends(get_async_session)):
    """Diz à interface se o servidor aplica o kit (flag) e se o plano o inclui."""
    return BrandKitStatusResponse(
        generation_enabled=brand_kit_enabled(),
        plan_allowed=await owner_can_use_brand_kit(sql_session, get_current_owner_id()),
    )


class BrandStylesResponse(BaseModel):
    enabled: bool
    styles: list[dict[str, Any]]


@BRAND_KIT_ROUTER.get("/styles", response_model=BrandStylesResponse)
async def get_brand_styles():
    """Estilos da Rainha (catálogo estático) para o seletor do modo Inteligente."""
    from services.brand_styles import list_brand_styles

    enabled = brand_kit_enabled()
    return BrandStylesResponse(enabled=enabled, styles=list_brand_styles() if enabled else [])


@BRAND_KIT_ROUTER.get("", response_model=Optional[BrandKitResponse])
async def get_brand_kit(sql_session: AsyncSession = Depends(get_async_session)):
    kit = await _get_kit(sql_session, _require_owner_id())
    return _to_response(kit) if kit else None


@BRAND_KIT_ROUTER.put("", response_model=BrandKitResponse)
async def put_brand_kit(
    data: BrandKitInput, sql_session: AsyncSession = Depends(get_async_session)
):
    owner_id = _require_owner_id()
    if not await owner_can_use_brand_kit(sql_session, owner_id):
        return feature_denied_response("brand_kit")
    kit = await _get_kit(sql_session, owner_id)
    if kit is None:
        kit = BrandKit(owner_id=owner_id, created_at=get_current_utc_datetime(),
            updated_at=get_current_utc_datetime(),)
    kit.name = data.name.strip()
    kit.enabled = data.enabled
    kit.colors = data.colors.model_dump(exclude_none=True)
    kit.heading_font = data.heading_font.model_dump() if data.heading_font else None
    kit.body_font = data.body_font.model_dump() if data.body_font else None
    kit.voice = data.voice.strip() if data.voice and data.voice.strip() else None
    kit.guidelines = data.guidelines.to_storage() if data.guidelines else None
    kit.slide_options = data.slide_options.to_storage() if data.slide_options else None
    sql_session.add(kit)
    try:
        await sql_session.commit()
    except IntegrityError:
        await sql_session.rollback()
        raise HTTPException(status_code=409, detail="Brand kit already exists")
    return _to_response(kit)


@BRAND_KIT_ROUTER.delete("", status_code=204)
async def delete_brand_kit(sql_session: AsyncSession = Depends(get_async_session)):
    kit = await _get_kit(sql_session, _require_owner_id())
    if kit is None:
        return None
    paths = [kit.logo_light_path, kit.logo_dark_path]
    await sql_session.delete(kit)
    await sql_session.commit()
    for path in paths:
        _remove_file(path)
    return None


class BrandImportRequest(BaseModel):
    url: str = Field(min_length=1, max_length=MAX_URL_LENGTH)


class BrandImportLogo(BaseModel):
    format: Literal["png", "jpeg", "svg"]
    data_base64: str
    variant: LogoVariant
    source_url: str


class BrandImportResponse(BaseModel):
    source_url: str
    name: Optional[str] = None
    colors: dict[str, str]
    heading_font: Optional[dict[str, str]] = None
    body_font: Optional[dict[str, str]] = None
    unmatched_fonts: list[str]
    logo: Optional[BrandImportLogo] = None
    stylesheets_read: int


@BRAND_KIT_ROUTER.post("/import", response_model=BrandImportResponse)
async def import_brand_kit(
    body: BrandImportRequest,
    sql_session: AsyncSession = Depends(get_async_session),
):
    """Sugere nome, cores, fontes e logo a partir de um site. Não grava nada."""
    owner_id = _require_owner_id()
    if not await owner_can_use_brand_kit(sql_session, owner_id):
        return feature_denied_response("brand_kit")
    if not ratelimit.allow(
        f"brand-import:{owner_id}",
        limit=BRAND_IMPORT_LIMIT,
        window_seconds=BRAND_IMPORT_WINDOW_SECONDS,
    ):
        raise HTTPException(
            status_code=429,
            detail="Muitas importações de site em pouco tempo. Tente de novo mais tarde.",
        )
    try:
        result = await asyncio.wait_for(
            brand_import_service.import_brand_from_url(body.url),
            timeout=brand_import_service.IMPORT_TIMEOUT_SECONDS,
        )
    except UnsafeUrlError as exc:
        raise HTTPException(status_code=400, detail=f"Endereço não permitido: {exc}.") from exc
    except FetchError as exc:
        raise HTTPException(status_code=422, detail=f"Não foi possível ler o site: {exc}.") from exc
    except asyncio.TimeoutError as exc:
        raise HTTPException(status_code=504, detail="O site demorou demais para responder.") from exc
    LOGGER.info(
        "Brand kit import: colors=%s fonts=%s logo=%s",
        sorted(result["colors"]),
        [bool(result["heading_font"]), bool(result["body_font"])],
        bool(result["logo"]),
    )
    return result


class BrandPptxImportResponse(BaseModel):
    source_name: str
    name: Optional[str] = None
    theme_name: Optional[str] = None
    colors: dict[str, Any]
    heading_font: Optional[dict[str, str]] = None
    body_font: Optional[dict[str, str]] = None
    unmatched_fonts: list[str]
    logo: Optional[BrandImportLogo] = None
    voice: Optional[str] = None
    guidelines: Optional[dict[str, Any]] = None
    ai_used: bool
    slides_read: int


PPTX_IMPORT_TIMEOUT_SECONDS = 60.0


@BRAND_KIT_ROUTER.post("/import-pptx", response_model=BrandPptxImportResponse)
async def import_brand_kit_from_pptx(
    file: UploadFile = File(...),
    sql_session: AsyncSession = Depends(get_async_session),
):
    """Sugere nome, cores, fontes, logo, voz e diretrizes a partir de um .pptx. Não grava nada."""
    owner_id = _require_owner_id()
    if not await owner_can_use_brand_kit(sql_session, owner_id):
        return feature_denied_response("brand_kit")
    if not ratelimit.allow(
        f"brand-import-pptx:{owner_id}",
        limit=BRAND_IMPORT_LIMIT,
        window_seconds=BRAND_IMPORT_WINDOW_SECONDS,
    ):
        raise HTTPException(
            status_code=429,
            detail="Muitas importações em pouco tempo. Tente de novo mais tarde.",
        )
    content = await file.read(MAX_PPTX_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="O arquivo enviado está vazio.")
    if len(content) > MAX_PPTX_BYTES:
        raise HTTPException(status_code=413, detail="O arquivo passa de 50 MB.")
    try:
        result = await asyncio.wait_for(
            brand_pptx_import_service.import_brand_from_pptx(content, file.filename or ""),
            timeout=PPTX_IMPORT_TIMEOUT_SECONDS,
        )
    except PptxImportError as exc:
        raise HTTPException(status_code=422, detail=f"Não foi possível ler o arquivo: {exc}.") from exc
    except asyncio.TimeoutError as exc:
        raise HTTPException(status_code=504, detail="A leitura do arquivo demorou demais.") from exc
    LOGGER.info(
        "Brand kit PPTX import: colors=%s fonts=%s logo=%s ai=%s slides=%s",
        sorted(result["colors"]),
        [bool(result["heading_font"]), bool(result["body_font"])],
        bool(result["logo"]),
        result["ai_used"],
        result["slides_read"],
    )
    return result


@BRAND_KIT_ROUTER.post("/logo", response_model=BrandKitResponse)
async def upload_brand_logo(
    variant: LogoVariant = Query(...),
    file: UploadFile = File(...),
    sql_session: AsyncSession = Depends(get_async_session),
):
    owner_id = _require_owner_id()
    if not await owner_can_use_brand_kit(sql_session, owner_id):
        return feature_denied_response("brand_kit")
    kit = await _get_kit(sql_session, owner_id)
    if kit is None:
        raise HTTPException(
            status_code=404, detail="Create the brand kit before uploading a logo"
        )

    content = await file.read(max(MAX_RASTER_LOGO_BYTES, MAX_SVG_LOGO_BYTES) + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded logo is empty")
    try:
        kind = detect_logo_format(content)
        if kind == "svg":
            content = sanitize_svg(content)
        else:
            _validate_raster(content, kind)
    except LogoValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    directory = os.path.join(get_images_directory(), "brand")
    os.makedirs(directory, exist_ok=True)
    path = os.path.join(
        directory, f"logo-{variant}-{uuid.uuid4().hex[:12]}{_LOGO_EXTENSIONS[kind]}"
    )
    with open(path, "wb") as handle:
        handle.write(content)

    field = _LOGO_FIELDS[variant]
    previous = getattr(kit, field)
    setattr(kit, field, path)
    sql_session.add(kit)
    try:
        await sql_session.commit()
    except Exception:
        await sql_session.rollback()
        _remove_file(path)
        raise
    _remove_file(previous)
    return _to_response(kit)


@BRAND_KIT_ROUTER.delete("/logo", response_model=BrandKitResponse)
async def delete_brand_logo(
    variant: LogoVariant = Query(...),
    sql_session: AsyncSession = Depends(get_async_session),
):
    kit = await _get_kit(sql_session, _require_owner_id())
    if kit is None:
        raise HTTPException(status_code=404, detail="Brand kit not found")
    field = _LOGO_FIELDS[variant]
    previous = getattr(kit, field)
    setattr(kit, field, None)
    sql_session.add(kit)
    await sql_session.commit()
    _remove_file(previous)
    return _to_response(kit)
