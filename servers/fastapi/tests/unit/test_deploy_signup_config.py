"""O deploy de produção (deploy/hostinger) precisa repassar ao container as
variáveis que ligam cadastro público, cobrança e e-mail de confirmação.
Sem elas, `ENABLE_PUBLIC_SIGNUP` fica desligado e /signup não existe."""

from pathlib import Path

import pytest
import yaml

DEPLOY_DIR = Path(__file__).resolve().parents[4] / "deploy" / "hostinger"

REQUIRED_VARS = [
    "ENABLE_PUBLIC_SIGNUP",
    "BILLING_ENABLED",
    "BILLING_PUBLIC_URL",
    "WELCOME_CREDITS",
    "WELCOME_CREDITS_DAYS",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SMTP_FROM",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_PUBLISHABLE_KEY",
]


def _container_env() -> dict[str, str]:
    compose = yaml.safe_load((DEPLOY_DIR / "docker-compose.yml").read_text())
    env: dict[str, str] = {}
    for service in compose["services"].values():
        entries = service.get("environment") or []
        if isinstance(entries, dict):
            env.update({k: str(v) for k, v in entries.items()})
            continue
        for item in entries:
            key, _, value = item.partition("=")
            env[key] = value
    return env


@pytest.mark.parametrize("name", REQUIRED_VARS)
def test_compose_repassa_variavel(name):
    assert name in _container_env(), f"{name} não chega ao container de produção"


def test_cadastro_publico_vem_ligado_por_padrao():
    assert "ENABLE_PUBLIC_SIGNUP:-true" in _container_env()["ENABLE_PUBLIC_SIGNUP"]


def test_url_de_cobranca_usa_o_dominio_do_deploy():
    assert "${DOMAIN}" in _container_env()["BILLING_PUBLIC_URL"]


@pytest.mark.parametrize("name", REQUIRED_VARS)
def test_env_example_documenta_variavel(name):
    keys = {
        line.split("=", 1)[0].lstrip("# ").strip()
        for line in (DEPLOY_DIR / "env.example").read_text().splitlines()
        if "=" in line
    }
    assert name in keys, f"{name} não está documentada em env.example"


def test_env_example_traz_smtp_da_hostinger_com_remetente_igual_ao_usuario():
    values = dict(
        line.split("=", 1)
        for line in (DEPLOY_DIR / "env.example").read_text().splitlines()
        if "=" in line and not line.startswith("#")
    )
    assert values["SMTP_HOST"] == "smtp.hostinger.com"
    assert values["SMTP_PORT"] == "465"
    assert values["SMTP_USER"] == values["SMTP_FROM"] == "contato@rainhadoppt.com.br"
    assert values["SMTP_PASSWORD"] == "", "a senha nunca vai no exemplo versionado"


def test_cobranca_vem_desligada_por_padrao_no_deploy():
    assert "BILLING_ENABLED:-false" in _container_env()["BILLING_ENABLED"]
    example = (DEPLOY_DIR / "env.example").read_text().splitlines()
    assert "BILLING_ENABLED=false" in example
