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

in_container() { docker exec "$CONTAINER" sh -c "$1"; }

echo "==> pytest (backend)"
in_container 'python -c "import pytest, pytest_asyncio" 2>/dev/null || pip install -q pytest pytest-asyncio'
in_container 'cd /app/servers/fastapi && python -m pytest tests -q -p no:cacheprovider --ignore=tests/stripe_live'

echo "==> node --test (frontend)"
in_container 'cd /app/servers/nextjs && node --test'

echo "==> tsc (frontend)"
in_container 'cd /app/servers/nextjs && npx tsc --noEmit --incremental false -p .'

echo "==> npm test (scripts da raiz)"
in_container 'cd /app && npm test'

echo "Suíte completa: OK"
