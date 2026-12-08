"""Comparativo de modelos na geração inteligente (modo Smart).

Uso, dentro do container (as chaves vêm do ambiente do comando, nunca do arquivo):

    docker exec -e ANTHROPIC_API_KEY -e OPENAI_API_KEY presentor-development-1 \
        sh -c 'cd /app/servers/fastapi && python scripts/benchmark_models.py \
        scripts/benchmark_candidates.json --decks 5 --slides 8 --out /tmp/bench'

Cada candidato roda os mesmos temas, em sequência. Saem ``results.json``,
``resumo.md`` e o HTML de cada deck (``<candidato>/<tema>.html``) para avaliação
humana: as métricas automáticas medem estrutura, tempo e custo, não beleza.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from utils.llm_calls import generate_smart_presentation as smart_module  # noqa: E402
from utils.llm_calls.generate_smart_presentation import generate_smart_presentation  # noqa: E402
from utils.model_benchmark import (  # noqa: E402
    estimate_cost,
    layout_diversity,
    render_markdown,
    summarize_runs,
)

TOPICS = [
    "Resultados do primeiro trimestre de uma empresa de logística, com números e metas",
    "Introdução à inteligência artificial para alunos de jornalismo",
    "Plano de lançamento de um aplicativo de delivery em três cidades",
    "História do rádio no Brasil, da década de 1920 até hoje",
    "Proposta comercial de consultoria em sustentabilidade para uma indústria",
    "Como funciona o sistema de saúde pública, em linguagem acessível",
    "Estratégia de marketing digital para uma livraria independente",
    "Relatório de segurança da informação para a diretoria",
]


RAW_ERRORS: list[str] = []
_original_handler = smart_module.handle_llm_client_exceptions


def _handler_com_causa(exc: Exception):
    """O app troca o erro do provedor por uma mensagem genérica; guarda a causa real."""
    RAW_ERRORS.append(f"{type(exc).__name__}: {exc}"[:500])
    return _original_handler(exc)


smart_module.handle_llm_client_exceptions = _handler_com_causa


def _apply_env(candidate: dict) -> None:
    for name in ("LLM", "OPENAI_MODEL", "ANTHROPIC_MODEL", "GOOGLE_MODEL", "CODEX_MODEL"):
        os.environ.pop(name, None)
    os.environ.update(candidate["env"])
    key_env = candidate.get("key_env")
    if key_env and not os.environ.get(key_env):
        raise SystemExit(f"{candidate['name']}: exporte {key_env} antes de rodar.")


async def _run_one(candidate: dict, topic: str, n_slides: int, out_dir: Path, index: int) -> dict:
    state = {"attempt": 0, "last": {}}

    async def on_metrics(metrics):
        state["last"][state["attempt"]] = metrics

    async def on_retry(_count, _reason):
        state["attempt"] += 1

    RAW_ERRORS.clear()
    started = time.monotonic()
    record = {"candidate": candidate["name"], "topic": topic, "ok": False}
    try:
        deck = await generate_smart_presentation(
            content=topic,
            n_slides=n_slides,
            language="Portuguese (Brazil)",
            tone="professional",
            verbosity="standard",
            instructions=None,
            include_title_slide=True,
            include_table_of_contents=False,
            on_metrics=on_metrics,
            on_retry=on_retry,
        )
        record["ok"] = True
        record["layout"] = layout_diversity(deck["slides"])
        slides_dir = out_dir / candidate["name"]
        slides_dir.mkdir(parents=True, exist_ok=True)
        (slides_dir / f"{index:02d}.html").write_text(
            "\n".join(slide["html"] for slide in deck["slides"]), encoding="utf-8"
        )
    except Exception as exc:  # noqa: BLE001 - o comparativo registra a falha e segue
        record["error"] = f"{type(exc).__name__}: {exc}"[:300]
        if RAW_ERRORS:
            record["provider_detail"] = RAW_ERRORS[-1]
    record["seconds"] = time.monotonic() - started
    record["retries"] = state["attempt"]
    metrics = state["last"].values()
    record["input_tokens"] = sum(m.input_tokens for m in metrics)
    record["output_tokens"] = sum(m.output_tokens + (m.thinking_tokens or 0) for m in metrics)
    record["cost_usd"] = estimate_cost(
        record["input_tokens"], record["output_tokens"], candidate.get("price")
    )
    return record


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("candidates")
    parser.add_argument("--decks", type=int, default=5)
    parser.add_argument("--slides", type=int, default=8)
    parser.add_argument("--out", default="benchmark-out")
    args = parser.parse_args()

    candidates = json.loads(Path(args.candidates).read_text(encoding="utf-8"))
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    runs = []
    for candidate in candidates:
        _apply_env(candidate)
        for index, topic in enumerate(TOPICS[: args.decks], start=1):
            run = await _run_one(candidate, topic, args.slides, out_dir, index)
            runs.append(run)
            print(
                candidate["name"],
                index,
                "ok" if run["ok"] else run.get("provider_detail") or run.get("error"),
                flush=True,
            )
    (out_dir / "results.json").write_text(
        json.dumps(runs, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    table = render_markdown(summarize_runs(runs))
    (out_dir / "resumo.md").write_text(table + "\n", encoding="utf-8")
    print(table)


if __name__ == "__main__":
    asyncio.run(main())
