from datetime import datetime

from sqlmodel import Column, DateTime, Field, SQLModel

from utils.datetime_utils import get_current_utc_datetime


class StripeEvent(SQLModel, table=True):
    """Eventos do Stripe já processados; garante que um reenvio não duplica créditos."""

    __tablename__ = "stripe_events"

    id: str = Field(primary_key=True, max_length=128)
    type: str = Field(max_length=96)
    processed_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False),
        default_factory=get_current_utc_datetime,
    )
