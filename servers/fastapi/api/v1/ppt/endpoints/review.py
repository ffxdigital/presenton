import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from models.sql.presentation import PresentationModel
from models.sql.slide import SlideModel
from services.billing.refunds import billed_generation
from services.database import get_async_session
from services.reviewer import is_reviewer_enabled, review_presentation

REVIEW_ROUTER = APIRouter(prefix="/review", tags=["Review"])


@REVIEW_ROUTER.get("/status")
async def review_status():
    return {"enabled": is_reviewer_enabled()}


@REVIEW_ROUTER.post("/{id}")
async def review(id: uuid.UUID, sql_session: AsyncSession = Depends(get_async_session)):
    if not is_reviewer_enabled():
        raise HTTPException(404, "Revisor desligado")
    presentation = await sql_session.get(PresentationModel, id)
    if not presentation:
        raise HTTPException(404, "Presentation not found")
    slides = list(
        await sql_session.scalars(
            select(SlideModel)
            .where(SlideModel.presentation == id)
            .order_by(SlideModel.index)
        )
    )
    if not slides:
        raise HTTPException(409, "A apresentação ainda não tem slides")
    # Revisão que falha não é cobrada; os slides já entregues continuam pagos.
    async with billed_generation(id, delivers=True):
        return await review_presentation(presentation, slides)
