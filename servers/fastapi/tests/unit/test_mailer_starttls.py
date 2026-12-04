from services.signup import mailer


class FakeSMTP:
    instances: list["FakeSMTP"] = []

    def __init__(self, advertises_starttls: bool):
        self.advertises_starttls = advertises_starttls
        self.started_tls = False
        self.sent = []
        FakeSMTP.instances.append(self)

    def ehlo(self):
        pass

    def has_extn(self, name):
        return name == "starttls" and self.advertises_starttls

    def starttls(self):
        self.started_tls = True

    def login(self, user, password):
        pass

    def send_message(self, message):
        self.sent.append(message)

    def quit(self):
        pass


def _patch(monkeypatch, advertises):
    FakeSMTP.instances.clear()
    monkeypatch.setattr(mailer.smtplib, "SMTP", lambda host, port, timeout: FakeSMTP(advertises))
    monkeypatch.setenv("SMTP_HOST", "mailpit")
    monkeypatch.setenv("SMTP_PORT", "1025")
    monkeypatch.delenv("SMTP_USER", raising=False)


def test_servidor_sem_starttls_envia_sem_criptografia(monkeypatch):
    _patch(monkeypatch, advertises=False)
    mailer._send_sync("a@b.com", "assunto", "corpo")
    assert FakeSMTP.instances[0].started_tls is False
    assert len(FakeSMTP.instances[0].sent) == 1


def test_servidor_com_starttls_continua_usando(monkeypatch):
    _patch(monkeypatch, advertises=True)
    mailer._send_sync("a@b.com", "assunto", "corpo")
    assert FakeSMTP.instances[0].started_tls is True
