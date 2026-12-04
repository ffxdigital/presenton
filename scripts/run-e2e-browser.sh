#!/usr/bin/env bash
# Teste de navegador (Playwright) do checkout embutido. Sob demanda; fora do gate de push.
# Precisa do app em E2E_BASE_URL (padrão http://127.0.0.1:5001) e do container de desenvolvimento.
set -euo pipefail
cd "$(dirname "$0")/../servers/nextjs"
exec node --test e2e/checkout.e2e.mjs
