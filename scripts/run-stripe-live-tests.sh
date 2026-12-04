#!/usr/bin/env bash
# Cenários com o Stripe de TESTE (test clocks): assinar, trocar de plano, cancelar,
# recusar e recuperar. Cria e apaga clientes de teste; exige STRIPE_SECRET_KEY sk_test_.
# Demora alguns minutos (avança relógios do Stripe). Uso: scripts/run-stripe-live-tests.sh [args do pytest]
set -euo pipefail

CONTAINER="${PRESENTOR_DEV_CONTAINER:-presentor-development-1}"
docker exec -e STRIPE_LIVE_TESTS=1 "$CONTAINER" sh -c \
  'python -c "import pytest" 2>/dev/null || pip install -q pytest pytest-asyncio
   case "$STRIPE_SECRET_KEY" in sk_test_*) ;; *) echo "STRIPE_SECRET_KEY precisa ser sk_test_" >&2; exit 1;; esac
   cd /app/servers/fastapi && python -m pytest tests/stripe_live -v -p no:cacheprovider '"$*"
