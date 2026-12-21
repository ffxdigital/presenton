from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import JSONResponse

from api.v1.auth.schemas import (
    AuthCredentialsRequest,
    ForgotPasswordRequest,
    LoginCredentialsRequest,
    RegisterRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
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
from services.legal import TERMS_VERSION
from utils.datetime_utils import get_current_utc_datetime
import os

from services.signup import mailer, ratelimit, turnstile
from services.signup.tokens import (
    create_password_reset_token,
    create_verification_token,
    password_fingerprint,
    read_password_reset_token,
    read_verification_token,
)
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


LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_LIMIT_PER_ACCOUNT_AND_IP = 5
LOGIN_LIMIT_PER_IP = 20
LOGIN_LIMIT_PER_ACCOUNT = 30


def _login_keys(ip: str, username: str) -> list[tuple[str, int]]:
    account = username.casefold()
    return [
        (f"login:{ip}:{account}", LOGIN_LIMIT_PER_ACCOUNT_AND_IP),
        (f"login-ip:{ip}", LOGIN_LIMIT_PER_IP),
        (f"login-account:{account}", LOGIN_LIMIT_PER_ACCOUNT),
    ]


@API_V1_AUTH_ROUTER.post("/login")
async def login(
    body: LoginCredentialsRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    if not await _account_count(session):
        raise HTTPException(status_code=428, detail="Login setup is required")
    username = normalize_username(body.username)
    login_keys = _login_keys(_client_ip(request), username)
    # Só falhas contam: quem acerta a senha nunca é barrado pelo próprio histórico.
    if any(
        ratelimit.is_blocked(key, limit=limit, window_seconds=LOGIN_WINDOW_SECONDS)
        for key, limit in login_keys
    ):
        raise HTTPException(
            status_code=429,
            detail="Muitas tentativas de login. Aguarde 15 minutos e tente de novo.",
            headers={"Retry-After": str(LOGIN_WINDOW_SECONDS)},
        )
    user = await session.scalar(
        select(User).where(func.lower(User.username) == username.casefold())
    )
    if user is None or not user.is_active:
        PASSWORD_HELPER.hash(body.password)
        for key, _ in login_keys:
            ratelimit.record(key)
        raise HTTPException(status_code=401, detail="Unauthorized")

    verified, replacement_hash = PASSWORD_HELPER.verify_and_update(
        body.password, user.hashed_password
    )
    if not verified:
        for key, _ in login_keys:
            ratelimit.record(key)
        raise HTTPException(status_code=401, detail="Unauthorized")
    ratelimit.clear(login_keys[0][0])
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
    if not body.accept_terms:
        raise HTTPException(
            status_code=400,
            detail="Aceite os Termos de Uso e a Política de Privacidade para criar a conta.",
        )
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
        terms_accepted_at=get_current_utc_datetime(),
        terms_version=TERMS_VERSION,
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


# --- Redefinição de senha pelo próprio usuário --------------------------------
# Vale para as contas do cadastro público (que têm e-mail). A senha do
# administrador continua gerenciada pelas configurações da instalação.

_INVALID_RESET_LINK = "Link inválido ou expirado. Peça um novo e-mail de redefinição."


@API_V1_AUTH_ROUTER.post("/forgot-password")
async def forgot_password(
    body: ForgotPasswordRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    _require_signup()
    ip = _client_ip(request)
    if not ratelimit.allow(f"forgot:{ip}", limit=5, window_seconds=3600):
        raise HTTPException(status_code=429, detail="Muitas tentativas. Tente mais tarde.")
    if not await turnstile.verify(body.turnstile_token, ip):
        raise HTTPException(status_code=400, detail="Falha na verificação anti-robô.")
    email = body.email.strip().casefold()
    user = await session.scalar(select(User).where(User.email == email))
    # Limite por endereço, em silêncio, para ninguém lotar a caixa de outra pessoa.
    if (
        user is not None
        and user.is_active
        and not user.is_superuser
        and ratelimit.allow(f"forgot-email:{email}", limit=3, window_seconds=3600)
    ):
        token = create_password_reset_token(user.id, user.hashed_password)
        await mailer.send_password_reset_email(
            email, f"{_base_url(request)}/redefinir-senha?token={token}"
        )
    # Resposta igual exista ou não a conta, para não revelar quem está cadastrado.
    return {"reset_sent": True}


@API_V1_AUTH_ROUTER.post("/reset-password")
async def reset_password(
    body: ResetPasswordRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
):
    _require_signup()
    if not ratelimit.allow(f"reset:{_client_ip(request)}", limit=10, window_seconds=3600):
        raise HTTPException(status_code=429, detail="Muitas tentativas. Tente mais tarde.")
    parsed = read_password_reset_token(body.token)
    if parsed is None:
        raise HTTPException(status_code=400, detail=_INVALID_RESET_LINK)
    user_id, fingerprint = parsed
    user = await session.get(User, user_id)
    if (
        user is None
        or not user.is_active
        or user.is_superuser
        # A senha mudou depois do envio: o link já foi usado ou ficou velho.
        or password_fingerprint(user.hashed_password) != fingerprint
    ):
        raise HTTPException(status_code=400, detail=_INVALID_RESET_LINK)
    user.hashed_password = PASSWORD_HELPER.hash(body.password)
    # Encerra as sessões abertas com a senha antiga.
    user.auth_version += 1
    await session.commit()
    return {"password_reset": True}
