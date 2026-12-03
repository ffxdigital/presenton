"""Conversão de consumo real (tokens, imagens) em créditos.

Os valores padrão são PROVISÓRIOS: a Fase 1 existe justamente para medir o
custo real por apresentação e calibrá-los. Podem ser ajustados por variável de
ambiente sem alterar código.
"""

import os

DEFAULT_CREDITS_PER_1K_INPUT_TOKENS = 0.05
DEFAULT_CREDITS_PER_1K_OUTPUT_TOKENS = 0.20
DEFAULT_CREDITS_PER_IMAGE = 2.0


def _float_env(name: str, default: float) -> float:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError:
        return default
    return value if value >= 0 else default


def credits_for_llm(input_tokens: int, output_tokens: int) -> float:
    """Créditos de uma chamada de texto, a partir dos tokens de entrada e saída."""
    input_rate = _float_env(
        "BILLING_CREDITS_PER_1K_INPUT", DEFAULT_CREDITS_PER_1K_INPUT_TOKENS
    )
    output_rate = _float_env(
        "BILLING_CREDITS_PER_1K_OUTPUT", DEFAULT_CREDITS_PER_1K_OUTPUT_TOKENS
    )
    total = (max(input_tokens, 0) / 1000) * input_rate + (
        max(output_tokens, 0) / 1000
    ) * output_rate
    return round(total, 4)


def credits_for_images(count: int) -> float:
    """Créditos de imagens geradas por IA (imagens de banco não cobram)."""
    rate = _float_env("BILLING_CREDITS_PER_IMAGE", DEFAULT_CREDITS_PER_IMAGE)
    return round(max(count, 0) * rate, 4)
