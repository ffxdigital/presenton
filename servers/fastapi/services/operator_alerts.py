"""Alertas para quem opera o serviço (IA-1G): hoje, falta de saldo no provedor de IA.

O usuário só vê uma frase de instabilidade; quem precisa agir recebe o e-mail.
"""

from __future__ import annotations

import asyncio
import logging
import os
import threading
import time
from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from services.signup import mailer

logger = logging.getLogger(__name__)

# Sem saldo, toda geração falha: um aviso por hora basta.
ALERT_INTERVAL_SECONDS = 3600
_lock = threading.Lock()
_last_alert: Optional[float] = None


def _recipient() -> str:
    return (os.getenv("PRESENTON_ALERT_EMAIL", "") or os.getenv("SMTP_FROM", "")).strip()


def _send(to: str, subject: str, body: str) -> None:
    global _last_alert
    if not asyncio.run(mailer.send_email(to, subject, body)):
        # Não saiu: o próximo erro tenta de novo.
        with _lock:
            _last_alert = None


def alert_refund_failure(generation_id: str) -> Optional[threading.Thread]:
    """IA-1I: a devolução de créditos falhou; alguém precisa acertar à mão."""
    to = _recipient()
    if not to:
        logger.error("Alerta não enviado: defina PRESENTON_ALERT_EMAIL ou SMTP_FROM")
        return None
    body = (
        f"A geração {generation_id} falhou e os créditos não foram devolvidos. "
        "Confira o consumo dela e ajuste o saldo da conta.\n"
    )
    thread = threading.Thread(
        target=lambda: asyncio.run(
            mailer.send_email(to, "Rainha IA: devolução de créditos falhou", body)
        ),
        daemon=True,
    )
    thread.start()
    return thread


def alert_provider_balance() -> Optional[threading.Thread]:
    """Avisa por e-mail sem atrasar nem derrubar a requisição que falhou."""
    global _last_alert
    when = datetime.now(ZoneInfo("America/Sao_Paulo")).strftime("%d/%m/%Y às %H:%M:%S")
    logger.error("Provedor de IA sem saldo em %s (horário de Brasília)", when)
    to = _recipient()
    if not to:
        logger.error("Alerta não enviado: defina PRESENTON_ALERT_EMAIL ou SMTP_FROM")
        return None
    with _lock:
        now = time.monotonic()
        if _last_alert is not None and now - _last_alert < ALERT_INTERVAL_SECONDS:
            return None
        _last_alert = now
    body = (
        f"O provedor de IA recusou uma geração por falta de saldo em {when} "
        "(horário de Brasília).\n\nEnquanto não houver recarga no console do provedor, "
        "as gerações falham e o usuário vê um aviso de instabilidade.\n"
    )
    thread = threading.Thread(
        target=_send, args=(to, "Rainha IA sem saldo no provedor de IA", body), daemon=True
    )
    thread.start()
    return thread
