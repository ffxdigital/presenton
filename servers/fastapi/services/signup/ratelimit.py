"""Limite de tentativas por chave (IP), em memória.

Vale por processo; atrás de vários workers o limite efetivo é maior. Serve para
conter abuso simples, não substitui o Turnstile.
"""

from __future__ import annotations

import time
from collections import defaultdict, deque
from typing import Optional

_hits: dict[str, deque[float]] = defaultdict(deque)


def allow(key: str, *, limit: int, window_seconds: int, now: Optional[float] = None) -> bool:
    moment = now if now is not None else time.monotonic()
    hits = _hits[key]
    while hits and hits[0] <= moment - window_seconds:
        hits.popleft()
    if len(hits) >= limit:
        return False
    hits.append(moment)
    return True


def is_blocked(
    key: str, *, limit: int, window_seconds: int, now: Optional[float] = None
) -> bool:
    """Diz se a chave já acumulou `limit` falhas na janela, sem registrar nada."""
    moment = now if now is not None else time.monotonic()
    hits = _hits.get(key)
    if not hits:
        return False
    while hits and hits[0] <= moment - window_seconds:
        hits.popleft()
    return len(hits) >= limit


def record(key: str, *, now: Optional[float] = None) -> None:
    """Registra uma falha para a chave."""
    _hits[key].append(now if now is not None else time.monotonic())


def clear(key: str) -> None:
    _hits.pop(key, None)


def reset() -> None:
    _hits.clear()
