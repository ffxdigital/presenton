import uuid
from datetime import datetime
from typing import Any, Optional

from sqlalchemy import JSON
from sqlmodel import Column, DateTime, Field, SQLModel

from utils.datetime_utils import get_current_utc_datetime


class Plan(SQLModel, table=True):
    """Plano de assinatura (catálogo global, editável pelo admin)."""

    __tablename__ = "plans"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    code: str = Field(max_length=64, unique=True, index=True)
    name: str = Field(max_length=128)
    description: Optional[str] = Field(default=None, max_length=512)
    price_cents: int = Field(default=0)
    currency: str = Field(default="BRL", max_length=8)
    # "month" ou "year"
    interval: str = Field(default="month", max_length=16)
    credits_per_period: float = Field(default=0.0)
    features: dict[str, Any] = Field(
        default_factory=dict, sa_column=Column(JSON, nullable=False)
    )
    stripe_price_id: Optional[str] = Field(default=None, max_length=128)
    is_active: bool = Field(default=True)
    sort_order: int = Field(default=0)
    created_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False),
        default_factory=get_current_utc_datetime,
    )
