"""Conversão de consumo real (tokens, imagens) em créditos.

Os valores padrão são PROVISÓRIOS: a Fase 1 existe justamente para medir o
custo real por apresentação e calibrá-los. Podem ser ajustados por variável de
ambiente sem alterar código.
"""

import os
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Iterator

DEFAULT_CREDITS_PER_1K_INPUT_TOKENS = 0.05
DEFAULT_CREDITS_PER_1K_OUTPUT_TOKENS = 0.20
DEFAULT_CREDITS_PER_IMAGE = 5.0
# O modo Inteligente usa um modelo muito mais caro por token (Sonnet custa cerca
# de 20x o Haiku); sem multiplicador os dois gastariam o mesmo crédito.
DEFAULT_SMART_MULTIPLIER = 10.0

_SMART_MODE: ContextVar[bool] = ContextVar("presenton_billing_smart_mode", default=False)


@contextmanager
def smart_mode_billing() -> Iterator[None]:
    """Marca as chamadas de texto feitas dentro do bloco como modo Inteligente."""
    token = _SMART_MODE.set(True)
    try:
        yield
    finally:
        _SMART_MODE.reset(token)


def is_smart_mode_billing() -> bool:
    return _SMART_MODE.get()


def _float_env(name: str, default: float) -> float:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError:
        return default
    return value if value >= 0 else default


def smart_multiplier() -> float:
    """Multiplicador do modo Inteligente (`BILLING_SMART_MULTIPLIER`, padrão 10)."""
    return _float_env("BILLING_SMART_MULTIPLIER", DEFAULT_SMART_MULTIPLIER)


def credits_for_llm(input_tokens: int, output_tokens: int, smart: bool = False) -> float:
    """Créditos de uma chamada de texto, a partir dos tokens de entrada e saída.

    Com `smart=True` aplica o multiplicador do modo Inteligente.
    """
    input_rate = _float_env(
        "BILLING_CREDITS_PER_1K_INPUT", DEFAULT_CREDITS_PER_1K_INPUT_TOKENS
    )
    output_rate = _float_env(
        "BILLING_CREDITS_PER_1K_OUTPUT", DEFAULT_CREDITS_PER_1K_OUTPUT_TOKENS
    )
    total = (max(input_tokens, 0) / 1000) * input_rate + (
        max(output_tokens, 0) / 1000
    ) * output_rate
    if smart:
        total *= smart_multiplier()
    return round(total, 4)


def credits_for_images(count: int) -> float:
    """Créditos de imagens geradas por IA (imagens de banco não cobram)."""
    rate = _float_env("BILLING_CREDITS_PER_IMAGE", DEFAULT_CREDITS_PER_IMAGE)
    return round(max(count, 0) * rate, 4)
