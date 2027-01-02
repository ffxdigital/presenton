import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import ForeignKey
from sqlmodel import Column, DateTime, Field, SQLModel

from utils.datetime_utils import get_current_utc_datetime


class UsageEvent(SQLModel, table=True):
    """Um registro de consumo (texto ou imagem) atribuído a um usuário.

    Tabela só de inclusão: serve de base para saldo, cobrança e relatórios.
    """

    __tablename__ = "usage_events"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: Optional[uuid.UUID] = Field(
        default=None,
        sa_column=Column(
            ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True
        ),
    )
    # "llm" ou "image"
    kind: str = Field(max_length=16, index=True)
    provider: Optional[str] = Field(default=None, max_length=64)
    model: Optional[str] = Field(default=None, max_length=128)
    input_tokens: int = Field(default=0)
    output_tokens: int = Field(default=0)
    images: int = Field(default=0)
    # True quando o provedor não informou o uso e os tokens foram estimados.
    estimated: bool = Field(default=False)
    credits: float = Field(default=0.0)
    # IA-1I: geração (id da apresentação) e seu desfecho: nulo em andamento,
    # "delivered" ou "refunded".
    generation_id: Optional[str] = Field(default=None, max_length=36, index=True)
    generation_outcome: Optional[str] = Field(default=None, max_length=16)
    created_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False, index=True),
        default_factory=get_current_utc_datetime,
    )
