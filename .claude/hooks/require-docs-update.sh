#!/usr/bin/env bash
#
# require-docs-update.sh — hook PreToolUse do Claude Code.
#
# Lê o JSON do evento em stdin, age apenas quando o comando é um git commit e
# delega a decisão ao núcleo compartilhado. Em violação escreve o motivo em
# stderr e sai com 2, que é o código documentado de bloqueio para PreToolUse:
# a saída de erro é devolvida ao Claude como razão.
#
# Vale mesmo quando alguém usa --no-verify, porque não depende do hook nativo.

set -uo pipefail

entrada="$(cat)"

extrai_comando() {
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$entrada" | jq -r '.tool_input.command // empty' 2>/dev/null
    return
  fi
  printf '%s' "$entrada" |
    sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\(\([^"\\]\|\\.\)*\)".*/\1/p'
}

comando="$(extrai_comando)"
[[ -n "$comando" ]] || exit 0

# Só interessa git commit. git commit-tree, git commitm etc. ficam de fora.
[[ "$comando" =~ (^|[^[:alnum:]_-])git([[:space:]]+-[^[:space:]]+)*[[:space:]]+commit([[:space:]]|$) ]] || exit 0

# Com -a/--all o índice ainda não é o final; a avaliação correta cabe ao
# commit-msg, que roda depois da montagem do índice. O primeiro padrão cobre
# qualquer agrupamento de opções curtas contendo "a", como -a, -am e -aq.
if [[ "$comando" =~ (^|[[:space:]])-[a-zA-Z]*a[a-zA-Z]*([[:space:]]|$) ]] ||
   [[ "$comando" =~ (^|[[:space:]])--all([[:space:]]|=|$) ]]; then
  exit 0
fi

raiz="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[[ -n "$raiz" ]] || exit 0

nucleo="$raiz/scripts/check-docs-update.sh"
[[ -f "$nucleo" ]] || exit 0

# A mensagem é extraída para honrar o escape [skip-docs] antes do commit.
mensagem="$(printf '%s' "$comando" | sed -n "s/.*-m[[:space:]]*[\"']\\(.*\\)[\"'].*/\\1/p")"

if saida="$(cd "$raiz" && sh "$nucleo" "$mensagem" 2>&1)"; then
  exit 0
fi

printf '%s\n' "$saida" >&2
exit 2
