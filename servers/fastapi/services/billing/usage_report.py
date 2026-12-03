"""Agregação do consumo registrado, para a visão do administrador."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any, Optional

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.sql.usage_event import UsageEvent
from models.sql.user import User
from utils.datetime_utils import get_current_utc_datetime

# O filtro automático por dono ficaria restrito ao próprio admin; o relatório
# precisa enxergar todos os usuários.
_ALL_OWNERS = {"skip_owner_scope": True}


def _totals(row: Any) -> dict[str, Any]:
    return {
        "events": int(row.events or 0),
        "input_tokens": int(row.input_tokens or 0),
        "output_tokens": int(row.output_tokens or 0),
        "images": int(row.images or 0),
        "credits": round(float(row.credits or 0), 4),
    }


def _aggregates() -> list[Any]:
    return [
        func.count(UsageEvent.id).label("events"),
        func.sum(UsageEvent.input_tokens).label("input_tokens"),
        func.sum(UsageEvent.output_tokens).label("output_tokens"),
        func.sum(UsageEvent.images).label("images"),
        func.sum(UsageEvent.credits).label("credits"),
    ]


async def summarize_usage(
    session: AsyncSession, *, days: int = 30, owner_id: Optional[uuid.UUID] = None
) -> dict[str, Any]:
    """Totais, consumo por usuário e por dia nos últimos `days` dias."""
    days = max(1, min(int(days), 365))
    since = get_current_utc_datetime() - timedelta(days=days)
    in_window = UsageEvent.created_at >= since
    if owner_id is not None:
        in_window = and_(in_window, UsageEvent.owner_id == owner_id)

    total_row = (
        await session.execute(
            select(*_aggregates()).where(in_window),
            execution_options=_ALL_OWNERS,
        )
    ).one()

    by_user_rows = (
        await session.execute(
            select(UsageEvent.owner_id, User.username, *_aggregates())
            .select_from(UsageEvent)
            .join(User, User.id == UsageEvent.owner_id, isouter=True)
            .where(in_window)
            .group_by(UsageEvent.owner_id, User.username)
            .order_by(func.sum(UsageEvent.credits).desc()),
            execution_options=_ALL_OWNERS,
        )
    ).all()

    day_column = func.date(UsageEvent.created_at)
    by_day_rows = (
        await session.execute(
            select(day_column.label("day"), *_aggregates())
            .where(in_window)
            .group_by(day_column)
            .order_by(day_column),
            execution_options=_ALL_OWNERS,
        )
    ).all()

    return {
        "days": days,
        "totals": _totals(total_row),
        "by_user": [
            {
                "user_id": str(row.owner_id) if row.owner_id else None,
                "username": row.username,
                **_totals(row),
            }
            for row in by_user_rows
        ],
        "by_day": [{"day": str(row.day), **_totals(row)} for row in by_day_rows],
    }
