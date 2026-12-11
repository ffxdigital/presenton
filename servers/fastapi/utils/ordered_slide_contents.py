"""Pede o conteúdo dos próximos slides enquanto o atual é consumido.

A geração em stream mandava um slide por vez ao LLM: com os templates da
Rainha, cerca de 1 minuto por slide, somado às tentativas de correção. Aqui
até ``concurrency`` slides ficam em andamento, mas o consumo continua na ordem
dos slides, então a tela recebe os slides em sequência e quem depende da ordem
(como o nome de marca unificado, adotado do primeiro slide) não muda.
"""

from __future__ import annotations

import asyncio
import os
from typing import Any, Awaitable, Callable

STREAM_SLIDE_CONCURRENCY_ENV = "PRESENTON_STREAM_SLIDE_CONCURRENCY"
DEFAULT_STREAM_SLIDE_CONCURRENCY = 3
MAX_STREAM_SLIDE_CONCURRENCY = 10


def stream_slide_concurrency() -> int:
    """Quantos slides o stream pede ao LLM ao mesmo tempo (1 desliga o paralelo)."""
    raw = os.getenv(STREAM_SLIDE_CONCURRENCY_ENV, "").strip()
    try:
        value = int(raw) if raw else DEFAULT_STREAM_SLIDE_CONCURRENCY
    except ValueError:
        value = DEFAULT_STREAM_SLIDE_CONCURRENCY
    return max(1, min(MAX_STREAM_SLIDE_CONCURRENCY, value))


class OrderedSlideContents:
    def __init__(
        self,
        factory: Callable[[int], Awaitable[Any]],
        total: int,
        concurrency: int = DEFAULT_STREAM_SLIDE_CONCURRENCY,
    ) -> None:
        self._factory = factory
        self._total = total
        self._concurrency = max(1, concurrency)
        self._tasks: dict[int, asyncio.Task] = {}
        self._next_index = 0  # slides já pedidos não são pedidos de novo

    def _start_until(self, last_index: int) -> None:
        while self._next_index <= min(last_index, self._total - 1):
            index = self._next_index
            self._tasks[index] = asyncio.ensure_future(self._factory(index))
            self._next_index += 1

    async def get(self, index: int) -> Any:
        # A janela anda junto com o consumo: o slide pedido e os próximos.
        self._start_until(index + self._concurrency - 1)
        task = self._tasks[index]
        try:
            return await task
        finally:
            self._tasks.pop(index, None)

    def cancel_pending(self) -> None:
        """Cancela o que ainda não foi consumido (erro ou cliente desconectado)."""
        for task in self._tasks.values():
            if task.done():
                if not task.cancelled():
                    task.exception()  # evita aviso de exceção não lida
            else:
                task.cancel()
        self._tasks.clear()
