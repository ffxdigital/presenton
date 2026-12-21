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
from services import brand_import_service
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
# "auto": o app olha o logo e decide se ele é escuro (fundo claro) ou claro (fundo escuro).
LogoUploadVariant = Literal["light", "dark", "auto"]
_AUTO_MARK = "-auto-"


def _is_auto_logo(path: Optional[str]) -> bool:
    return bool(path) and _AUTO_MARK in os.path.basename(path or "")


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
    # True quando a versão foi gerada pelo app (logo sobre base de contraste), não enviada pela pessoa.
    logo_light_auto: bool = False
    logo_dark_auto: bool = False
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
        logo_light_auto=_is_auto_logo(kit.logo_light_path),
        logo_dark_auto=_is_auto_logo(kit.logo_dark_path),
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
    # False: o plano da conta não inclui o Kit de Marca; a lista vem vazia.
    plan_allowed: bool = True
    styles: list[dict[str, Any]]


@BRAND_KIT_ROUTER.get("/styles", response_model=BrandStylesResponse)
async def get_brand_styles(sql_session: AsyncSession = Depends(get_async_session)):
    """Estilos da Rainha (catálogo estático) para o seletor do modo Inteligente.

    Recurso dos planos pagos, como o kit da conta: sem plano com `brand_kit` a lista vem vazia.
    """
    from services.brand_styles import list_brand_styles

    enabled = brand_kit_enabled()
    plan_allowed = await owner_can_use_brand_kit(sql_session, get_current_owner_id())
    return BrandStylesResponse(
        enabled=enabled,
        plan_allowed=plan_allowed,
        styles=list_brand_styles() if enabled and plan_allowed else [],
    )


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
    graph: list[str] = Field(default_factory=list)
    # Cores de marca realmente encontradas além da principal, da mais à menos usada.
    accents: list[str] = Field(default_factory=list)
    heading_font: Optional[dict[str, str]] = None
    body_font: Optional[dict[str, str]] = None
    unmatched_fonts: list[str]
    font_substitutions: list[dict[str, str]] = Field(default_factory=list)
    footer_text: Optional[str] = None
    closing_contact: Optional[str] = None
    logo: Optional[BrandImportLogo] = None
    stylesheets_read: int
    site_summary: Optional[str] = None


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


@BRAND_KIT_ROUTER.post("/import-pptx", response_model=BrandImportResponse)
async def import_brand_kit_from_pptx(
    file: UploadFile = File(...),
    sql_session: AsyncSession = Depends(get_async_session),
):
    """Sugere nome, cores, fontes e logo a partir de uma apresentação. Não grava nada."""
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
            detail="Muitas importações em pouco tempo. Tente de novo mais tarde.",
        )
    content = await file.read(brand_import_service.MAX_PPTX_BYTES + 1)
    try:
        return await asyncio.to_thread(
            brand_import_service.import_brand_from_pptx, content, file.filename or ""
        )
    except brand_import_service.PptxImportError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


_LOGO_SIDES = {"light": "light", "dark": "dark", "auto": "auto"}


def _write_logo(variant: str, kind: str, content: bytes, *, auto: bool) -> str:
    # O nome do arquivo só usa constantes (nunca o texto recebido) e o caminho final
    # precisa ficar dentro da pasta de logos.
    side = _LOGO_SIDES.get(variant)
    extension = _LOGO_EXTENSIONS.get(kind)
    if side is None or extension is None:
        raise ValueError("Variante ou formato de logo inválido")
    directory = os.path.realpath(os.path.join(get_images_directory(), "brand"))
    os.makedirs(directory, exist_ok=True)
    mark = "auto-" if auto else ""
    path = os.path.realpath(
        os.path.join(directory, f"logo-{side}-{mark}{uuid.uuid4().hex[:12]}{extension}")
    )
    if os.path.commonpath([directory, path]) != directory:
        raise ValueError("Caminho do logo fora da pasta permitida")
    with open(path, "wb") as handle:
        handle.write(content)
    return path


@BRAND_KIT_ROUTER.post("/logo", response_model=BrandKitResponse)
async def upload_brand_logo(
    variant: LogoUploadVariant = Query(...),
    file: UploadFile = File(...),
    sql_session: AsyncSession = Depends(get_async_session),
):
    """Envia o logo. ``variant=auto`` (o campo único "Logo da empresa") deixa o app decidir o lado
    e gerar a versão do fundo oposto sobre uma base de contraste; ``light``/``dark`` enviam a
    versão para aquele fundo (o link "Tenho uma versão para fundo escuro")."""
    from utils.brand_logo_plate import plated_logo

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

    side = variant
    if variant == "auto":
        side = brand_import_service.logo_variant(content, kind)
    path = _write_logo(side, kind, content, auto=False)
    written = [path]
    previous: list[Optional[str]] = []

    field = _LOGO_FIELDS[side]
    previous.append(getattr(kit, field))
    setattr(kit, field, path)

    # A versão do outro fundo: só o campo único gera; só ocupa a vaga vazia ou uma gerada antes.
    other_side = "dark" if side == "light" else "light"
    other_field = _LOGO_FIELDS[other_side]
    other_current = getattr(kit, other_field)
    if variant == "auto" and (not other_current or _is_auto_logo(other_current)):
        generated = plated_logo(content, kind, art_is_dark=side == "light")
        if generated:
            other_path = _write_logo(other_side, generated[0], generated[1], auto=True)
            written.append(other_path)
            previous.append(other_current)
            setattr(kit, other_field, other_path)
    sql_session.add(kit)
    try:
        await sql_session.commit()
    except Exception:
        await sql_session.rollback()
        for item in written:
            _remove_file(item)
        raise
    for item in previous:
        _remove_file(item)
    return _to_response(kit)


@BRAND_KIT_ROUTER.delete("/logo", response_model=BrandKitResponse)
async def delete_brand_logo(
    variant: LogoVariant = Query(...),
    sql_session: AsyncSession = Depends(get_async_session),
):
    kit = await _get_kit(sql_session, _require_owner_id())
    if kit is None:
        raise HTTPException(status_code=404, detail="Brand kit not found")
    removed: list[Optional[str]] = []
    field = _LOGO_FIELDS[variant]
    removed.append(getattr(kit, field))
    setattr(kit, field, None)
    # Sem o logo de origem, a versão gerada a partir dele não faz sentido sozinha.
    other_field = _LOGO_FIELDS["dark" if variant == "light" else "light"]
    other = getattr(kit, other_field)
    if _is_auto_logo(other):
        removed.append(other)
        setattr(kit, other_field, None)
    sql_session.add(kit)
    await sql_session.commit()
    for item in removed:
        _remove_file(item)
    return _to_response(kit)
