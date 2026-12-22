#!/usr/bin/env bash
# Suíte completa local: backend (pytest), frontend (node --test + tsc) e scripts da raiz.
# Tudo roda no container de desenvolvimento, onde estão as dependências Linux.
# Os cenários com o Stripe real (tests/stripe_live) ficam de fora: são sob demanda,
# ver scripts/run-stripe-live-tests.sh.
set -euo pipefail

CONTAINER="${PRESENTOR_DEV_CONTAINER:-presentor-development-1}"

if [ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null || true)" != "true" ]; then
  echo "O container $CONTAINER não está rodando. Suba com: docker compose up -d development" >&2
  exit 1
fi

# A suíte testa a pasta de onde o script foi chamado, não sempre a principal. O
# container monta a pasta principal em /app; um git worktree dentro dela aparece
# em /app/<caminho relativo>. Fora dela o container não enxerga o código.
root="$(cd "$(dirname "$0")/.." && pwd -P)"
mounted="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app"}}{{.Source}}{{end}}{{end}}' "$CONTAINER")"
[ -n "$mounted" ] && mounted="$(cd "$mounted" 2>/dev/null && pwd -P || printf '%s' "$mounted")"

case "$root" in
  "$mounted") app=/app ;;
  "$mounted"/*) app="/app/${root#"$mounted"/}" ;;
  *)
    echo "O container $CONTAINER monta '$mounted' em /app e não enxerga '$root'." >&2
    echo "Crie o worktree dentro da pasta principal (ex.: .claude/worktrees/<nome>)." >&2
    exit 1
    ;;
esac

# Um worktree não tem node_modules no frontend: empresta o da pasta principal por
# um link válido só dentro do container, removido ao final.
link=""
if [ "$app" != /app ]; then
  if ! cmp -s "$root/servers/nextjs/package-lock.json" "$mounted/servers/nextjs/package-lock.json"; then
    echo "O package-lock.json do frontend difere do da pasta principal, e as dependências do container são as dela." >&2
    echo "Rode a suíte pela pasta principal, com as dependências instaladas de dentro do container." >&2
    exit 1
  fi
  modules="$root/servers/nextjs/node_modules"
  if [ -L "$modules" ] || [ ! -e "$modules" ]; then
    link="$modules"
    ln -sfn /app/servers/nextjs/node_modules "$link"
    trap 'rm -f -- "$link"' EXIT
    trap 'exit 130' INT TERM
  fi
fi

in_container() { docker exec "$CONTAINER" sh -c "cd '$app$1' && $2"; }

echo "==> código testado: $app (no container)"

echo "==> pytest (backend)"
in_container '' 'python -c "import pytest, pytest_asyncio" 2>/dev/null || pip install -q pytest pytest-asyncio'
# Importar o backend apaga a pasta de TEMP_DIRECTORY, que no container é a do servidor
# de desenvolvimento e das outras suítes: cada execução usa a sua. Criada e removida
# dentro do container, some mesmo que o script seja interrompido aqui fora.
in_container /servers/fastapi 'd="$(mktemp -d /tmp/presenton-suite-XXXXXX)" && trap '\''rm -rf -- "$d"'\'' EXIT && TEMP_DIRECTORY="$d" python -m pytest tests -q -p no:cacheprovider --ignore=tests/stripe_live'

echo "==> node --test (frontend)"
in_container /servers/nextjs 'node --test'

echo "==> tsc (frontend)"
in_container /servers/nextjs 'npx tsc --noEmit --incremental false -p .'

echo "==> npm test (scripts da raiz)"
in_container '' 'npm test'

echo "Suíte completa: OK"
