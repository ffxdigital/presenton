#!/usr/bin/env bash
# Homologação local: docker compose com o .env.local, depois de validar que não há chave live.
# Uso: bash scripts/compose-local.sh up -d development mailpit
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f .env.local ]; then
  echo "Falta .env.local. Crie com: cp .env.local.example .env.local" >&2
  exit 1
fi
node scripts/check-env-mode.cjs local .env.local
exec docker compose --env-file .env.local "$@"
