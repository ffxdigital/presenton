from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import JSONResponse

from api.v1.auth.schemas import (
    AuthCredentialsRequest,
    LoginCredentialsRequest,
    RegisterRequest,
    ResendVerificationRequest,
    VerifyEmailRequest,
)
from api.v1.auth.assets import is_app_data_path_authorized
from api.v1.auth.principal import resolve_request_principal
from api.v1.auth.users import (
    PASSWORD_HELPER,
    get_jwt_strategy,
    read_user_from_cookie,
    serialize_user,
)
from models.sql.user import User
from services.database import get_async_session
import os

from services.signup import mailer, ratelimit, turnstile
from services.signup.tokens import create_verification_token, read_verification_token
from utils.get_env import (
    get_billing_public_url,
    is_disable_auth_enabled,
    is_public_signup_enabled,
)
from api.v1.auth.config import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    persist_admin_credentials,
)
from api.v1.auth.presenton_oauth import PRESENTON_OAUTH_ROUTER


API_V1_AUTH_ROUTER = APIRouter(prefix="/api/v1/auth", tags=["Auth"])
API_V1_AUTH_ROUTER.include_router(PRESENTON_OAUTH_ROUTER)


def normalize_username(username: str) -> str:
    return username.strip()


async def _account_count(session: AsyncSession) -> int:
    return int(await session.scalar(select(func.count()).select_from(User)) or 0)


def _secure_request(request: Request) -> bool:
    return (
        request.headers.get("x-forwarded-proto", "").lower() == "https"
        or request.url.scheme == "https"
    )


def _set_login_cookie(response: JSONResponse, token: str, request: Request) -> None:
    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        secure=_secure_request(request),
        samesite="lax",
        path="/",
    )


@API_V1_AUTH_ROUTER.get("/status")
async def get_status(
    session: AsyncSession = Depends(get_async_session),
    user: User | None = Depends(read_user_from_cookie),
):
    if is_disable_auth_enabled():
        return {
            "configured": True,
            "authenticated": True,
            "username": "electron",
            "user_id": None,
            "role": "admin",
        }
    configured = await _account_count(session) > 0
    return {
        "configured": configured,
        "authenticated": user is not None,
        "username": user.username if user else None,
        "user_id": str(user.id) if user else None,
        "role": "admin" if user and user.is_superuser else ("user" if user else None),
        "signup_enabled": is_public_signup_enabled(),
        "turnstile_site_key": (
            os.getenv("TURNSTILE_SITE_KEY", "").strip() or None
            if turnstile.is_enabled()
            else None
        ),
    }


@API_V1_AUTH_ROUTER.get("/verify")
async def verify_session(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    if is_disable_auth_enabled():
        return {
            "authenticated": True,
            "username": "electron",
            "role": "admin",
            "method": "local",
        }
    principal, user = await resolve_request_principal(request, session)
    if principal is None or user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    original_uri = request.headers.get("x-original-uri")
    if original_uri and not is_app_data_path_authorized(
        original_uri,
        user_id=principal.user_id,
        is_admin=principal.is_admin,
    ):
        raise HTTPException(status_code=403, detail="Asset access denied")
    return {
        "authenticated": True,
        **serialize_user(user),
        "method": principal.method,
    }


@API_V1_AUTH_ROUTER.post("/setup")
async def setup_credentials(
    body: AuthCredentialsRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    if await _account_count(session):
        raise HTTPException(status_code=409, detail="Credentials already configured")

    username = normalize_username(body.username)
    if len(username) < 3:
        raise HTTPException(
            status_code=422,
            detail="Username must be at least 3 characters",
        )
    password_hash = PASSWORD_HELPER.hash(body.password)
    user = User(
        username=username,
        hashed_password=password_hash,
        is_active=True,
        is_verified=True,
        is_superuser=True,
        admin_slot="primary",
        auth_version=1,
    )
    session.add(user)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(
            status_code=409,
            detail="Credentials already configured",
        )
    await session.commit()
    await session.refresh(user)
    persist_admin_credentials(username, password_hash)
    return {
        "configured": True,
        "authenticated": False,
        "username": user.username,
        "role": "admin",
    }


@API_V1_AUTH_ROUTER.post("/login")
async def login(
    body: LoginCredentialsRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    if not await _account_count(session):
        raise HTTPException(status_code=428, detail="Login setup is required")
    username = normalize_username(body.username)
    user = await session.scalar(
        select(User).where(func.lower(User.username) == username.casefold())
    )
    if user is None or not user.is_active:
        PASSWORD_HELPER.hash(body.password)
        raise HTTPException(status_code=401, detail="Unauthorized")

    verified, replacement_hash = PASSWORD_HELPER.verify_and_update(
        body.password, user.hashed_password
    )
    if not verified:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if replacement_hash:
        user.hashed_password = replacement_hash
        await session.commit()
    if not user.is_verified:
        raise HTTPException(
            status_code=403,
            detail="Confirme seu e-mail para entrar. Verifique sua caixa de entrada.",
        )
    token = await get_jwt_strategy().write_token(user)
    response = JSONResponse(
        {
            "configured": True,
            "authenticated": True,
            **serialize_user(user),
        }
    )
    _set_login_cookie(response, token, request)
    return response


@API_V1_AUTH_ROUTER.post("/logout")
async def logout(request: Request):
    response = JSONResponse({"success": True})
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        httponly=True,
        secure=_secure_request(request),
        samesite="lax",
        path="/",
    )
    return response


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _base_url(request: Request) -> str:
    configured = get_billing_public_url()
    if configured:
        return configured
    return (request.headers.get("origin") or str(request.base_url)).rstrip("/")


def _require_signup() -> None:
    if not is_public_signup_enabled():
        raise HTTPException(status_code=404, detail="Cadastro desativado")


async def _send_verification(request: Request, user: User) -> None:
    token = create_verification_token(user.id, user.email or "")
    await mailer.send_verification_email(
        user.email or "", f"{_base_url(request)}/verificar-email?token={token}"
    )


@API_V1_AUTH_ROUTER.post("/register", status_code=202)
async def register(
    body: RegisterRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    _require_signup()
    ip = _client_ip(request)
    if not ratelimit.allow(f"register:{ip}", limit=5, window_seconds=3600):
        raise HTTPException(status_code=429, detail="Muitas tentativas. Tente mais tarde.")
    if not await turnstile.verify(body.turnstile_token, ip):
        raise HTTPException(status_code=400, detail="Falha na verificação anti-robô.")

    username = normalize_username(body.username)
    email = body.email.strip().casefold()
    taken = await session.scalar(
        select(User.id).where(
            (func.lower(User.username) == username.casefold()) | (User.email == email)
        )
    )
    if taken:
        raise HTTPException(status_code=409, detail="Usuário ou e-mail já cadastrado")
    user = User(
        username=username,
        email=email,
        hashed_password=PASSWORD_HELPER.hash(body.password),
        is_active=True,
        is_verified=False,
        is_superuser=False,
        auth_version=1,
    )
    session.add(user)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Usuário ou e-mail já cadastrado")
    await _send_verification(request, user)
    return {"verification_sent": True}


@API_V1_AUTH_ROUTER.post("/verify-email")
async def verify_email(
    body: VerifyEmailRequest,
    session: AsyncSession = Depends(get_async_session),
):
    _require_signup()
    parsed = read_verification_token(body.token)
    if parsed is None:
        raise HTTPException(status_code=400, detail="Link inválido ou expirado")
    user_id, email = parsed
    user = await session.get(User, user_id)
    if user is None or user.email != email:
        raise HTTPException(status_code=400, detail="Link inválido ou expirado")
    user.is_verified = True
    # Os créditos de boas-vindas só saem depois do e-mail confirmado.
    from services.billing.wallet import grant_welcome_credits

    await grant_welcome_credits(session, user.id)
    await session.commit()
    return {"verified": True}


@API_V1_AUTH_ROUTER.post("/resend-verification")
async def resend_verification(
    body: ResendVerificationRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    _require_signup()
    ip = _client_ip(request)
    if not ratelimit.allow(f"resend:{ip}", limit=5, window_seconds=3600):
        raise HTTPException(status_code=429, detail="Muitas tentativas. Tente mais tarde.")
    if not await turnstile.verify(body.turnstile_token, ip):
        raise HTTPException(status_code=400, detail="Falha na verificação anti-robô.")
    user = await session.scalar(
        select(User).where(User.email == body.email.strip().casefold())
    )
    if user is not None and not user.is_verified:
        await _send_verification(request, user)
    # Resposta igual exista ou não a conta, para não revelar quem está cadastrado.
    return {"verification_sent": True}
