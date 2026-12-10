from datetime import datetime
from typing import Optional
import uuid

from sqlalchemy import JSON, Boolean, Column, DateTime, ForeignKey, String
from sqlmodel import Field, SQLModel

from api.v1.auth.context import get_current_owner_id
from utils.datetime_utils import get_current_utc_datetime


class BrandKit(SQLModel, table=True):
    """Identidade visual de um usuário (um kit por dono no MVP).

    ``colors`` guarda só o que o cliente informou (primary, background, text,
    card, stroke e graph); o tema completo é derivado em
    ``utils.brand_kit.build_brand_theme``.
    """

    __tablename__ = "brand_kits"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: Optional[uuid.UUID] = Field(
        default_factory=get_current_owner_id,
        exclude=True,
        sa_column=Column(
            ForeignKey("user.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
            index=True,
        ),
    )
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, default=get_current_utc_datetime
        ),
    )
    updated_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True),
            nullable=False,
            default=get_current_utc_datetime,
            onupdate=get_current_utc_datetime,
        ),
    )
    name: str = Field(sa_column=Column(String(80), nullable=False), default="")
    enabled: bool = Field(sa_column=Column(Boolean, nullable=False), default=True)
    colors: dict = Field(sa_column=Column(JSON, nullable=False), default_factory=dict)
    heading_font: Optional[dict] = Field(sa_column=Column(JSON), default=None)
    body_font: Optional[dict] = Field(sa_column=Column(JSON), default=None)
    logo_light_path: Optional[str] = Field(sa_column=Column(String), default=None)
    logo_dark_path: Optional[str] = Field(sa_column=Column(String), default=None)
    voice: Optional[str] = Field(sa_column=Column(String), default=None)
    # Diretrizes de conteúdo (empresa, slogan, público, termos); formato em
    # ``utils.brand_kit.BrandGuidelines``.
    guidelines: Optional[dict] = Field(sa_column=Column(JSON), default=None)
    # Logo (canto, tamanho, escopo), rodapé e slide de encerramento; formato em
    # ``utils.brand_kit.BrandSlideOptions``. ``None`` = padrão.
    slide_options: Optional[dict] = Field(sa_column=Column(JSON), default=None)
