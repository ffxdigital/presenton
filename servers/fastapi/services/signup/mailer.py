"""Envio do e-mail de verificação por SMTP (configurado por variável de ambiente).

Sem SMTP configurado, o link é só registrado no log: serve para desenvolvimento.
"""

from __future__ import annotations

import asyncio
import logging
import os
import smtplib
from email.message import EmailMessage

logger = logging.getLogger(__name__)


def _send_sync(to: str, subject: str, body: str) -> None:
    host = os.getenv("SMTP_HOST", "").strip()
    message = EmailMessage()
    message["To"] = to
    message["Subject"] = subject
    message["From"] = os.getenv("SMTP_FROM", "").strip() or "no-reply@localhost"
    message.set_content(body)
    port = int(os.getenv("SMTP_PORT", "587") or 587)
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    if port == 465:
        server: smtplib.SMTP = smtplib.SMTP_SSL(host, port, timeout=15)
    else:
        server = smtplib.SMTP(host, port, timeout=15)
        server.ehlo()
        if server.has_extn("starttls"):
            server.starttls()
        elif user:
            # Nunca manda usuário e senha em texto puro: sem STARTTLS (ou com o
            # anúncio removido por alguém no caminho) a conexão é recusada.
            server.quit()
            raise smtplib.SMTPNotSupportedError(
                "O servidor SMTP não oferece STARTTLS; recusando autenticar sem TLS"
            )
    try:
        if user:
            server.login(user, password)
        server.send_message(message)
    finally:
        server.quit()


async def send_email(to: str, subject: str, body: str) -> bool:
    """Devolve True se enviou por SMTP; False se só registrou no log ou falhou."""
    if not os.getenv("SMTP_HOST", "").strip():
        logger.warning("SMTP não configurado; e-mail para %s: %s | %s", to, subject, body)
        return False
    try:
        await asyncio.to_thread(_send_sync, to, subject, body)
        return True
    except Exception:
        logger.warning("Falha ao enviar e-mail", exc_info=True)
        return False


async def send_verification_email(to: str, link: str) -> bool:
    subject = "Confirme seu e-mail — Rainha do PPT"
    body = (
        "Olá!\n\nConfirme seu e-mail para ativar sua conta e receber seus créditos "
        f"de boas-vindas:\n\n{link}\n\nO link vale por 24 horas. "
        "Se você não criou esta conta, ignore esta mensagem.\n"
    )
    return await send_email(to, subject, body)


async def send_password_reset_email(to: str, link: str) -> bool:
    subject = "Redefinir sua senha — Rainha do PPT"
    body = (
        "Olá!\n\nRecebemos um pedido para redefinir a senha da sua conta. "
        f"Para escolher uma senha nova, abra o link:\n\n{link}\n\n"
        "O link vale por 1 hora e só pode ser usado uma vez. "
        "Se você não pediu a troca, ignore esta mensagem: sua senha continua a mesma.\n"
    )
    return await send_email(to, subject, body)
