from utils.model_benchmark import (
    estimate_cost,
    layout_diversity,
    render_markdown,
    summarize_runs,
)


def _slide(layout: str | None) -> dict[str, str]:
    attr = f' data-layout="{layout}"' if layout else ""
    return {"html": f"<section{attr}><h1>x</h1></section>"}


def test_layout_diversity_conta_distintos_faltantes_e_repeticao():
    slides = [
        _slide("hero-number"),
        _slide("timeline"),
        _slide("timeline"),
        _slide(None),
        _slide("split-media"),
    ]
    result = layout_diversity(slides)
    assert result == {
        "slides": 5,
        "distinct_layouts": 3,
        "missing_layout": 1,
        "max_consecutive_repeat": 2,
    }


def test_estimate_cost_usa_preco_por_milhao_e_devolve_none_sem_preco():
    price = {"input_per_mtok": 1.0, "output_per_mtok": 5.0}
    assert estimate_cost(2_000_000, 1_000_000, price) == 7.0
    assert estimate_cost(10, 10, None) is None


def _run(candidate, ok=True, cost=0.02, distinct=6, seconds=30.0):
    return {
        "candidate": candidate,
        "ok": ok,
        "seconds": seconds,
        "retries": 0 if ok else 2,
        "output_tokens": 9000,
        "cost_usd": cost,
        "layout": {
            "distinct_layouts": distinct,
            "missing_layout": 0,
            "max_consecutive_repeat": 1,
        },
    }


def test_summarize_runs_agrupa_por_candidato_e_ignora_falhas_nas_medias():
    runs = [
        _run("a", distinct=8, seconds=20),
        _run("a", distinct=4, seconds=40),
        _run("b", ok=False),
    ]
    summary = {row["candidate"]: row for row in summarize_runs(runs)}
    assert summary["a"]["avg_distinct_layouts"] == 6
    assert summary["a"]["avg_seconds"] == 30
    assert summary["a"]["success_rate"] == 1
    assert summary["b"]["success_rate"] == 0
    assert summary["b"]["avg_seconds"] is None


def test_custo_medio_fica_nd_quando_falta_preco_em_alguma_execucao():
    runs = [_run("a", cost=0.02), _run("a", cost=None)]
    row = summarize_runs(runs)[0]
    assert row["avg_cost_usd"] is None
    assert "n/d" in render_markdown([row])


def test_render_markdown_traz_uma_linha_por_candidato():
    table = render_markdown(summarize_runs([_run("a"), _run("b")]))
    assert table.count("\n") == 3
    assert "| a |" in table and "| b |" in table
