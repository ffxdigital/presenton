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


def reset() -> None:
    _hits.clear()
