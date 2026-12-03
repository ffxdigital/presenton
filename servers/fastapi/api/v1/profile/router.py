"""Perfil do usuário logado: dados, senha, sessões e exclusão da conta."""

import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import JSONResponse

from api.v1.auth.router import _set_login_cookie
from api.v1.auth.users import PASSWORD_HELPER, get_current_user, get_jwt_strategy
from models.sql.subscription import Subscription
from models.sql.user import User
from services.account_cleanup import remove_user_files
from services.database import get_async_session

API_V1_PROFILE_ROUTER = APIRouter(prefix="/api/v1/profile", tags=["Profile"])

_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ProfileUpdateRequest(BaseModel):
    email: Optional[str] = Field(default=None, max_length=255)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


def _serialize(user: User) -> dict:
    return {
        "id": str(user.id),
        "username": user.username,
        "email": user.email,
        "role": "admin" if user.is_superuser else "user",
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


def _check_password(user: User, password: str) -> None:
    verified, _ = PASSWORD_HELPER.verify_and_update(password, user.hashed_password)
    if not verified:
        raise HTTPException(status_code=403, detail="Senha atual incorreta")


@API_V1_PROFILE_ROUTER.get("")
async def get_profile(user: User = Depends(get_current_user)):
    return _serialize(user)


@API_V1_PROFILE_ROUTER.patch("")
async def update_profile(
    body: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    # Só contas com e-mail (cadastro público) podem editá-lo; o login é pelo usuário.
    if user.email is None:
        raise HTTPException(status_code=400, detail="Esta conta não usa e-mail")
    email = (body.email or "").strip().lower()
    if not _EMAIL_PATTERN.match(email):
        raise HTTPException(status_code=422, detail="E-mail inválido")
    taken = await session.scalar(
        select(User.id).where(func.lower(User.email) == email, User.id != user.id)
    )
    if taken is not None:
        raise HTTPException(status_code=409, detail="Este e-mail já está em uso")
    user.email = email
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Este e-mail já está em uso")
    return _serialize(user)


async def _reissue_session(user: User, request: Request) -> JSONResponse:
    """Depois de subir a versão, mantém só este dispositivo logado."""
    token = await get_jwt_strategy().write_token(user)
    response = JSONResponse({"success": True})
    _set_login_cookie(response, token, request)
    return response


@API_V1_PROFILE_ROUTER.post("/password")
async def change_password(
    body: ChangePasswordRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    if user.is_superuser:
        raise HTTPException(
            status_code=403,
            detail="A senha do administrador é gerenciada pelas configurações da instalação",
        )
    _check_password(user, body.current_password)
    user.hashed_password = PASSWORD_HELPER.hash(body.new_password)
    user.auth_version += 1
    await session.commit()
    return await _reissue_session(user, request)


@API_V1_PROFILE_ROUTER.post("/logout-others")
async def logout_other_devices(
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    user.auth_version += 1
    await session.commit()
    return await _reissue_session(user, request)


@API_V1_PROFILE_ROUTER.post("/delete")
async def delete_account(
    body: DeleteAccountRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    if user.is_superuser:
        raise HTTPException(
            status_code=403, detail="A conta do administrador não pode ser excluída"
        )
    _check_password(user, body.password)
    paid = await session.scalar(
        select(Subscription.id).where(
            Subscription.owner_id == user.id,
            Subscription.status.in_(("active", "past_due")),
            Subscription.stripe_subscription_id.is_not(None),
        )
    )
    if paid is not None:
        raise HTTPException(
            status_code=409,
            detail="Cancele a assinatura antes de excluir a conta (em Planos > Gerenciar assinatura)",
        )
    user_id = user.id
    await session.delete(user)
    await session.commit()
    remove_user_files(user_id)
    response = JSONResponse({"success": True})
    from api.v1.auth.config import SESSION_COOKIE_NAME

    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    return response
