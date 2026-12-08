"""Métricas e relatório do comparativo de modelos na geração inteligente.

Funções puras, sem rede: o runner em ``scripts/benchmark_models.py`` coleta as
execuções e usa estas funções para medir a variedade de layouts, estimar o custo
e montar a tabela final. Preços vêm do arquivo de candidatos, nunca daqui.
"""

from __future__ import annotations

from statistics import mean
from typing import Any, Sequence

from utils.llm_calls.generate_smart_presentation import _slide_layout


def layout_diversity(slides: Sequence[dict[str, str]]) -> dict[str, int]:
    """Mede a variedade de arquétipos de um deck a partir do ``data-layout``."""
    layouts = [_slide_layout(slide.get("html", "")) for slide in slides]
    declared = [layout for layout in layouts if layout]
    longest_run = 0
    run = 0
    previous = None
    for layout in layouts:
        run = run + 1 if layout and layout == previous else (1 if layout else 0)
        longest_run = max(longest_run, run)
        previous = layout
    return {
        "slides": len(layouts),
        "distinct_layouts": len(set(declared)),
        "missing_layout": len(layouts) - len(declared),
        "max_consecutive_repeat": longest_run,
    }


def estimate_cost(
    input_tokens: int, output_tokens: int, price: dict[str, float] | None
) -> float | None:
    """Custo em dólares; ``None`` quando o preço do modelo não foi informado."""
    if not price:
        return None
    return (
        input_tokens * price["input_per_mtok"] + output_tokens * price["output_per_mtok"]
    ) / 1_000_000


def summarize_runs(runs: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """Agrega as execuções por candidato, na ordem em que aparecem."""
    grouped: dict[str, list[dict[str, Any]]] = {}
    for run in runs:
        grouped.setdefault(run["candidate"], []).append(run)
    summary = []
    for name, items in grouped.items():
        ok = [item for item in items if item["ok"]]
        costs = [item["cost_usd"] for item in ok if item.get("cost_usd") is not None]
        summary.append(
            {
                "candidate": name,
                "runs": len(items),
                "success_rate": len(ok) / len(items),
                "avg_seconds": mean(i["seconds"] for i in ok) if ok else None,
                "avg_retries": mean(i["retries"] for i in items),
                "avg_output_tokens": mean(i["output_tokens"] for i in ok) if ok else None,
                "avg_cost_usd": mean(costs) if len(costs) == len(ok) and ok else None,
                "avg_distinct_layouts": (
                    mean(i["layout"]["distinct_layouts"] for i in ok) if ok else None
                ),
                "avg_missing_layout": (
                    mean(i["layout"]["missing_layout"] for i in ok) if ok else None
                ),
                "avg_max_repeat": (
                    mean(i["layout"]["max_consecutive_repeat"] for i in ok) if ok else None
                ),
            }
        )
    return summary


def _fmt(value: float | None, pattern: str) -> str:
    return "n/d" if value is None else pattern.format(value)


def render_markdown(summary: Sequence[dict[str, Any]]) -> str:
    """Tabela comparativa em Markdown; ``n/d`` marca o que não foi medido."""
    lines = [
        "| Modelo | Execuções | Sucesso | Tempo médio (s) | Tentativas extras | Tokens de saída | Custo por deck (US$) | Layouts distintos | Sem data-layout | Maior repetição seguida |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for row in summary:
        lines.append(
            "| {name} | {runs} | {ok} | {sec} | {retries} | {tokens} | {cost} | {distinct} | {missing} | {repeat} |".format(
                name=row["candidate"],
                runs=row["runs"],
                ok=f"{row['success_rate']:.0%}",
                sec=_fmt(row["avg_seconds"], "{:.1f}"),
                retries=_fmt(row["avg_retries"], "{:.1f}"),
                tokens=_fmt(row["avg_output_tokens"], "{:.0f}"),
                cost=_fmt(row["avg_cost_usd"], "{:.4f}"),
                distinct=_fmt(row["avg_distinct_layouts"], "{:.1f}"),
                missing=_fmt(row["avg_missing_layout"], "{:.1f}"),
                repeat=_fmt(row["avg_max_repeat"], "{:.1f}"),
            )
        )
    return "\n".join(lines)
