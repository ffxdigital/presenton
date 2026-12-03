import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import ForeignKey
from sqlmodel import Column, DateTime, Field, SQLModel

from utils.datetime_utils import get_current_utc_datetime


class CreditGrant(SQLModel, table=True):
    """Lote de créditos concedido a um usuário (plano, avulso, admin, boas-vindas).

    O consumo sai primeiro dos lotes que vencem antes. O saldo é a soma de
    `remaining` dos lotes ainda válidos; o lote `overdraft` guarda o valor
    negativo quando uma geração termina com o saldo já zerado (limite soft).

    Não entra em `_STRICT_OWNER_MODELS` pelo mesmo motivo de `Subscription`:
    o admin concede créditos a outros usuários.
    """

    __tablename__ = "credit_grants"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        sa_column=Column(
            ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True
        )
    )
    # "welcome", "plan_cycle", "topup", "admin" ou "overdraft"
    source: str = Field(max_length=24)
    credits: float = Field(default=0.0)
    remaining: float = Field(default=0.0)
    expires_at: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True, index=True)
    )
    note: Optional[str] = Field(default=None, max_length=256)
    created_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False),
        default_factory=get_current_utc_datetime,
    )
