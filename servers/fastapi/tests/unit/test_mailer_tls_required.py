import smtplib

import pytest

from services.signup import mailer


class FakeSMTP:
    instances: list["FakeSMTP"] = []

    def __init__(self, kind: str, advertises_starttls: bool = True):
        self.kind = kind
        self.advertises_starttls = advertises_starttls
        self.events: list[str] = []
        FakeSMTP.instances.append(self)

    def ehlo(self):
        self.events.append("ehlo")

    def has_extn(self, name):
        return name == "starttls" and self.advertises_starttls

    def starttls(self):
        self.events.append("starttls")

    def login(self, user, password):
        self.events.append("login")

    def send_message(self, message):
        self.events.append("send")

    def quit(self):
        self.events.append("quit")


def _patch(monkeypatch, *, port, user, advertises_starttls=True):
    FakeSMTP.instances.clear()
    monkeypatch.setattr(
        mailer.smtplib,
        "SMTP",
        lambda host, port, timeout: FakeSMTP("SMTP", advertises_starttls),
    )
    monkeypatch.setattr(
        mailer.smtplib,
        "SMTP_SSL",
        lambda host, port, timeout: FakeSMTP("SMTP_SSL"),
    )
    monkeypatch.setenv("SMTP_HOST", "smtp.exemplo.test")
    monkeypatch.setenv("SMTP_PORT", str(port))
    monkeypatch.setenv("SMTP_PASSWORD", "segredo")
    if user:
        monkeypatch.setenv("SMTP_USER", user)
    else:
        monkeypatch.delenv("SMTP_USER", raising=False)


def test_com_usuario_e_sem_starttls_recusa_e_nao_envia_credenciais(monkeypatch):
    _patch(monkeypatch, port=587, user="u@x.test", advertises_starttls=False)
    with pytest.raises(smtplib.SMTPNotSupportedError):
        mailer._send_sync("a@b.com", "assunto", "corpo")
    events = FakeSMTP.instances[0].events
    assert "login" not in events
    assert "send" not in events
    assert events[-1] == "quit"


def test_com_usuario_e_starttls_cifra_antes_de_autenticar(monkeypatch):
    _patch(monkeypatch, port=587, user="u@x.test")
    mailer._send_sync("a@b.com", "assunto", "corpo")
    events = FakeSMTP.instances[0].events
    assert events.index("starttls") < events.index("login") < events.index("send")


def test_porta_465_usa_ssl_direto_e_autentica(monkeypatch):
    _patch(monkeypatch, port=465, user="u@x.test")
    mailer._send_sync("a@b.com", "assunto", "corpo")
    server = FakeSMTP.instances[0]
    assert server.kind == "SMTP_SSL"
    assert "starttls" not in server.events
    assert server.events[:2] == ["login", "send"]


def test_sem_usuario_continua_enviando_sem_tls_para_servidor_local(monkeypatch):
    _patch(monkeypatch, port=1025, user=None, advertises_starttls=False)
    mailer._send_sync("a@b.com", "assunto", "corpo")
    events = FakeSMTP.instances[0].events
    assert "login" not in events
    assert "send" in events
