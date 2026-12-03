import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import ForeignKey
from sqlmodel import Column, DateTime, Field, SQLModel

from utils.datetime_utils import get_current_utc_datetime


class Subscription(SQLModel, table=True):
    """Assinatura de um usuário a um plano.

    Não entra em `_STRICT_OWNER_MODELS`: o admin cria assinaturas para outros
    usuários, e o carimbo automático de dono sobrescreveria `owner_id`. Todas as
    consultas filtram `owner_id` de forma explícita.
    """

    __tablename__ = "subscriptions"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        sa_column=Column(
            ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True
        )
    )
    plan_id: uuid.UUID = Field(
        sa_column=Column(ForeignKey("plans.id", ondelete="RESTRICT"), nullable=False)
    )
    # "active", "past_due" ou "canceled"
    status: str = Field(default="active", max_length=16, index=True)
    stripe_customer_id: Optional[str] = Field(default=None, max_length=128)
    stripe_subscription_id: Optional[str] = Field(default=None, max_length=128)
    current_period_start: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    current_period_end: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    cancel_at_period_end: bool = Field(default=False)
    created_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False),
        default_factory=get_current_utc_datetime,
    )
