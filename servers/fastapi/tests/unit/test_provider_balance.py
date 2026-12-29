import pytest

from services import operator_alerts
from utils.llm_client_error_handler import handle_llm_client_exceptions
from utils.provider_error_messages import PROVIDER_INSTABILITY_MESSAGE
from utils.provider_errors import ProviderResponseError, normalize_provider_error

BODY = {
    "type": "error",
    "error": {
        "type": "invalid_request_error",
        "message": "Your credit balance is too low to access the Anthropic API.",
    },
}


@pytest.fixture
def sent(monkeypatch):
    mails = []

    async def fake_send(to, subject, body):
        mails.append((to, subject, body))
        return True

    monkeypatch.setattr(operator_alerts.mailer, "send_email", fake_send)
    monkeypatch.setattr(operator_alerts, "_last_alert", None)
    monkeypatch.setenv("PRESENTON_ALERT_EMAIL", "operador@example.com")
    return mails


def _join():
    import threading

    for thread in threading.enumerate():
        if thread is not threading.current_thread() and thread.daemon:
            thread.join(timeout=2)


def test_saldo_baixo_vira_frase_em_portugues_sem_nova_tentativa(sent):
    error = handle_llm_client_exceptions(ProviderResponseError(400, BODY))

    assert error.detail == PROVIDER_INSTABILITY_MESSAGE
    assert error.error_code == "provider_balance_exhausted"
    assert error.status_code == 503
    assert error.retryable is False


def test_saldo_baixo_avisa_o_operador_uma_vez_por_hora(sent):
    for _ in range(3):
        normalize_provider_error(ProviderResponseError(400, BODY))
    _join()

    assert len(sent) == 1
    to, subject, body = sent[0]
    assert to == "operador@example.com"
    assert "saldo" in subject
    assert "horário de Brasília" in body


def test_sem_destinatario_proprio_o_alerta_vai_para_o_remetente(sent, monkeypatch):
    monkeypatch.delenv("PRESENTON_ALERT_EMAIL")
    monkeypatch.setenv("SMTP_FROM", "contato@example.com")

    operator_alerts.alert_provider_balance().join(timeout=2)

    assert sent[0][0] == "contato@example.com"


def test_outro_400_continua_como_antes(sent):
    error = normalize_provider_error(ProviderResponseError(400, "invalid parameters"))
    _join()

    assert error.error_code == "provider_request_rejected"
    assert sent == []
