"""Conteúdo de slide pedido em paralelo e consumido na ordem dos slides."""

import asyncio

import pytest

from utils.ordered_slide_contents import (
    STREAM_SLIDE_CONCURRENCY_ENV,
    OrderedSlideContents,
    stream_slide_concurrency,
)


def _tracking_factory(delays):
    state = {"running": 0, "max_running": 0, "started": []}

    async def factory(index):
        state["started"].append(index)
        state["running"] += 1
        state["max_running"] = max(state["max_running"], state["running"])
        try:
            await asyncio.sleep(delays[index])
            return f"slide-{index}"
        finally:
            state["running"] -= 1

    return factory, state


def test_requests_next_slides_in_parallel_and_returns_them_in_order():
    # O primeiro slide é o mais lento: os seguintes terminam antes dele.
    delays = [0.05, 0.01, 0.01, 0.01, 0.01]
    factory, state = _tracking_factory(delays)

    async def consume():
        contents = OrderedSlideContents(factory, len(delays), concurrency=3)
        return [await contents.get(i) for i in range(len(delays))]

    assert asyncio.run(consume()) == [f"slide-{i}" for i in range(5)]
    assert state["max_running"] == 3
    assert state["started"] == [0, 1, 2, 3, 4]


def test_concurrency_one_keeps_the_old_sequential_behavior():
    factory, state = _tracking_factory([0.01] * 3)

    async def consume():
        contents = OrderedSlideContents(factory, 3, concurrency=1)
        return [await contents.get(i) for i in range(3)]

    assert asyncio.run(consume()) == ["slide-0", "slide-1", "slide-2"]
    assert state["max_running"] == 1


def test_error_propagates_and_pending_slides_are_cancelled():
    cancelled = []

    async def factory(index):
        if index == 0:
            await asyncio.sleep(0.01)
            raise RuntimeError("llm failed")
        try:
            await asyncio.sleep(1)
        except asyncio.CancelledError:
            cancelled.append(index)
            raise

    async def consume():
        contents = OrderedSlideContents(factory, 5, concurrency=3)
        try:
            await contents.get(0)
        finally:
            contents.cancel_pending()
            await asyncio.sleep(0)

    with pytest.raises(RuntimeError, match="llm failed"):
        asyncio.run(consume())
    assert sorted(cancelled) == [1, 2]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [(None, 3), ("", 3), ("1", 1), ("5", 5), ("0", 1), ("99", 10), ("abc", 3)],
)
def test_concurrency_comes_from_environment(monkeypatch, raw, expected):
    if raw is None:
        monkeypatch.delenv(STREAM_SLIDE_CONCURRENCY_ENV, raising=False)
    else:
        monkeypatch.setenv(STREAM_SLIDE_CONCURRENCY_ENV, raw)
    assert stream_slide_concurrency() == expected
