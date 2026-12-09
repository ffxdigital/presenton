from datetime import datetime
from typing import Optional
import uuid

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Integer, String
from sqlmodel import Field, SQLModel

from api.v1.auth.context import get_current_owner_id
from utils.datetime_utils import get_current_utc_datetime


class FontUpload(SQLModel, table=True):
    __tablename__ = "font_uploads"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    # Dono da fonte. Nulo só em instalação sem contas (desktop) ou num arquivo
    # órfão antes de existir um admin; nesse caso, ninguém com conta o vê.
    owner_id: Optional[uuid.UUID] = Field(
        default_factory=get_current_owner_id,
        exclude=True,
        sa_column=Column(
            ForeignKey("user.id", ondelete="CASCADE"), nullable=True, index=True
        ),
    )
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, default=get_current_utc_datetime
        ),
    )
    filename: str
    path: str
    normalized_family_name: str = Field(index=True)
    family_name: Optional[str] = Field(sa_column=Column(String), default=None)
    subfamily_name: Optional[str] = Field(sa_column=Column(String), default=None)
    full_name: Optional[str] = Field(sa_column=Column(String), default=None)
    postscript_name: Optional[str] = Field(sa_column=Column(String), default=None)
    weight_class: Optional[int] = Field(sa_column=Column(Integer), default=None)
    width_class: Optional[int] = Field(sa_column=Column(Integer), default=None)
    format: Optional[str] = Field(sa_column=Column(String), default=None)
    size_bytes: int
    extras: Optional[dict] = Field(sa_column=Column(JSON), default=None)
